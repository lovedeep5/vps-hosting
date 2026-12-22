// Ordering and what a team owns after it: quote, order, checkout (test), instances and billing.
// A team (Clerk org) is one customer; members see its instances, only admins order, cancel or open billing.
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { and, asc, catalogApps, checkoutSessions, couponRedemptions, coupons, credits, customers, desc, endSubscription, enqueue, eq, inArray, instanceJobs, KEEP_DAYS, payOutstanding, runBilling, servers, SUSPEND_AFTER_DAYS, instances, invoices, isNull, locations, ne, sqlTag, subscriptions, type Db } from "@vps/db";
import { addMonths, computeQuote, couponProblem, pickOffer } from "@vps/types/pricing";
import type { BillingDetails, BillingLine, BillingSummary, CheckoutSession, CreateInstanceInput, CreateInstanceResult, Instance, InstanceStatus, Job, JobKind, Quote, QuoteRequest, TestCardInput, TestControl } from "@vps/types";
import { orderableApp } from "./apps.ts";
import { requireTeamAdmin } from "./auth.ts";
import { loadPricing } from "./catalog.ts";
import { handlePaymentEvent, paymentDriver, provisionJob, type Card } from "./payments.ts";
import { toCoupon, usableCredit } from "./sales.ts";

const NAME = /^[a-z][a-z0-9-]{1,30}[a-z0-9]$/;
const err = (message: string) => ({ error: message });
const invoiceNumber = (n: number) => `INV-${String(n).padStart(4, "0")}`;

/** The browser's time zone if it is a real one. */
function knownZone(zone: unknown) {
  try {
    return typeof zone === "string" && zone ? new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone : "UTC";
  } catch {
    return "UTC";
  }
}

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
    const app = await orderableApp(db, String(body?.appId));
    if (!app) throw new Refused("That app is not available.");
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
        const [{ n }] = await db.select({ n: sqlTag<number>`count(*)::int` }).from(couponRedemptions).where(and(eq(couponRedemptions.couponId, row.id), eq(couponRedemptions.renewal, false)));
        const [{ mine }] = await db.select({ mine: sqlTag<number>`count(*)::int` }).from(couponRedemptions).where(and(eq(couponRedemptions.couponId, row.id), eq(couponRedemptions.orgId, caller.orgId), eq(couponRedemptions.renewal, false)));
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
      const input: CreateInstanceInput = { appId: body.appId, name, size: body.size, region: body.region, tier: body.tier, months: body.months, timeZone: knownZone(body.timeZone) };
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

  // ---- test card and test controls (the fake payment driver only) ---------------------------------

  const failsOnRenewal = (orgId: string, fails: boolean) => db.update(customers).set({ cardFailsAtRenewal: fails }).where(eq(customers.orgId, orgId));

  /** Add or change the card; anything unpaid is charged to it at once. */
  api.post<{ Body: TestCardInput }>("/test-pay/card", { preHandler: requireTeamAdmin }, async (req, reply) => {
    const { card, cardId } = req.body ?? ({} as TestCardInput);
    if (!["works", "declined", "fails_at_renewal"].includes(card)) return reply.code(400).send(err("Pick a test card."));
    if (card === "declined") return reply.code(402).send(err("Your card was declined."));
    const fingerprint = typeof cardId === "string" && cardId.trim() ? `fp_${cardId.trim().slice(0, 40)}` : `fp_${randomUUID()}`;
    const set = { cardBrand: "Visa", cardLast4: card === "works" ? "4242" : "0341", cardFingerprint: fingerprint, cardFailsAtRenewal: false };
    await db.insert(customers).values({ orgId: req.caller.orgId, ...set }).onConflictDoUpdate({ target: customers.orgId, set });
    await payOutstanding(db, req.caller.orgId);
    if (card === "fails_at_renewal") await failsOnRenewal(req.caller.orgId, true);
    return { ok: true };
  });

  api.post<{ Body: { action: TestControl } }>("/test-pay/controls", { preHandler: requireTeamAdmin }, async (req, reply) => {
    const orgId = req.caller.orgId;
    const action = req.body?.action;
    const now = Date.now();
    if (action === "expire_credit") {
      await db.update(credits).set({ expiresAt: new Date(now) }).where(and(eq(credits.userId, req.caller.userId), isNull(credits.usedAt)));
    } else if (action === "fail_server") {
      await db.insert(customers).values({ orgId, failNextServer: true }).onConflictDoUpdate({ target: customers.orgId, set: { failNextServer: true } });
    } else if (action === "fail_charge") {
      const done = await failsOnRenewal(orgId, true).returning({ id: customers.orgId });
      if (!done.length) return reply.code(409).send(err("Order something first: there is no card to fail yet."));
    } else if (action === "renew") {
      await db.update(subscriptions).set({ periodEnd: new Date(now) }).where(and(eq(subscriptions.orgId, orgId), eq(subscriptions.status, "active")));
      await runBilling(db, now, orgId);
    } else if (action === "skip_week") {
      const week = sqlTag`interval '7 days'`;
      await db.transaction(async (tx) => {
        await tx
          .update(subscriptions)
          .set({ periodStart: sqlTag`${subscriptions.periodStart} - ${week}`, periodEnd: sqlTag`${subscriptions.periodEnd} - ${week}`, pastDueAt: sqlTag`${subscriptions.pastDueAt} - ${week}` })
          .where(eq(subscriptions.orgId, orgId));
        await tx.update(instances).set({ cancelAt: sqlTag`${instances.cancelAt} - ${week}` }).where(eq(instances.orgId, orgId));
      });
      await runBilling(db, now, orgId);
    } else {
      return reply.code(400).send(err("Unknown test control."));
    }
    return { ok: true };
  });

  // ---- when a server could not be created ------------------------------------------------------------

  /** The team's instance whose setup failed, with its subscription. */
  const failedOne = async (orgId: string, id: string) => {
    const [row] = await db
      .select({ i: instances, s: subscriptions })
      .from(instances)
      .innerJoin(subscriptions, eq(subscriptions.instanceId, instances.id))
      .where(and(eq(instances.id, id), eq(instances.orgId, orgId), isNull(instances.deletedAt)));
    return row;
  };

  api.post<{ Params: { id: string }; Body: { region: string } }>("/instances/:id/retry", { preHandler: requireTeamAdmin }, async (req, reply) => {
    const row = await failedOne(req.caller.orgId, req.params.id);
    if (!row) return reply.code(404).send(err("That instance does not exist."));
    if (row.i.status !== "failed") return reply.code(409).send(err("This instance is not waiting for a new location."));
    // the failed attempt's server is removed in the background; a new one must not start on top of it
    const [leftover] = await db.select({ id: servers.id }).from(servers).where(and(eq(servers.instanceId, row.i.id), ne(servers.status, "deleted")));
    if (leftover) return reply.code(409).send(err("We are still cleaning up the failed attempt. Try again in a minute."));
    const config = await loadPricing(db);
    const plan = config.plans.find((p) => p.tier === row.i.tier && p.size === row.i.size);
    const offer = plan ? pickOffer(config, plan, String(req.body?.region), row.i.months as 1 | 3 | 6 | 12) : null;
    if (!offer) return reply.code(409).send(err("That location has no server for your plan right now."));
    const [app] = await db.select({ name: catalogApps.name }).from(catalogApps).where(eq(catalogApps.id, row.i.appId));
    await db.transaction(async (tx) => {
      const [moved] = await tx
        .update(instances)
        .set({ status: "ordered", region: offer.region, offerId: offer.id, offerCost: offer.cost })
        .where(and(eq(instances.id, row.i.id), eq(instances.status, "failed")))
        .returning({ id: instances.id });
      if (!moved) return; // clicked twice
      await tx.insert(instanceJobs).values(provisionJob(row.i.id, app?.name ?? row.i.appId));
      // the paid period starts when the server is ordered again, so nothing is lost to the failed attempt
      const now = Date.now();
      await tx.update(subscriptions).set({ periodStart: new Date(now), periodEnd: new Date(addMonths(now, row.s.months)) }).where(eq(subscriptions.id, row.s.id));
      await enqueue(tx as unknown as Db, "instance.ordered", { instanceId: row.i.id });
    });
    return viewOne(req.caller.orgId, row.i.id);
  });

  /** Money back for a server we could not create; credit and coupon are usable again. */
  api.post<{ Params: { id: string } }>("/instances/:id/refund", { preHandler: requireTeamAdmin }, async (req, reply) => {
    const row = await failedOne(req.caller.orgId, req.params.id);
    if (!row) return reply.code(404).send(err("That instance does not exist."));
    if (row.i.status !== "failed") return reply.code(409).send(err("Only an order we could not deliver can be refunded."));
    await db.transaction(async (tx) => {
      const [gone] = await tx
        .update(instances)
        .set({ status: "deleted", deletedAt: new Date(), env: [] })
        .where(and(eq(instances.id, row.i.id), eq(instances.status, "failed")))
        .returning({ id: instances.id });
      if (!gone) return;
      await tx.update(subscriptions).set({ status: "ended" }).where(eq(subscriptions.id, row.s.id));
      const paid = await tx.update(invoices).set({ status: "refunded" }).where(and(eq(invoices.subscriptionId, row.s.id), eq(invoices.status, "paid"))).returning({ id: invoices.id });
      for (const { id } of paid) {
        await tx.update(credits).set({ usedAt: null, usedInvoiceId: null, cardFingerprint: null }).where(eq(credits.usedInvoiceId, id));
        await tx.delete(couponRedemptions).where(eq(couponRedemptions.invoiceId, id));
      }
    });
    return { ok: true };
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
        downSince: i.downSince?.toISOString(),
        activeJob: job ? { id: job.id, kind: job.kind as JobKind } : undefined,
        monthlyPrice: Math.round(s.price / s.months),
        appVersion: app?.version ?? "",
        ipv4: i.ipv4,
        createdAt: i.createdAt.toISOString(),
        cancelAt: i.cancelAt?.toISOString(),
        suspendedReason: i.suspendedReason ?? undefined,
      };
    });
  }
  const viewOne = async (orgId: string, id: string) => (await views(orgId, id))[0];

  api.get("/instances", async (req) => views(req.caller.orgId));

  api.get<{ Params: { id: string } }>("/instances/:id", async (req, reply) => (await viewOne(req.caller.orgId, req.params.id)) ?? reply.code(404).send(err("That instance does not exist.")));

  /** An order we could not deliver is settled by a new location or a refund; deleting or cancelling would keep the money. */
  const undelivered = async (orgId: string, id: string) => (await failedOne(orgId, id))?.i.status === "failed";
  const SETTLE_FIRST = "This order could not be set up. Pick another location or take the refund.";

  api.delete<{ Params: { id: string } }>("/instances/:id", { preHandler: requireTeamAdmin }, async (req, reply) => {
    if (await undelivered(req.caller.orgId, req.params.id)) return reply.code(409).send(err(SETTLE_FIRST));
    const done = await db.transaction(async (tx) => {
      const gone = await tx
        .update(instances)
        .set({ status: "deleted", deletedAt: new Date(), env: [] })
        .where(and(eq(instances.id, req.params.id), eq(instances.orgId, req.caller.orgId), isNull(instances.deletedAt)))
        .returning({ id: instances.id });
      if (gone.length) {
        const [s] = await tx.select({ id: subscriptions.id }).from(subscriptions).where(eq(subscriptions.instanceId, gone[0].id)).for("update");
        if (s) {
          await tx.update(subscriptions).set({ status: "ended", pastDueAt: null }).where(eq(subscriptions.id, s.id));
          await tx.update(invoices).set({ status: "void" }).where(and(eq(invoices.subscriptionId, s.id), inArray(invoices.status, ["open", "failed"])));
        }
      }
      return gone.length;
    });
    return done ? { ok: true } : reply.code(404).send(err("That instance does not exist."));
  });

  api.post<{ Params: { id: string } }>("/instances/:id/cancel", { preHandler: requireTeamAdmin }, async (req, reply) => {
    if (await undelivered(req.caller.orgId, req.params.id)) return reply.code(409).send(err(SETTLE_FIRST));
    await db.transaction(async (tx) => {
      const [s] = await tx
        .select({ s: subscriptions })
        .from(subscriptions)
        .innerJoin(instances, eq(instances.id, subscriptions.instanceId))
        .where(and(eq(instances.id, req.params.id), eq(instances.orgId, req.caller.orgId), isNull(instances.deletedAt)));
      if (!s || s.s.status === "ended") return;
      // nothing has been paid for the time after an unpaid renewal, so cancelling then stops it at once
      if (s.s.status === "past_due") return endSubscription(tx, s.s.id, req.params.id, new Date());
      await tx.update(subscriptions).set({ status: "cancelled" }).where(eq(subscriptions.id, s.s.id));
      await tx.update(instances).set({ cancelAt: s.s.periodEnd }).where(eq(instances.id, req.params.id));
    });
    return (await viewOne(req.caller.orgId, req.params.id)) ?? reply.code(404).send(err("That instance does not exist."));
  });

  api.post<{ Params: { id: string } }>("/instances/:id/resume", { preHandler: requireTeamAdmin }, async (req, reply) => {
    const [ended] = await db.select({ id: subscriptions.id }).from(subscriptions).innerJoin(instances, eq(instances.id, subscriptions.instanceId)).where(and(eq(instances.id, req.params.id), eq(instances.orgId, req.caller.orgId), eq(subscriptions.status, "ended")));
    if (ended) return reply.code(409).send(err("The paid period is over, so this can no longer be resumed."));
    await db.transaction(async (tx) => {
      const [i] = await tx.select().from(instances).where(and(eq(instances.id, req.params.id), eq(instances.orgId, req.caller.orgId), isNull(instances.deletedAt)));
      if (!i?.cancelAt) return;
      await tx.update(subscriptions).set({ status: "active" }).where(and(eq(subscriptions.instanceId, i.id), ne(subscriptions.status, "ended")));
      await tx.update(instances).set({ cancelAt: null }).where(eq(instances.id, i.id));
    });
    return (await viewOne(req.caller.orgId, req.params.id)) ?? reply.code(404).send(err("That instance does not exist."));
  });

  // ---- stop, start and restart -------------------------------------------------------------------
  // The switch is written here; the worker tells the server's agent and finishes the job when the app has followed.

  const POWER_STEPS = { stop: ["Stopping the app"], start: ["Starting the app", "Health check"], restart: ["Restarting the app", "Health check"] } as const;

  async function power(orgId: string, id: string, kind: keyof typeof POWER_STEPS): Promise<{ job: Job } | { error: string; code: number }> {
    return db.transaction(async (tx) => {
      const [i] = await tx.select().from(instances).where(and(eq(instances.id, id), eq(instances.orgId, orgId), isNull(instances.deletedAt))).for("update");
      if (!i) return { error: "That instance does not exist.", code: 404 };
      const [busy] = await tx.select({ id: instanceJobs.id }).from(instanceJobs).where(and(eq(instanceJobs.instanceId, id), eq(instanceJobs.status, "running")));
      if (busy) return { error: "Something is already running on this instance. Try again when it finishes.", code: 409 };
      if (kind === "start") {
        const [ended] = await tx.select({ id: subscriptions.id }).from(subscriptions).where(and(eq(subscriptions.instanceId, id), eq(subscriptions.status, "ended")));
        if (i.status !== "stopped" || ended) return { error: ended ? "The paid period is over, so this can no longer be started." : "This instance is not stopped.", code: 409 };
      } else if (i.status !== "running") {
        return { error: kind === "stop" ? "Only a running instance can be stopped." : "Only a running instance can be restarted.", code: 409 };
      }
      const [server] = await tx.select({ id: servers.id }).from(servers).where(and(eq(servers.instanceId, id), ne(servers.status, "deleted")));
      const steps = POWER_STEPS[kind].map((label, n) => ({ label, state: n === 0 ? ("running" as const) : ("pending" as const) }));
      const row = { id: `job_${randomUUID().replace(/-/g, "").slice(0, 16)}`, instanceId: id, kind, steps };
      if (server) {
        await tx.update(instances).set(kind === "restart" ? { restartCount: sqlTag`${instances.restartCount} + 1` } : { power: kind === "stop" ? "off" : "on" }).where(eq(instances.id, id));
        const [made] = await tx.insert(instanceJobs).values(row).returning();
        return { job: jobView(made) };
      }
      // no real server (setup is simulated): nothing to wait for
      await tx.update(instances).set(kind === "stop" ? { status: "stopped", health: "unknown", power: "off" } : { status: "running", health: "healthy", power: "on" }).where(eq(instances.id, id));
      const [made] = await tx.insert(instanceJobs).values({ ...row, status: "done", finishedAt: new Date(), steps: steps.map((s) => ({ ...s, state: "done" as const })) }).returning();
      return { job: jobView(made) };
    });
  }
  const jobView = (j: typeof instanceJobs.$inferSelect): Job => ({
    id: j.id,
    kind: j.kind as JobKind,
    instanceId: j.instanceId,
    status: j.status,
    startedAt: j.startedAt.toISOString(),
    finishedAt: j.finishedAt?.toISOString(),
    steps: j.steps,
    note: j.note ?? undefined,
  });

  for (const kind of ["stop", "start"] as const) {
    api.post<{ Params: { id: string } }>(`/instances/${"{id}"}/${kind}`.replace("{id}", ":id"), { preHandler: requireTeamAdmin }, async (req, reply) => {
      const r = await power(req.caller.orgId, req.params.id, kind);
      return "job" in r ? r.job : reply.code(r.code).send(err(r.error));
    });
  }
  api.post<{ Params: { id: string } }>("/instances/:id/restart", { preHandler: requireTeamAdmin }, async (req, reply) => {
    const r = await power(req.caller.orgId, req.params.id, "restart");
    return "job" in r ? viewOne(req.caller.orgId, req.params.id) : reply.code(r.code).send(err(r.error));
  });

  api.get<{ Params: { id: string } }>("/jobs/:id", async (req, reply): Promise<Job | unknown> => {
    const [row] = await db
      .select({ j: instanceJobs })
      .from(instanceJobs)
      .innerJoin(instances, eq(instances.id, instanceJobs.instanceId))
      .where(and(eq(instanceJobs.id, req.params.id), eq(instances.orgId, req.caller.orgId)));
    return row ? jobView(row.j) : reply.code(404).send(err("That task does not exist."));
  });

  // ---- billing --------------------------------------------------------------------------------------

  const live = (orgId: string) => and(eq(subscriptions.orgId, orgId), ne(subscriptions.status, "ended"), isNull(instances.deletedAt));

  api.get("/billing/summary", async (req): Promise<BillingSummary> => {
    const rows = await db.select({ s: subscriptions }).from(subscriptions).innerJoin(instances, eq(instances.id, subscriptions.instanceId)).where(and(live(req.caller.orgId), ne(subscriptions.status, "cancelled")));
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
      db.select().from(invoices).where(and(eq(invoices.orgId, orgId), ne(invoices.status, "void"))).orderBy(desc(invoices.issuedAt), desc(invoices.number)).limit(100),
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
    const late = rows.filter((r) => r.s.status === "past_due" && r.s.pastDueAt);
    const owed = bills.filter((b) => b.status === "failed" || b.status === "open");
    const since = late.map((r) => r.s.pastDueAt!.getTime()).sort((a, b) => a - b)[0];
    const oldest = owed[owed.length - 1];
    return {
      state: rows.some((r) => r.i.suspendedReason === "payment") ? "suspended" : late.length && oldest ? "past_due" : "ok",
      pastDue:
        late.length && oldest
          ? {
              invoiceId: oldest.id,
              number: invoiceNumber(oldest.number),
              amount: owed.reduce((sum, b) => sum + b.amount, 0),
              failedAt: new Date(since).toISOString(),
              reason: oldest.failureReason ?? "The charge did not go through.",
              suspendAt: new Date(since + SUSPEND_AFTER_DAYS * 86_400_000).toISOString(),
            }
          : undefined,
      testPayments: paymentDriver().name === "fake",
      currency: "USD",
      paymentMethod: cust?.cardLast4 ? { brand: cust.cardBrand ?? "Card", last4: cust.cardLast4, expMonth: 12, expYear: new Date().getUTCFullYear() + 3 } : null,
      lines,
      invoices: bills.map((b) => ({
        id: b.id,
        number: invoiceNumber(b.number),
        issuedAt: b.issuedAt.toISOString().slice(0, 10),
        amount: b.amount,
        status: b.status as BillingDetails["invoices"][number]["status"], // void ones are not selected
        description: b.description,
        discount: b.discount || undefined,
      })),
    };
  });
}
