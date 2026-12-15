// Ordering and what a team owns after it: quote, order, checkout (test), instances and billing.
// A team (Clerk org) is one customer; members see its instances, only admins order, cancel or open billing.
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { and, asc, catalogApps, checkoutSessions, couponRedemptions, coupons, customers, desc, eq, instanceJobs, instances, invoices, isNull, locations, ne, sqlTag, subscriptions, type Db } from "@vps/db";
import { computeQuote, couponProblem, pickOffer } from "@vps/types/pricing";
import type { BillingDetails, BillingLine, BillingSummary, CheckoutSession, CreateInstanceInput, CreateInstanceResult, Instance, InstanceStatus, Job, JobKind, Quote, QuoteRequest, TestCardInput } from "@vps/types";
import { requireTeamAdmin } from "./auth.ts";
import { loadPricing } from "./catalog.ts";
import { handlePaymentEvent, paymentDriver, type Card } from "./payments.ts";
import { toCoupon, usableCredit } from "./sales.ts";

const NAME = /^[a-z][a-z0-9-]{1,30}[a-z0-9]$/;
const err = (message: string) => ({ error: message });

/** A rule the customer broke, answered as 400 (or the given code) with a plain sentence. */
class Refused extends Error {
  code: number;
  constructor(message: string, code = 400) {
    super(message);
    this.code = code;
  }
}

export function ordersRoutes(api: FastifyInstance, db: Db, baseDomain: string) {
  /** Checks a choice against the catalog and works out the total, coupon and credit. Throws Refused. */
  async function build(caller: { userId: string; orgId: string }, body: QuoteRequest & { name?: string; region?: string }, now = Date.now()) {
    const config = await loadPricing(db);
    const [app] = await db.select().from(catalogApps).where(eq(catalogApps.id, String(body?.appId)));
    if (!app || !app.enabled) throw new Refused("That app is not available.");
    const plan = config.plans.find((p) => p.onSale && p.tier === body?.tier && p.size === body?.size);
    if (!plan) throw new Refused("That plan is not on sale.");
    const mem = (id: string) => config.sizes.find((s) => s.id === id)?.memoryGb ?? 0;
    if (mem(plan.size) < mem(app.minSize)) throw new Refused(`${app.name} needs at least ${mem(app.minSize)} GB.`);
    if (![1, 3, 6, 12].includes(body.months)) throw new Refused("Pick a billing period.");
    const offer = body.region ? pickOffer(config, plan, body.region, body.months) : null;
    const base = plan.prices[body.months];

    // coupon
    let coupon = null as ReturnType<typeof toCoupon> | null;
    let couponError: string | undefined;
    const code = typeof body.coupon === "string" ? body.coupon.trim().toUpperCase() : "";
    if (code) {
      const [row] = await db.select().from(coupons).where(eq(coupons.code, code));
      if (!row) couponError = "That code does not exist.";
      else {
        const [{ n }] = await db.select({ n: sqlTag<number>`count(*)::int` }).from(couponRedemptions).where(eq(couponRedemptions.couponId, row.id));
        const [{ mine }] = await db.select({ mine: sqlTag<number>`count(*)::int` }).from(couponRedemptions).where(and(eq(couponRedemptions.couponId, row.id), eq(couponRedemptions.orgId, caller.orgId)));
        const [paid] = await db.select({ id: invoices.id }).from(invoices).where(and(eq(invoices.orgId, caller.orgId), eq(invoices.status, "paid"))).limit(1);
        const c = toCoupon(row, n);
        couponError = couponProblem(c, { now, tier: plan.tier, size: plan.size, months: body.months, usedByTeam: mine, hasPaidBefore: !!paid }) ?? undefined;
        if (!couponError) coupon = c;
      }
    }

    // credit
    const credit = await usableCredit(db, caller.userId, now);
    let creditNote: string | undefined;
    let creditToUse = credit;
    if (credit && mem(plan.size) < credit.minMemoryGb) {
      creditToUse = null;
      creditNote = `Welcome credit is for plans of ${credit.minMemoryGb} GB and up.`;
    }

    const quote = computeQuote({ price: base, coupon, couponError, credit: creditToUse, creditNote });
    return {
      quote,
      app,
      offer,
      couponId: quote.couponDiscount > 0 && coupon ? coupon.id : null,
      creditId: quote.creditUsed > 0 && creditToUse ? creditToUse.id : null,
    };
  }

  const guard = (reply: { code: (n: number) => { send: (b: unknown) => unknown } }, e: unknown) => {
    if (e instanceof Refused) return reply.code(e.code).send(err(e.message));
    throw e;
  };

  api.post<{ Body: QuoteRequest }>("/order/quote", async (req, reply) => {
    try {
      return (await build(req.caller, req.body)).quote;
    } catch (e) {
      return guard(reply, e);
    }
  });

  api.post<{ Body: CreateInstanceInput }>("/instances", { preHandler: requireTeamAdmin }, async (req, reply): Promise<CreateInstanceResult | unknown> => {
    try {
      const body = req.body;
      const name = String(body?.name ?? "").trim().toLowerCase();
      if (!NAME.test(name)) throw new Refused("Use 3-32 lowercase letters, numbers and dashes.");
      const [taken] = await db.select({ id: instances.id }).from(instances).where(and(eq(instances.name, name), isNull(instances.deletedAt)));
      if (taken) throw new Refused(`The name ${name} is taken. Pick another.`, 409);
      const built = await build(req.caller, body);
      if (!built.offer) throw new Refused("That plan is sold out there. Pick another location or period.", 409);

      const sessionId = `cs_${randomUUID().replace(/-/g, "")}`;
      const input: CreateInstanceInput = { appId: body.appId, name, size: body.size, region: body.region, tier: body.tier, months: body.months };
      await db.insert(checkoutSessions).values({
        id: sessionId,
        orgId: req.caller.orgId,
        userId: req.caller.userId,
        input: { ...input },
        quote: { ...built.quote },
        couponId: built.couponId,
        creditId: built.creditId,
      });

      // a card on file (or nothing to pay) skips the checkout page
      const [cust] = await db.select().from(customers).where(eq(customers.orgId, req.caller.orgId));
      const onFile: Card | null = cust?.cardBrand && cust.cardLast4 && cust.cardFingerprint ? { brand: cust.cardBrand, last4: cust.cardLast4, fingerprint: cust.cardFingerprint, failsAtRenewal: cust.cardFailsAtRenewal } : null;
      if (onFile || built.quote.total === 0) {
        const done = await handlePaymentEvent(db, { id: `evt_${randomUUID()}`, type: "checkout.completed", sessionId, card: onFile });
        if (!done.ok) {
          await db.update(checkoutSessions).set({ status: "cancelled" }).where(eq(checkoutSessions.id, sessionId));
          throw new Refused(done.error, 402);
        }
        return { next: "done", instance: await viewOne(req.caller.orgId, done.instanceId) } satisfies CreateInstanceResult;
      }
      return { next: "checkout", url: paymentDriver().checkoutUrl(sessionId), sessionId } satisfies CreateInstanceResult;
    } catch (e) {
      return guard(reply, e);
    }
  });

  // ---- test checkout (the fake payment driver only) ---------------------------------------------

  const sessionView = async (orgId: string, id: string): Promise<CheckoutSession | null> => {
    const [s] = await db.select().from(checkoutSessions).where(and(eq(checkoutSessions.id, id), eq(checkoutSessions.orgId, orgId)));
    if (!s) return null;
    const input = s.input as unknown as CreateInstanceInput;
    const [app] = await db.select().from(catalogApps).where(eq(catalogApps.id, input.appId));
    return {
      id: s.id,
      status: s.status,
      appName: app?.name ?? input.appId,
      name: input.name,
      tier: input.tier,
      size: input.size,
      region: input.region,
      months: input.months,
      quote: s.quote as unknown as Quote,
      error: s.error ?? undefined,
      instanceId: s.instanceId ?? undefined,
    };
  };

  paymentDriver(); // fails at start-up on an unknown driver
  api.get<{ Params: { id: string } }>("/test-pay/sessions/:id", async (req, reply) => (await sessionView(req.caller.orgId, req.params.id)) ?? reply.code(404).send(err("That checkout does not exist.")));

  api.post<{ Params: { id: string }; Body: TestCardInput & { eventId?: string } }>("/test-pay/sessions/:id/pay", { preHandler: requireTeamAdmin }, async (req, reply) => {
    const s = await sessionView(req.caller.orgId, req.params.id);
    if (!s) return reply.code(404).send(err("That checkout does not exist."));
    const { card, cardId, eventId } = req.body ?? ({} as TestCardInput & { eventId?: string });
    if (!["works", "declined", "fails_at_renewal"].includes(card)) return reply.code(400).send(err("Pick a test card."));
    if (s.status === "cancelled") return reply.code(409).send(err("This checkout was cancelled."));
    if (card === "declined") {
      if (s.status === "open") await db.update(checkoutSessions).set({ error: "Your card was declined." }).where(eq(checkoutSessions.id, s.id));
      return reply.code(402).send(err("Your card was declined."));
    }
    const fingerprint = typeof cardId === "string" && cardId.trim() ? `fp_${cardId.trim().slice(0, 40)}` : `fp_${randomUUID()}`;
    const result = await handlePaymentEvent(db, {
      id: typeof eventId === "string" && eventId ? eventId : `evt_${randomUUID()}`,
      type: "checkout.completed",
      sessionId: s.id,
      card: card === "works" ? { brand: "Visa", last4: "4242", fingerprint } : { brand: "Visa", last4: "0341", fingerprint, failsAtRenewal: true },
    });
    if (!result.ok) return reply.code(402).send(err(result.error));
    return { ok: true, instanceId: result.instanceId };
  });

  api.post<{ Params: { id: string } }>("/test-pay/sessions/:id/cancel", { preHandler: requireTeamAdmin }, async (req, reply) => {
    const done = await db
      .update(checkoutSessions)
      .set({ status: "cancelled" })
      .where(and(eq(checkoutSessions.id, req.params.id), eq(checkoutSessions.orgId, req.caller.orgId), eq(checkoutSessions.status, "open")))
      .returning({ id: checkoutSessions.id });
    return done.length ? { ok: true } : reply.code(409).send(err("This checkout is already closed."));
  });

  // ---- instances ----------------------------------------------------------------------------------

  const place = async () => new Map((await db.select().from(locations).orderBy(asc(locations.sort))).map((l) => [l.code, { code: l.code, name: l.name, city: l.city ?? undefined }]));

  async function views(orgId: string, id?: string): Promise<Instance[]> {
    const [rows, where, apps, running] = await Promise.all([
      db
        .select({ i: instances, s: subscriptions })
        .from(instances)
        .innerJoin(subscriptions, eq(subscriptions.instanceId, instances.id))
        .where(and(eq(instances.orgId, orgId), isNull(instances.deletedAt), id ? eq(instances.id, id) : sqlTag`true`))
        .orderBy(desc(instances.createdAt)),
      place(),
      db.select().from(catalogApps),
      db.select().from(instanceJobs).where(eq(instanceJobs.status, "running")),
    ]);
    return rows.map(({ i, s }) => {
      const job = running.find((j) => j.instanceId === i.id);
      const app = apps.find((a) => a.id === i.appId);
      return {
        id: i.id,
        name: i.name,
        appId: i.appId,
        appName: app?.name ?? i.appId,
        size: i.size as Instance["size"],
        tier: i.tier,
        region: where.get(i.region) ?? { code: i.region, name: i.region },
        domain: `${i.name}.${baseDomain}`,
        status: i.status as InstanceStatus,
        health: i.health as Instance["health"],
        activeJob: job ? { id: job.id, kind: job.kind as JobKind } : undefined,
        monthlyPrice: Math.round(s.price / s.months),
        appVersion: app?.version ?? "",
        ipv4: i.ipv4,
        createdAt: i.createdAt.toISOString(),
        cancelAt: i.cancelAt?.toISOString(),
      };
    });
  }
  const viewOne = async (orgId: string, id: string) => (await views(orgId, id))[0];

  api.get("/instances", async (req) => views(req.caller.orgId));

  api.get<{ Params: { id: string } }>("/instances/:id", async (req, reply) => (await viewOne(req.caller.orgId, req.params.id)) ?? reply.code(404).send(err("That instance does not exist.")));

  api.delete<{ Params: { id: string } }>("/instances/:id", { preHandler: requireTeamAdmin }, async (req, reply) => {
    const done = await db.transaction(async (tx) => {
      const gone = await tx
        .update(instances)
        .set({ status: "deleted", deletedAt: new Date() })
        .where(and(eq(instances.id, req.params.id), eq(instances.orgId, req.caller.orgId), isNull(instances.deletedAt)))
        .returning({ id: instances.id });
      if (gone.length) await tx.update(subscriptions).set({ status: "ended" }).where(eq(subscriptions.instanceId, gone[0].id));
      return gone.length;
    });
    return done ? { ok: true } : reply.code(404).send(err("That instance does not exist."));
  });

  api.post<{ Params: { id: string } }>("/instances/:id/cancel", { preHandler: requireTeamAdmin }, async (req, reply) => {
    await db.transaction(async (tx) => {
      const [s] = await tx
        .select({ s: subscriptions })
        .from(subscriptions)
        .innerJoin(instances, eq(instances.id, subscriptions.instanceId))
        .where(and(eq(instances.id, req.params.id), eq(instances.orgId, req.caller.orgId), isNull(instances.deletedAt)));
      if (!s) return;
      await tx.update(subscriptions).set({ status: "cancelled" }).where(eq(subscriptions.id, s.s.id));
      await tx.update(instances).set({ cancelAt: s.s.periodEnd }).where(eq(instances.id, req.params.id));
    });
    return (await viewOne(req.caller.orgId, req.params.id)) ?? reply.code(404).send(err("That instance does not exist."));
  });

  api.post<{ Params: { id: string } }>("/instances/:id/resume", { preHandler: requireTeamAdmin }, async (req, reply) => {
    await db.transaction(async (tx) => {
      const [i] = await tx.select().from(instances).where(and(eq(instances.id, req.params.id), eq(instances.orgId, req.caller.orgId), isNull(instances.deletedAt)));
      if (!i?.cancelAt) return;
      await tx.update(subscriptions).set({ status: "active" }).where(and(eq(subscriptions.instanceId, i.id), ne(subscriptions.status, "ended")));
      await tx.update(instances).set({ cancelAt: null }).where(eq(instances.id, i.id));
    });
    return (await viewOne(req.caller.orgId, req.params.id)) ?? reply.code(404).send(err("That instance does not exist."));
  });

  api.get<{ Params: { id: string } }>("/jobs/:id", async (req, reply): Promise<Job | unknown> => {
    const [row] = await db
      .select({ j: instanceJobs })
      .from(instanceJobs)
      .innerJoin(instances, eq(instances.id, instanceJobs.instanceId))
      .where(and(eq(instanceJobs.id, req.params.id), eq(instances.orgId, req.caller.orgId)));
    if (!row) return reply.code(404).send(err("That task does not exist."));
    const j = row.j;
    return {
      id: j.id,
      kind: j.kind as JobKind,
      instanceId: j.instanceId,
      status: j.status,
      startedAt: j.startedAt.toISOString(),
      finishedAt: j.finishedAt?.toISOString(),
      steps: j.steps,
    } satisfies Job;
  });

  // ---- billing --------------------------------------------------------------------------------------

  const live = (orgId: string) => and(eq(subscriptions.orgId, orgId), ne(subscriptions.status, "ended"), isNull(instances.deletedAt));

  api.get("/billing/summary", async (req): Promise<BillingSummary> => {
    const rows = await db.select({ s: subscriptions }).from(subscriptions).innerJoin(instances, eq(instances.id, subscriptions.instanceId)).where(and(live(req.caller.orgId), eq(subscriptions.status, "active")));
    const next = rows.map((r) => r.s.periodEnd.getTime()).sort((a, b) => a - b)[0];
    return {
      currency: "USD",
      monthlyTotal: rows.reduce((sum, r) => sum + Math.round(r.s.price / r.s.months), 0),
      nextInvoiceAt: new Date(next ?? Date.now()).toISOString().slice(0, 10),
    };
  });

  api.get("/billing", { preHandler: requireTeamAdmin }, async (req): Promise<BillingDetails> => {
    const orgId = req.caller.orgId;
    const [rows, bills, [cust]] = await Promise.all([
      db
        .select({ s: subscriptions, i: instances })
        .from(subscriptions)
        .innerJoin(instances, eq(instances.id, subscriptions.instanceId))
        .where(live(orgId))
        .orderBy(desc(instances.createdAt)),
      db.select().from(invoices).where(eq(invoices.orgId, orgId)).orderBy(desc(invoices.issuedAt), desc(invoices.number)).limit(100),
      db.select().from(customers).where(eq(customers.orgId, orgId)),
    ]);
    const apps = await db.select().from(catalogApps);
    const lines: BillingLine[] = rows.map(({ s, i }) => ({
      instanceId: i.id,
      name: i.name,
      appName: apps.find((a) => a.id === i.appId)?.name ?? i.appId,
      size: i.size as BillingLine["size"],
      price: Math.round(s.price / s.months),
      months: s.months,
      periodPrice: s.price,
      renewsAt: s.periodEnd.toISOString().slice(0, 10),
      cancelAt: i.cancelAt?.toISOString().slice(0, 10),
    }));
    return {
      state: "ok",
      currency: "USD",
      paymentMethod: cust?.cardLast4 ? { brand: cust.cardBrand ?? "Card", last4: cust.cardLast4, expMonth: 12, expYear: new Date().getUTCFullYear() + 3 } : null,
      lines,
      invoices: bills.map((b) => ({
        id: b.id,
        number: `INV-${String(b.number).padStart(4, "0")}`,
        issuedAt: b.issuedAt.toISOString().slice(0, 10),
        amount: b.amount,
        status: b.status,
        description: b.description,
        discount: b.discount || undefined,
      })),
    };
  });
}
