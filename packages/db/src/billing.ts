// What happens to a subscription over time: renewal, failed payment, retries, suspension, the end after a
// cancellation, and deletion of kept data. The worker runs it every minute; the API runs it for one team after a
// card change or a test control. Each step locks the subscription and re-checks it, so running twice is harmless.
import { and, eq, inArray, isNull, lte } from "drizzle-orm";
import { addMonths, couponDiscount } from "@vps/types/pricing";
import type { Db } from "./index.ts";
import { couponRedemptions, coupons, customers, instances, invoices, subscriptions } from "./schema.ts";

const DAY = 86_400_000;
/** Automatic retries, days after the first failure. */
export const RETRY_DAYS = [1, 3, 5];
/** Unpaid this long: the instance is paused (data kept). */
export const SUSPEND_AFTER_DAYS = 7;
/** Data kept after a cancelled instance stops. */
export const KEEP_DAYS = 30;

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Sub = typeof subscriptions.$inferSelect;

const id = (prefix: string) => `${prefix}_${crypto.randomUUID()}`;

/** Why the card on file cannot be charged; null = the charge goes through. Today only the fake driver exists. */
async function declineReason(tx: Tx, orgId: string): Promise<string | null> {
  const [c] = await tx.select().from(customers).where(eq(customers.orgId, orgId));
  if (!c?.cardFingerprint) return "There is no card on file.";
  return c.cardFailsAtRenewal ? "Your bank declined the charge." : null;
}

const periodName = (months: number) => (months === 12 ? "1 year" : months === 1 ? "1 month" : `${months} months`);

/** What this renewal costs after any coupon that still applies. */
async function amountDue(tx: Tx, sub: Sub) {
  if (!sub.couponId || sub.couponPaymentsLeft === 0) return { amount: sub.price, discount: 0 };
  const [c] = await tx.select().from(coupons).where(eq(coupons.id, sub.couponId));
  const discount = c ? couponDiscount(c, sub.price) : 0;
  return { amount: sub.price - discount, discount };
}

/**
 * Marks the unpaid invoice paid and moves the subscription into the new period. A suspended instance starts a fresh
 * period today; otherwise the new period follows the old one without a gap.
 */
async function settle(tx: Tx, sub: Sub, invoice: typeof invoices.$inferSelect, now: number) {
  const [inst] = await tx.select().from(instances).where(eq(instances.id, sub.instanceId));
  const paused = inst?.status === "suspended" && inst.suspendedReason === "payment";
  const start = paused ? now : sub.periodEnd.getTime();
  await tx.update(invoices).set({ status: "paid", failureReason: null }).where(eq(invoices.id, invoice.id));
  await tx
    .update(subscriptions)
    .set({
      status: "active",
      pastDueAt: null,
      retries: 0,
      periodStart: new Date(start),
      periodEnd: new Date(addMonths(start, sub.months)),
      couponPaymentsLeft: sub.couponPaymentsLeft == null ? null : Math.max(0, sub.couponPaymentsLeft - 1),
    })
    .where(eq(subscriptions.id, sub.id));
  if (invoice.discount > 0 && sub.couponId) {
    await tx
      .insert(couponRedemptions)
      .values({ couponId: sub.couponId, orgId: sub.orgId, userId: inst?.createdBy ?? "", invoiceId: invoice.id, discount: invoice.discount, renewal: true })
      .onConflictDoNothing();
  }
  if (paused) await tx.update(instances).set({ status: "running", health: "healthy", suspendedReason: null, power: "on" }).where(eq(instances.id, sub.instanceId));
}

/** The subscription stops for good: the server is switched off, anything unpaid is written off. */
export async function endSubscription(tx: Tx, subId: string, instanceId: string, stoppedAt: Date) {
  await tx.update(subscriptions).set({ status: "ended", pastDueAt: null }).where(eq(subscriptions.id, subId));
  await tx.update(invoices).set({ status: "void" }).where(and(eq(invoices.subscriptionId, subId), inArray(invoices.status, ["open", "failed"])));
  await tx.update(instances).set({ status: "stopped", health: "unknown", suspendedReason: null, cancelAt: stoppedAt, power: "off" }).where(eq(instances.id, instanceId));
}

async function advance(tx: Tx, subId: string, now: number) {
  const [sub] = await tx.select().from(subscriptions).where(eq(subscriptions.id, subId)).for("update");
  if (!sub || sub.status === "ended") return;
  const due = sub.periodEnd.getTime() <= now;

  if (sub.status === "cancelled") {
    if (due) await endSubscription(tx, sub.id, sub.instanceId, sub.periodEnd);
    return;
  }

  if (sub.status === "active") {
    if (!due) return;
    const [state] = await tx.select({ status: instances.status }).from(instances).where(eq(instances.id, sub.instanceId));
    if (state?.status === "failed") return; // never charge again for a server we have not delivered
    const { amount, discount } = await amountDue(tx, sub);
    const [inst] = await tx.select({ name: instances.name }).from(instances).where(eq(instances.id, sub.instanceId));
    const why = amount > 0 ? await declineReason(tx, sub.orgId) : null;
    const [invoice] = await tx
      .insert(invoices)
      .values({ id: id("inv"), orgId: sub.orgId, subscriptionId: sub.id, description: `${inst?.name ?? "Instance"}, ${periodName(sub.months)}`, amount, discount, status: why ? "failed" : "open", failureReason: why, issuedAt: new Date(now) })
      .returning();
    if (why) await tx.update(subscriptions).set({ status: "past_due", pastDueAt: new Date(now), retries: 0 }).where(eq(subscriptions.id, sub.id));
    else await settle(tx, sub, invoice, now);
    return;
  }

  // past due: retry on the set days, pause after a week
  const since = sub.pastDueAt?.getTime() ?? now;
  if (sub.retries < RETRY_DAYS.length && now >= since + RETRY_DAYS[sub.retries] * DAY) {
    if (await tryPay(tx, sub, now)) return;
    await tx.update(subscriptions).set({ retries: sub.retries + 1 }).where(eq(subscriptions.id, sub.id));
  }
  if (now >= since + SUSPEND_AFTER_DAYS * DAY) {
    await tx
      .update(instances)
      .set({ status: "suspended", health: "unknown", suspendedReason: "payment", power: "off" })
      .where(and(eq(instances.id, sub.instanceId), inArray(instances.status, ["running", "stopped"]), isNull(instances.deletedAt)));
  }
}

/** Charges a past-due subscription's unpaid invoice; true when it is now paid. */
async function tryPay(tx: Tx, sub: Sub, now: number) {
  const [invoice] = await tx.select().from(invoices).where(and(eq(invoices.subscriptionId, sub.id), inArray(invoices.status, ["open", "failed"])));
  if (!invoice) return false;
  const why = invoice.amount > 0 ? await declineReason(tx, sub.orgId) : null;
  if (why) {
    await tx.update(invoices).set({ status: "failed", failureReason: why }).where(eq(invoices.id, invoice.id));
    return false;
  }
  await settle(tx, sub, invoice, now);
  return true;
}

/** A card was added or changed: collect everything the team owes right away. */
export async function payOutstanding(db: Db, orgId: string, now = Date.now()) {
  const due = await db.select({ id: subscriptions.id }).from(subscriptions).where(and(eq(subscriptions.orgId, orgId), eq(subscriptions.status, "past_due")));
  for (const s of due)
    await db.transaction(async (tx) => {
      const [sub] = await tx.select().from(subscriptions).where(eq(subscriptions.id, s.id)).for("update");
      if (sub?.status === "past_due") await tryPay(tx, sub, now);
    });
}

/** Moves every subscription (or one team's) forward to `now`, and deletes data that has been kept long enough. */
export async function runBilling(db: Db, now = Date.now(), orgId?: string) {
  const mine = orgId ? eq(subscriptions.orgId, orgId) : undefined;
  const rows = await db
    .select({ id: subscriptions.id, status: subscriptions.status })
    .from(subscriptions)
    .where(and(mine, inArray(subscriptions.status, ["active", "cancelled", "past_due"])));
  const failed: string[] = [];
  for (const s of rows) {
    try {
      await db.transaction((tx) => advance(tx, s.id, now));
    } catch (e) {
      failed.push(`${s.id}: ${e instanceof Error ? e.message : e}`); // one bad row must not stop the others
    }
  }
  await db
    .update(instances)
    .set({ status: "deleted", deletedAt: new Date(now), env: [] })
    .where(and(orgId ? eq(instances.orgId, orgId) : undefined, isNull(instances.deletedAt), eq(instances.status, "stopped"), lte(instances.cancelAt, new Date(now - KEEP_DAYS * DAY))));
  if (failed.length) throw new Error(`billing failed for ${failed.join("; ")}`);
}
