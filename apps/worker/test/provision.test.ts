// The fake provider walks a paid order to "running". Needs Postgres and Redis.
process.env.FAKE_STEP_SCALE = "0.01";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { connect, enqueue, eq, instanceJobs, instances, runMigrations } from "@vps/db";
import { provisionFake } from "../src/provision.ts";
import { startWorker } from "../src/worker.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://vps:vps@localhost:55432/vps";
const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:56379";
const { sql, db } = connect(DATABASE_URL, 2);
let worker: Awaited<ReturnType<typeof startWorker>>;
const run = `${process.pid}${Date.now()}`;

before(async () => {
  await runMigrations(DATABASE_URL);
  worker = await startWorker({ databaseUrl: DATABASE_URL, redisUrl: REDIS_URL, prefix: `prov-${run}`, relayEveryMs: 100, log: () => {} });
});
after(async () => {
  await worker.stop();
  await sql`delete from instance_jobs where instance_id like ${`ins_prov_${run}%`}`;
  await sql`delete from instances where id like ${`ins_prov_${run}%`}`;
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
