// Payments. The platform only listens to payment events; a driver turns a processor's own messages into them.
// Today the only driver is "fake": our own test page, no money moves. A real processor adds a driver, not a rewrite.
//
// Every event has an id and is handled once: the same event arriving twice changes nothing the second time.
import { randomUUID } from "node:crypto";
import { and, catalogApps, couponRedemptions, coupons, checkoutSessions, credits, customers, enqueue, eq, instanceJobs, instances, invoices, paymentEvents, sqlTag, subscriptions, templateVersions, type Db } from "@vps/db";
import { addMonths, couponProblem, pickOffer } from "@vps/types/pricing";
import type { CreateInstanceInput, Quote } from "@vps/types";
import { loadPricing } from "./catalog.ts";
import { pgError, toCoupon } from "./sales.ts";

export interface Card {
  brand: string;
  last4: string;
  /** the same physical card always has the same fingerprint */
  fingerprint: string;
  /** test only: works now, declined when it renews */
  failsAtRenewal?: boolean;
}

export type PaymentEvent = { id: string; type: "checkout.completed"; sessionId: string; card: Card | null };

export type PaymentResult = { ok: true; instanceId: string } | { ok: false; error: string };

export interface PaymentDriver {
  name: "fake";
  /** where the customer pays for a checkout session (a path on our own site for the fake driver) */
  checkoutUrl(sessionId: string): string;
}

export const fakeDriver: PaymentDriver = { name: "fake", checkoutUrl: (id) => `/dashboard/checkout/${id}` };

/** The driver in use. Only "fake" exists until a processor is connected. */
export function paymentDriver(): PaymentDriver {
  const wanted = process.env.PAYMENTS_DRIVER ?? "fake";
  if (wanted !== "fake") throw new Error(`PAYMENTS_DRIVER=${wanted} is not available yet. Use "fake".`);
  return fakeDriver;
}

/** A new setup job for an instance, with payment already confirmed. */
export function provisionJob(instanceId: string, appName: string) {
  const labels = ["Payment confirmed", "Creating your server", "Installing Docker and the agent", `Deploying ${appName}`, "Issuing SSL certificate", "Health check"];
  return {
    id: `job_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
    instanceId,
    kind: "provision",
    steps: labels.map((label, n) => ({ label, state: n === 0 ? ("done" as const) : ("pending" as const) })),
  };
}

/** The order cannot go through; the whole attempt is rolled back and the customer is told why. */
class Declined extends Error {}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** A paid checkout becomes an instance, a subscription and an invoice in one transaction, or nothing changes. */
export async function handlePaymentEvent(db: Db, event: PaymentEvent, now = Date.now()): Promise<PaymentResult> {
  const config = await loadPricing(db);
  try {
    return await db.transaction(async (tx) => {
      const [session] = await tx.select().from(checkoutSessions).where(eq(checkoutSessions.id, event.sessionId)).for("update");
      if (!session) throw new Declined("That checkout does not exist.");

      const fresh = await tx.insert(paymentEvents).values({ id: event.id, type: event.type, orgId: session.orgId }).onConflictDoNothing().returning({ id: paymentEvents.id });
      // already handled (same event again, or another event already paid this checkout): report what happened, change nothing
      if (!fresh.length || session.status !== "open") {
        return session.instanceId ? { ok: true as const, instanceId: session.instanceId } : { ok: false as const, error: session.error ?? "That checkout is closed." };
      }

      const input = session.input as unknown as CreateInstanceInput;
      const quote = session.quote as unknown as Quote;
      const plan = config.plans.find((p) => p.tier === input.tier && p.size === input.size);
      const offer = plan ? pickOffer(config, plan, input.region, input.months) : null;
      if (!offer) throw new Declined("That server is no longer available there. Pick another location.");

      const invoiceId = `inv_${randomUUID()}`;
      // credit: still unused and unexpired, and a welcome credit only once per card
      if (session.creditId) {
        const [credit] = await tx.select().from(credits).where(eq(credits.id, session.creditId)).for("update");
        if (!credit || credit.usedAt) throw new Declined("Your credit was already used. Place the order again.");
        if (credit.expiresAt.getTime() <= now) throw new Declined("Your credit has expired. Place the order again.");
        if (credit.kind === "welcome" && event.card) {
          const taken = await tx.select({ id: credits.id }).from(credits).where(and(eq(credits.kind, "welcome"), eq(credits.cardFingerprint, event.card.fingerprint)));
          if (taken.length) throw new Declined("This card has already been used for a welcome credit. Use a different card.");
        }
        await tx.update(credits).set({ usedAt: new Date(now), usedInvoiceId: invoiceId, cardFingerprint: event.card?.fingerprint ?? null }).where(eq(credits.id, credit.id));
      }

      let couponPaymentsLeft: number | null = null;
      let couponRow: typeof coupons.$inferSelect | undefined;
      if (session.couponId && quote.couponDiscount > 0) {
        [couponRow] = await tx.select().from(coupons).where(eq(coupons.id, session.couponId)).for("update");
        if (!couponRow) throw new Declined("That code no longer exists.");
        const [{ n }] = await tx.select({ n: sqlTag<number>`count(*)::int` }).from(couponRedemptions).where(and(eq(couponRedemptions.couponId, couponRow.id), eq(couponRedemptions.renewal, false)));
        const [{ mine }] = await tx
          .select({ mine: sqlTag<number>`count(*)::int` })
          .from(couponRedemptions)
          .where(and(eq(couponRedemptions.couponId, couponRow.id), eq(couponRedemptions.orgId, session.orgId), eq(couponRedemptions.renewal, false)));
        const [paid] = await tx.select({ id: invoices.id }).from(invoices).where(and(eq(invoices.orgId, session.orgId), eq(invoices.status, "paid"))).limit(1);
        const why = couponProblem(toCoupon(couponRow, n), { now, tier: input.tier, size: input.size, months: input.months, usedByTeam: mine, hasPaidBefore: !!paid });
        if (why) throw new Declined(why);
        couponPaymentsLeft = couponRow.applies === "first" ? 0 : couponRow.applies === "count" ? Math.max(0, (couponRow.count ?? 1) - 1) : null;
      }

      const instanceId = `ins_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
      // the version on sale when the money arrived; if staff just retired it, the newest one there was
      const [template] = await tx
        .select({ id: templateVersions.id })
        .from(templateVersions)
        .where(eq(templateVersions.appId, input.appId))
        .orderBy(sqlTag`(${templateVersions.status} = 'published') desc, (${templateVersions.status} = 'retired') desc, ${templateVersions.number} desc`)
        .limit(1);
      await tx.insert(instances).values({
        id: instanceId,
        orgId: session.orgId,
        createdBy: session.userId,
        name: input.name,
        appId: input.appId,
        tier: input.tier,
        size: input.size,
        region: input.region,
        months: input.months,
        status: "ordered",
        timeZone: input.timeZone ?? "UTC",
        offerId: offer.id,
        templateVersionId: template?.id ?? null,
        offerCost: offer.cost,
        createdAt: new Date(now),
      });
      // the setup job exists from the moment of payment, so the console can show it straight away
      const [app] = await tx.select({ name: catalogApps.name }).from(catalogApps).where(eq(catalogApps.id, input.appId));
      await tx.insert(instanceJobs).values(provisionJob(instanceId, app?.name ?? "the app"));
      const [sub] = await tx
        .insert(subscriptions)
        .values({
          id: `sub_${randomUUID()}`,
          instanceId,
          orgId: session.orgId,
          months: input.months,
          price: quote.price,
          periodStart: new Date(now),
          periodEnd: new Date(addMonths(now, input.months)),
          couponId: couponRow?.id ?? null,
          couponPaymentsLeft,
        })
        .returning({ id: subscriptions.id });
      await tx.insert(invoices).values({
        id: invoiceId,
        orgId: session.orgId,
        subscriptionId: sub.id,
        description: `${input.name}, ${input.months === 12 ? "1 year" : input.months === 1 ? "1 month" : `${input.months} months`}`,
        amount: quote.total,
        discount: quote.price - quote.total,
        status: "paid",
        issuedAt: new Date(now),
      });
      if (couponRow && quote.couponDiscount > 0) {
        await tx.insert(couponRedemptions).values({ couponId: couponRow.id, orgId: session.orgId, userId: session.userId, invoiceId, discount: quote.couponDiscount });
      }
      if (event.card) {
        const card = { cardBrand: event.card.brand, cardLast4: event.card.last4, cardFingerprint: event.card.fingerprint, cardFailsAtRenewal: !!event.card.failsAtRenewal };
        await tx.insert(customers).values({ orgId: session.orgId, ...card }).onConflictDoUpdate({ target: customers.orgId, set: card });
      }
      await tx.update(checkoutSessions).set({ status: "paid", instanceId, error: null }).where(eq(checkoutSessions.id, session.id));
      await enqueue(tx as unknown as Db, "instance.ordered", { instanceId });
      return { ok: true as const, instanceId };
    });
  } catch (e) {
    if (e instanceof Declined) return failCheckout(db, event.sessionId, e.message);
    // two orders for the same name at once: the unique index lets one through
    if (pgError(e).code === "23505" && String(pgError(e).constraint).includes("instances_name")) {
      return failCheckout(db, event.sessionId, "That name was just taken. Pick another.");
    }
    throw e;
  }
}

/** Keeps the checkout open with the reason, so the customer can try again or go back. */
export async function failCheckout(db: Db, sessionId: string, error: string): Promise<PaymentResult> {
  await db.update(checkoutSessions).set({ error }).where(and(eq(checkoutSessions.id, sessionId), eq(checkoutSessions.status, "open")));
  return { ok: false, error };
}
