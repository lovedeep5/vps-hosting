// Simulated server provider (until Phase 3): walks a paid order through its setup steps with delays, writing the
// same instance and job records a real provider will. Safe to run twice: finished steps are skipped, a step left
// "running" by a crashed run is redone, and a finished job is left alone.
import { and, customers, eq, instanceJobs, instances, offers, plans, settings, tierPlans, type Db } from "@vps/db";
import { pickOffer } from "@vps/types/pricing";
import type { Months, PricingConfig } from "@vps/types";

/** Seconds each step takes (the first, "Payment confirmed", is already done when the order is placed). About a minute in all. */
const STEP_SECONDS = [0, 10, 12, 14, 9, 6];
/** The step at which the app is being installed: status "deploying" from here. */
const DEPLOY_FROM = 3;

/** The step that buys the server from the provider. */
const CREATE_STEP = 1;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** FAKE_STEP_SCALE=0.01 makes tests fast; 1 is about a minute. */
const scale = () => Number(process.env.FAKE_STEP_SCALE ?? "1");

export async function provisionFake(db: Db, instanceId: string) {
  const [job] = await db.select().from(instanceJobs).where(and(eq(instanceJobs.instanceId, instanceId), eq(instanceJobs.kind, "provision"), eq(instanceJobs.status, "running")));
  if (!job) return { skipped: true };
  const [inst] = await db.select().from(instances).where(eq(instances.id, instanceId));
  if (!inst || inst.deletedAt) return { skipped: true };

  const steps: typeof job.steps = job.steps.map((s) => ({ ...s, state: s.state === "running" ? ("pending" as const) : s.state }));
  const save = (status: "running" | "done" | "failed" = "running") =>
    db
      .update(instanceJobs)
      .set({ steps, status, finishedAt: status === "running" ? null : new Date() })
      .where(eq(instanceJobs.id, job.id));

  for (let n = 0; n < steps.length; n++) {
    if (steps[n].state === "done") continue;
    steps[n].state = "running";
    await save();
    await db.update(instances).set({ status: n >= DEPLOY_FROM ? "deploying" : "provisioning" }).where(eq(instances.id, instanceId));
    await sleep((STEP_SECONDS[n] ?? 5) * 1000 * scale());
    if (n === CREATE_STEP && !(await createServer(db, instanceId))) {
      steps[n].state = "failed";
      await save("failed");
      await db.update(instances).set({ status: "failed" }).where(eq(instances.id, instanceId));
      return { failed: true };
    }
    steps[n].state = "done";
    await save();
  }

  const last = Number.parseInt(instanceId.replace(/\D/g, "").slice(-3) || "0", 10);
  await db.update(instances).set({ status: "running", health: "healthy", ipv4: `203.0.113.${(last % 200) + 20}` }).where(eq(instances.id, instanceId));
  await save("done");
  return { running: true };
}

/**
 * The fake provider creates a server unless the team's test control says the next one fails. A failure tries the next
 * usable option in the same location; false when there is none left.
 */
async function createServer(db: Db, instanceId: string) {
  const [inst] = await db.select().from(instances).where(eq(instances.id, instanceId));
  const fail = await db
    .update(customers)
    .set({ failNextServer: false })
    .where(and(eq(customers.orgId, inst.orgId), eq(customers.failNextServer, true)))
    .returning({ id: customers.orgId });
  if (!fail.length) return true;

  const [[plan], sizes, others, [fees]] = await Promise.all([
    db.select().from(tierPlans).where(and(eq(tierPlans.tier, inst.tier), eq(tierPlans.size, inst.size))),
    db.select().from(plans),
    db.select().from(offers).where(and(eq(offers.tier, inst.tier), eq(offers.size, inst.size), eq(offers.region, inst.region))),
    db.select().from(settings).where(eq(settings.key, "fees")),
  ]);
  if (!plan) return false;
  const config = {
    fees: { percent: fees?.value.percent ?? 5, fixed: fees?.value.fixed ?? 30, storage: fees?.value.storage ?? 30 },
    sizes: sizes.map(({ size, ...s }) => ({ id: size, ...s })),
    offers: others.filter((o) => o.id !== inst.offerId),
  } as unknown as PricingConfig;
  const next = pickOffer(
    config,
    { tier: plan.tier, size: plan.size as PricingConfig["plans"][number]["size"], onSale: true, minProfit: plan.minProfit, prices: { 1: plan.price1, 3: plan.price3, 6: plan.price6, 12: plan.price12 } },
    inst.region,
    inst.months as Months,
  );
  if (!next) return false;
  await db.update(instances).set({ offerId: next.id, offerCost: next.cost }).where(eq(instances.id, instanceId));
  return true;
}
