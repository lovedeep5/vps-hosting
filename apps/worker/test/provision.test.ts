// The fake provider walks a paid order to "running". Needs Postgres and Redis.
process.env.FAKE_STEP_SCALE = "0.01";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { and, connect, customers, enqueue, eq, instanceJobs, instances, offers, plans, runMigrations, tierPlans } from "@vps/db";
import { provisionFake } from "../src/provision.ts";
import { startWorker } from "../src/worker.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://vps:vps@localhost:55432/vps";
const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:56379";
const { sql, db } = connect(DATABASE_URL, 2);
let worker: Awaited<ReturnType<typeof startWorker>>;
const run = `${process.pid}${Date.now()}`;
/** Catalog rows this file had to add. Left behind, they would make the API think the catalog is already seeded. */
const added = { plan: false, tierPlan: false };

before(async () => {
  await runMigrations(DATABASE_URL);
  worker = await startWorker({ databaseUrl: DATABASE_URL, redisUrl: REDIS_URL, prefix: `prov-${run}`, relayEveryMs: 100, billingEveryMs: 0, log: () => {} });
});
after(async () => {
  await worker.stop();
  await sql`delete from instance_jobs where instance_id like ${`ins_prov_${run}%`}`;
  await sql`delete from instances where id like ${`ins_prov_${run}%`}`;
  await sql`delete from customers where org_id = ${`org_prov_${run}`}`;
  await db.delete(offers).where(eq(offers.region, `zz${run}`));
  if (added.tierPlan) await db.delete(tierPlans).where(and(eq(tierPlans.tier, "standard"), eq(tierPlans.size, "1gb")));
  if (added.plan) await db.delete(plans).where(eq(plans.size, "1gb"));
  await sql.end();
});

async function order(id: string) {
  await db.insert(instances).values({ id, orgId: `org_prov_${run}`, createdBy: "u", name: id.slice(-12), appId: "uptime-kuma", tier: "standard", size: "1gb", region: "us", months: 1, offerId: "x", offerCost: 300 });
  const steps = ["Payment confirmed", "Creating your server", "Installing Docker and the agent", "Deploying Uptime Kuma", "Issuing SSL certificate", "Health check"].map((label, n) => ({ label, state: n === 0 ? ("done" as const) : ("pending" as const) }));
  await db.insert(instanceJobs).values({ id: `job_${id}`, instanceId: id, kind: "provision", steps });
}
const state = async (id: string) => {
  const [i] = await db.select().from(instances).where(eq(instances.id, id));
  const [j] = await db.select().from(instanceJobs).where(eq(instanceJobs.instanceId, id));
  return { i, j };
};

test("a paid order goes ordered > provisioning > deploying > running through the queue", async () => {
  const id = `ins_prov_${run}_a`;
  await order(id);
  await db.transaction((tx) => enqueue(tx, "instance.ordered", { instanceId: id }));
  const end = Date.now() + 15_000;
  for (;;) {
    const { i, j } = await state(id);
    if (i.status === "running" && j.status === "done") {
      assert.equal(i.health, "healthy");
      assert.match(i.ipv4, /^203\.0\.113\./);
      assert.ok(j.steps.every((s) => s.state === "done"));
      assert.ok(j.finishedAt);
      return;
    }
    assert.ok(Date.now() < end, `stuck at ${i.status}`);
    await new Promise((r) => setTimeout(r, 50));
  }
});

test("running it again, or after a crash mid-way, finishes once and leaves a finished order alone", async () => {
  const id = `ins_prov_${run}_b`;
  await order(id);
  // a crashed run left step 2 "running" and step 1 done
  const { j } = await state(id);
  const steps = j.steps.map((s, n) => (n === 1 ? { ...s, state: "done" as const } : n === 2 ? { ...s, state: "running" as const } : s));
  await db.update(instanceJobs).set({ steps }).where(eq(instanceJobs.id, j.id));
  await provisionFake(db, id);
  const done = await state(id);
  assert.equal(done.i.status, "running");
  assert.ok(done.j.steps.every((s) => s.state === "done"));
  const ip = done.i.ipv4;
  assert.deepEqual(await provisionFake(db, id), { skipped: true });
  assert.equal((await state(id)).i.ipv4, ip);
});

test("a deleted order is not set up", async () => {
  const id = `ins_prov_${run}_c`;
  await order(id);
  await db.update(instances).set({ status: "deleted", deletedAt: new Date() }).where(eq(instances.id, id));
  assert.deepEqual(await provisionFake(db, id), { skipped: true });
  assert.equal((await state(id)).i.status, "deleted");
});

test("a server that cannot be created is bought from the next option, and the order fails when there is none", async () => {
  // its own region, so the real catalog is left alone; the plan rows come with the seeded catalog or are added here
  const region = `zz${run}`;
  added.plan = (await db.insert(plans).values({ size: "1gb", name: "1 GB", cpu: 1, memoryGb: 1, diskGb: 25 }).onConflictDoNothing().returning()).length > 0;
  added.tierPlan = (await db.insert(tierPlans).values({ tier: "standard", size: "1gb", minProfit: 50, price1: 900, price3: 2600, price6: 4900, price12: 9000 }).onConflictDoNothing().returning()).length > 0;
  const offer = (id: string, cost: number) => ({ id: `${id}_${run}`, tier: "standard" as const, size: "1gb", region, provider: "digitalocean" as const, sku: id, cpu: 1, memoryGb: 1, diskGb: 25, cost });
  await db.insert(offers).values([offer("first", 200), offer("second", 300)]);
  const failNext = () => db.insert(customers).values({ orgId: `org_prov_${run}`, failNextServer: true }).onConflictDoUpdate({ target: customers.orgId, set: { failNextServer: true } });

  const a = `ins_prov_${run}_d`;
  await order(a);
  await db.update(instances).set({ region, offerId: `first_${run}` }).where(eq(instances.id, a));
  await failNext();
  await provisionFake(db, a);
  const ok = await state(a);
  assert.deepEqual([ok.i.status, ok.i.offerId], ["running", `second_${run}`]);

  await db.update(offers).set({ inStock: false }).where(eq(offers.id, `second_${run}`));
  const b = `ins_prov_${run}_e`;
  await order(b);
  await db.update(instances).set({ region, offerId: `first_${run}` }).where(eq(instances.id, b));
  await failNext();
  assert.deepEqual(await provisionFake(db, b), { failed: true });
  const bad = await state(b);
  assert.deepEqual([bad.i.status, bad.j.status, bad.j.steps[1].state], ["failed", "failed", "failed"]);
});
