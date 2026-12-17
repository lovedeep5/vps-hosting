// Real-server lifecycle against a pretend provider. Needs Postgres and Redis.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { connect, eq, inArray, instanceJobs, instances, plans, runMigrations, servers, settings } from "@vps/db";
import { pickSize } from "../src/digitalocean.ts";
import { NoCapacity, provisionReal, reconcile, serverName, startingLimit, type Cloud, type ServerSpec } from "../src/servers.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://vps:vps@localhost:55432/vps";
const { sql, db } = connect(DATABASE_URL, 3);
const run = `${process.pid}${Date.now()}`;
const made: string[] = [];
process.env.AGENT_API_URL = "https://api.example.com";
let addedPlan = false;

/** Keeps what was asked of it; `fail` makes create throw, `lose` creates the server but loses the answer. */
function pretend() {
  const live = new Map<string, string>();
  const state = { creates: [] as ServerSpec[], destroyed: [] as string[], fail: null as Error | null, lose: false, live };
  const cloud: Cloud = {
    find: async (name) => live.get(name) ?? null,
    async create(spec) {
      state.creates.push(spec);
      if (state.fail) throw state.fail;
      const id = `d${state.creates.length}`;
      live.set(spec.name, id);
      if (state.lose) throw new Error("timed out");
      return id;
    },
    ip: async () => "203.0.113.9",
    async destroy(id) {
      state.destroyed.push(id);
      for (const [n, v] of live) if (v === id) live.delete(n);
    },
  };
  return { cloud, state };
}

async function order() {
  const id = `ins_srv_${run}_${made.length}`;
  made.push(id);
  await db.insert(instances).values({ id, orgId: `org_srv_${run}`, createdBy: "u", name: id.slice(-20), appId: "uptime-kuma", tier: "standard", size: "1gb", region: "us", months: 1, offerId: "x", offerCost: 300 });
  const steps = ["Payment confirmed", "Creating your server", "Installing Docker and the agent"].map((label, n) => ({ label, state: n === 0 ? ("done" as const) : ("pending" as const) }));
  await db.insert(instanceJobs).values({ id: `job_${id}`, instanceId: id, kind: "provision", steps });
  return id;
}
const look = async (id: string) => ({
  i: (await db.select().from(instances).where(eq(instances.id, id)))[0],
  j: (await db.select().from(instanceJobs).where(eq(instanceJobs.instanceId, id)))[0],
  s: (await db.select().from(servers).where(eq(servers.instanceId, id)))[0],
});
const later = () => Date.now() + 5 * 60_000;
const limit = (value: Record<string, number>) => db.insert(settings).values({ key: "servers", value }).onConflictDoUpdate({ target: settings.key, set: { value } });

before(async () => {
  await runMigrations(DATABASE_URL);
  addedPlan = (await db.insert(plans).values({ size: "1gb", name: "1 GB", cpu: 1, memoryGb: 1, diskGb: 25 }).onConflictDoNothing().returning()).length > 0;
  await limit({ paused: 0 });
});
after(async () => {
  await db.delete(settings).where(eq(settings.key, "servers"));
  await db.delete(servers).where(inArray(servers.instanceId, made));
  await db.delete(instanceJobs).where(inArray(instanceJobs.instanceId, made));
  await db.delete(instances).where(inArray(instances.id, made));
  if (addedPlan) await db.delete(plans).where(eq(plans.size, "1gb"));
  await sql.end();
});

test("an order gets one server, however often it runs, and deleting the instance removes it", async () => {
  const { cloud, state } = pretend();
  const id = await order();
  const both = await Promise.all([provisionReal(db, cloud, id), provisionReal(db, cloud, id)]);
  assert.equal(both.filter((r) => "created" in r).length, 1);
  await provisionReal(db, cloud, id, { now: later });
  assert.equal(state.creates.length, 1);
  assert.deepEqual([state.creates[0].name, state.creates[0].memoryGb], [serverName(id), 1]);
  const token = (await look(id)).s.registrationToken;
  assert.ok(token && token.length > 30 && state.creates[0].userData.includes(token), "the server gets its own one-time token");
  assert.ok(state.creates[0].userData.includes("https://api.example.com/agent/binary"));
  const a = await look(id);
  assert.deepEqual([a.s.status, a.s.ip, a.i.ipv4, a.i.status], ["active", "203.0.113.9", "203.0.113.9", "provisioning"]);
  assert.deepEqual(a.j.steps.map((s) => s.state), ["done", "done", "running"]);

  await reconcile(db, cloud, { only: [id] });
  assert.equal(state.destroyed.length, 0, "a live instance keeps its server");
  await db.update(instances).set({ status: "deleted", deletedAt: new Date() }).where(eq(instances.id, id));
  await reconcile(db, cloud, { only: [id] });
  await reconcile(db, cloud, { only: [id] });
  assert.deepEqual(state.destroyed, [a.s.providerId]);
  assert.equal((await look(id)).s.status, "deleted");
});

test("an answer lost on the way does not buy a second server", async () => {
  const { cloud, state } = pretend();
  const id = await order();
  state.lose = true;
  assert.ok("retry" in (await provisionReal(db, cloud, id)));
  assert.deepEqual(await provisionReal(db, cloud, id), { skipped: true }, "not again straight away");
  await reconcile(db, cloud, { only: [id], now: later });
  assert.equal(state.creates.length, 1);
  assert.equal((await look(id)).s.status, "active");
});

test("three failures, or no capacity, fail the order and leave nothing running", async () => {
  const { cloud, state } = pretend();
  const id = await order();
  state.fail = new Error("boom");
  for (let n = 0; n < 3; n++) await provisionReal(db, cloud, id, { now: () => Date.now() + n * 5 * 60_000 });
  let now = await look(id);
  assert.deepEqual([state.creates.length, now.i.status, now.j.status], [3, "failed", "failed"]);
  await reconcile(db, cloud, { only: [id] });
  assert.equal((await look(id)).s.status, "deleted");

  const full = await order();
  state.fail = new NoCapacity("none there");
  await provisionReal(db, cloud, full);
  now = await look(full);
  assert.deepEqual([state.creates.length, now.i.status, now.s.error], [4, "failed", "none there"]);
});

test("paused or at the limit, orders wait and go on by themselves", async () => {
  const { cloud, state } = pretend();
  const id = await order();
  await limit({ paused: 1 });
  assert.deepEqual(await provisionReal(db, cloud, id), { waiting: true });
  await limit({ paused: 0, limit: 0 });
  await reconcile(db, cloud, { only: [id] });
  assert.equal(state.creates.length, 0);
  assert.match((await look(id)).j.note ?? "", /longer than usual/);
  await limit({ paused: 0 });
  await reconcile(db, cloud, { only: [id] });
  const now = await look(id);
  assert.deepEqual([state.creates.length, now.s.status, now.j.note], [1, "active", null]);
});

test("a server whose agent never checks in fails the order and is removed", async () => {
  const { cloud, state } = pretend();
  const quiet = await order();
  const heard = await order();
  await provisionReal(db, cloud, quiet);
  await provisionReal(db, cloud, heard);
  await db.update(servers).set({ lastSeenAt: new Date() }).where(eq(servers.instanceId, heard));
  await reconcile(db, cloud, { only: [quiet, heard], now: () => Date.now() + 10 * 60_000 });
  assert.equal(state.destroyed.length, 0, "still within the time allowed");
  await reconcile(db, cloud, { only: [quiet, heard], now: () => Date.now() + 20 * 60_000 });
  const a = await look(quiet);
  assert.deepEqual([a.i.status, a.j.status, a.j.steps[2].state, a.s.status, a.s.error], ["failed", "failed", "failed", "deleted", "The agent never checked in."]);
  assert.deepEqual([(await look(heard)).s.status, state.destroyed.length], ["active", 1]);
});

test("the starting limit is set once, and never over what staff chose later", async () => {
  await db.delete(settings).where(eq(settings.key, "servers.starting-limit"));
  await limit({ paused: 1 });
  const read = async () => (await db.select().from(settings).where(eq(settings.key, "servers")))[0].value;
  await startingLimit(db, 3);
  assert.deepEqual(await read(), { paused: 1, limit: 3 });
  await limit({ paused: 0, limit: 10 });
  await startingLimit(db, 3);
  assert.deepEqual(await read(), { paused: 0, limit: 10 });
  await db.delete(settings).where(eq(settings.key, "servers.starting-limit"));
  await limit({ paused: 0 });
});

test("the size bought is the cheapest that keeps the plan's promise", () => {
  const size = (slug: string, gb: number, vcpus: number, disk: number, price: number, regions: string[]) => ({ slug, memory: gb * 1024, vcpus, disk, price_monthly: price, available: true, regions });
  const list = [size("s-1vcpu-512mb", 0.5, 1, 10, 4, ["nyc3"]), size("s-1vcpu-1gb", 1, 1, 25, 6, ["sfo3"]), size("s-1vcpu-1gb-amd", 1, 1, 25, 7, ["nyc3"]), size("c-2", 4, 2, 25, 1, ["nyc3"])];
  assert.deepEqual(pickSize(list, { region: "us", cpu: 1, memoryGb: 1, diskGb: 25 }), { size: "s-1vcpu-1gb-amd", region: "nyc3" });
  assert.equal(pickSize(list, { region: "eu", cpu: 1, memoryGb: 1, diskGb: 25 }), null);
});
