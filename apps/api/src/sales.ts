// Welcome credit and promo coupons: loading them for an order, and the staff screens that manage them.
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { and, couponRedemptions, coupons, credits, desc, eq, gt, isNull, settings, sqlTag, users, type Db } from "@vps/db";
import type { Coupon, CouponInput, CreditInfo, CreditSettings } from "@vps/types";
import { requireStaff } from "./auth.ts";

const CREDIT_KEY = "credit";

/** The Postgres error behind a failed query (drizzle wraps it): its code and, for unique clashes, the index name. */
export function pgError(e: unknown): { code?: string; constraint?: string } {
  const x = ((e as { cause?: unknown })?.cause ?? e) as { code?: string; constraint_name?: string; constraint?: string };
  return { code: x?.code, constraint: x?.constraint_name ?? x?.constraint };
}
const DAY = 86_400_000;
export const CREDIT_DEFAULTS: CreditSettings = { enabled: true, amount: 500, days: 3, minMemoryGb: 2 };

export async function creditSettings(db: Db): Promise<CreditSettings> {
  const [row] = await db.select().from(settings).where(eq(settings.key, CREDIT_KEY));
  const v = row?.value;
  if (!v) return CREDIT_DEFAULTS;
  return { enabled: v.enabled === 1, amount: v.amount ?? CREDIT_DEFAULTS.amount, days: v.days ?? CREDIT_DEFAULTS.days, minMemoryGb: v.minMemoryGb ?? CREDIT_DEFAULTS.minMemoryGb };
}

/** A credit the person can still spend, with the row id. */
export interface UsableCredit extends CreditInfo {
  id: string;
}

/**
 * The welcome credit is handed out the first time we look: it lasts `days` from when the person signed up, once per
 * person. Returns the credit that expires first among those still unused and unexpired.
 */
export async function usableCredit(db: Db, userId: string, now = Date.now()): Promise<UsableCredit | null> {
  const s = await creditSettings(db);
  if (s.enabled) {
    const [u] = await db.select({ createdAt: users.createdAt }).from(users).where(eq(users.id, userId));
    if (u) {
      await db
        .insert(credits)
        .values({ id: `crd_${randomUUID()}`, userId, kind: "welcome", amount: s.amount, expiresAt: new Date(u.createdAt.getTime() + s.days * DAY) })
        .onConflictDoNothing();
    }
  }
  const rows = await db
    .select()
    .from(credits)
    .where(and(eq(credits.userId, userId), isNull(credits.usedAt), gt(credits.expiresAt, new Date(now))))
    .orderBy(credits.expiresAt);
  const c = rows[0];
  if (!c) return null;
  return { id: c.id, amount: c.amount, expiresAt: c.expiresAt.toISOString(), kind: c.kind, minMemoryGb: c.kind === "welcome" ? s.minMemoryGb : 1 };
}

type CouponRow = typeof coupons.$inferSelect;

export const toCoupon = (r: CouponRow, uses = 0, discountGiven = 0): Coupon => ({
  id: r.id,
  code: r.code,
  kind: r.kind,
  value: r.value,
  applies: r.applies,
  count: r.count ?? undefined,
  tiers: (r.tiers ?? undefined) as Coupon["tiers"],
  sizes: (r.sizes ?? undefined) as Coupon["sizes"],
  periods: (r.periods ?? undefined) as Coupon["periods"],
  startsAt: r.startsAt?.toISOString(),
  endsAt: r.endsAt?.toISOString(),
  maxUses: r.maxUses ?? undefined,
  oncePerCustomer: r.oncePerCustomer,
  newCustomersOnly: r.newCustomersOnly,
  allowStacking: r.allowStacking,
  enabled: r.enabled,
  uses,
  discountGiven,
});

/** Every coupon with how often it was used and what it took off. */
export async function listCoupons(db: Db): Promise<Coupon[]> {
  const [rows, used] = await Promise.all([
    db.select().from(coupons).orderBy(desc(coupons.createdAt)),
    db
      .select({ id: couponRedemptions.couponId, n: sqlTag<number>`(count(*) filter (where not ${couponRedemptions.renewal}))::int`, sum: sqlTag<number>`coalesce(sum(${couponRedemptions.discount}), 0)::int` })
      .from(couponRedemptions)
      .groupBy(couponRedemptions.couponId),
  ]);
  const by = new Map(used.map((u) => [u.id, u]));
  return rows.map((r) => toCoupon(r, by.get(r.id)?.n ?? 0, by.get(r.id)?.sum ?? 0));
}

const int = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const TIERS = ["standard", "premium"], SIZES = ["1gb", "2gb", "4gb", "8gb", "16gb"], PERIODS = [1, 3, 6, 12];
const list = (v: unknown, allowed: unknown[]) => v == null || (Array.isArray(v) && v.every((x) => allowed.includes(x)));
const date = (v: unknown) => v == null || v === "" || (typeof v === "string" && !Number.isNaN(Date.parse(v)));

/** What a coupon save must satisfy; returns the first problem. */
function couponProblemIn(b: CouponInput | undefined): string | null {
  if (!b || typeof b !== "object") return "Nothing to save.";
  if (typeof b.code !== "string" || !/^[A-Za-z0-9_-]{3,32}$/.test(b.code.trim())) return "The code is 3 to 32 letters, numbers, dashes or underscores.";
  if (b.kind !== "percent" && b.kind !== "fixed") return "Pick percent or fixed amount.";
  if (b.kind === "percent" ? !int(b.value, 1, 100) : !int(b.value, 1, 10_000_000)) return b.kind === "percent" ? "A percent is 1 to 100." : "The amount must be more than zero.";
  if (!["first", "count", "every"].includes(b.applies)) return "Pick when it applies.";
  if (b.applies === "count" && !int(b.count, 1, 120)) return "Say how many payments it covers.";
  if (!list(b.tiers, TIERS) || !list(b.sizes, SIZES) || !list(b.periods, PERIODS)) return "Check the tier, plan and period limits.";
  if (!date(b.startsAt) || !date(b.endsAt)) return "Check the start and end dates.";
  if (b.startsAt && b.endsAt && Date.parse(b.startsAt) >= Date.parse(b.endsAt)) return "The end date must be after the start date.";
  if (b.maxUses != null && !int(b.maxUses, 1, 10_000_000)) return "Total uses must be 1 or more.";
  for (const k of ["oncePerCustomer", "newCustomersOnly", "allowStacking", "enabled"] as const) if (typeof b[k] !== "boolean") return "Check the switches.";
  return null;
}

const values = (b: CouponInput) => ({
  code: b.code.trim().toUpperCase(),
  kind: b.kind,
  value: b.value,
  applies: b.applies,
  count: b.applies === "count" ? b.count! : null,
  tiers: b.tiers?.length ? b.tiers : null,
  sizes: b.sizes?.length ? b.sizes : null,
  periods: b.periods?.length ? b.periods : null,
  startsAt: b.startsAt ? new Date(b.startsAt) : null,
  endsAt: b.endsAt ? new Date(b.endsAt) : null,
  maxUses: b.maxUses ?? null,
  oncePerCustomer: b.oncePerCustomer,
  newCustomersOnly: b.newCustomersOnly,
  allowStacking: b.allowStacking,
  enabled: b.enabled,
});

/** Register inside the authenticated scope. */
export function salesRoutes(api: FastifyInstance, db: Db) {
  api.get("/me/credit", async (req): Promise<CreditInfo | null> => {
    const c = await usableCredit(db, req.caller.userId);
    return c ? { amount: c.amount, expiresAt: c.expiresAt, kind: c.kind, minMemoryGb: c.minMemoryGb } : null;
  });

  api.get("/admin/coupons", { preHandler: requireStaff }, async () => listCoupons(db));

  api.post<{ Body: CouponInput }>("/admin/coupons", { preHandler: requireStaff }, async (req, reply) => {
    const error = couponProblemIn(req.body);
    if (error) return reply.code(400).send({ error });
    try {
      await db.insert(coupons).values({ id: `cpn_${randomUUID()}`, ...values(req.body) });
    } catch (e) {
      if (pgError(e).code === "23505") return reply.code(409).send({ error: "That code already exists." });
      throw e;
    }
    return listCoupons(db);
  });

  api.put<{ Params: { id: string }; Body: CouponInput }>("/admin/coupons/:id", { preHandler: requireStaff }, async (req, reply) => {
    const error = couponProblemIn(req.body);
    if (error) return reply.code(400).send({ error });
    try {
      const done = await db.update(coupons).set(values(req.body)).where(eq(coupons.id, req.params.id)).returning({ id: coupons.id });
      if (!done.length) return reply.code(404).send({ error: "That coupon does not exist." });
    } catch (e) {
      if (pgError(e).code === "23505") return reply.code(409).send({ error: "That code already exists." });
      throw e;
    }
    return listCoupons(db);
  });

  api.get("/admin/credit", { preHandler: requireStaff }, async () => creditSettings(db));

  api.put<{ Body: CreditSettings }>("/admin/credit", { preHandler: requireStaff }, async (req, reply) => {
    const b = req.body;
    if (!b || typeof b.enabled !== "boolean" || !int(b.amount, 0, 1_000_000) || !int(b.days, 1, 365) || !int(b.minMemoryGb, 1, 64)) {
      return reply.code(400).send({ error: "Check the credit settings: amount 0 or more, 1 to 365 days, a plan size of 1 GB or more." });
    }
    const value = { enabled: b.enabled ? 1 : 0, amount: b.amount, days: b.days, minMemoryGb: b.minMemoryGb };
    await db.insert(settings).values({ key: CREDIT_KEY, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
    return creditSettings(db);
  });

  api.post<{ Body: { email: string; amount: number; days: number } }>("/admin/credit/grant", { preHandler: requireStaff }, async (req, reply) => {
    const { email, amount, days } = req.body ?? ({} as never);
    if (typeof email !== "string" || !email.includes("@") || !int(amount, 1, 1_000_000) || !int(days, 1, 365)) {
      return reply.code(400).send({ error: "Give an email, an amount and a number of days." });
    }
    const [u] = await db.select({ id: users.id }).from(users).where(sqlTag`lower(${users.email}) = ${email.trim().toLowerCase()}`);
    if (!u) return reply.code(404).send({ error: "No customer has that email." });
    await db.insert(credits).values({ id: `crd_${randomUUID()}`, userId: u.id, kind: "granted", amount, expiresAt: new Date(Date.now() + days * DAY) });
    return { ok: true };
  });
}
