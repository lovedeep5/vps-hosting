// The agent's side of the API: register, check in, hear what to run. Needs Postgres and Redis.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { connect, eq, instanceJobs, instances, runMigrations, seal, servers } from "@vps/db";
import { agentView } from "../src/agent.ts";
import { buildServer } from "../src/server.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://vps:vps@localhost:55432/vps";
const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:56379";
const run = `${process.pid}${Date.now()}`;
process.env.SECRETS_KEY = "test-secrets-key-of-at-least-32-characters";
const id = `ins_agent_${run}`;
const dir = mkdtempSync(join(tmpdir(), "agent-"));
const binary = join(dir, "vps-agent");
writeFileSync(binary, "binary");
const { sql, db } = connect(DATABASE_URL, 2);
const app = buildServer({ databaseUrl: DATABASE_URL, redisUrl: REDIS_URL, logger: false, agentBinary: binary });

const post = async (url: string, body: unknown, token?: string) => {
  const res = await app.inject({ method: "POST", url, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, payload: JSON.stringify(body) });
  return { status: res.statusCode, body: res.json() };
};
const look = async () => ({
  i: (await db.select().from(instances).where(eq(instances.id, id)))[0],
  j: (await db.select().from(instanceJobs).where(eq(instanceJobs.instanceId, id)))[0],
  s: (await db.select().from(servers).where(eq(servers.instanceId, id)))[0],
});
const stats = { memoryTotalMb: 961, memoryAvailableMb: 570, swapUsedMb: 0, diskTotalGb: 24, diskFreeGb: 19 };

before(async () => {
  await runMigrations(DATABASE_URL);
  await db.insert(instances).values({ id, orgId: `org_agent_${run}`, createdBy: "u", name: `a${run.slice(-12)}`, appId: "uptime-kuma", tier: "standard", size: "1gb", region: "us", months: 1, offerId: "x", offerCost: 300, status: "provisioning" });
  const steps = ["Payment confirmed", "Creating your server", "Installing Docker and the agent", "Installing the app"].map((label, n) => ({ label, state: n < 2 ? ("done" as const) : n === 2 ? ("running" as const) : ("pending" as const) }));
  await db.insert(instanceJobs).values({ id: `job_${id}`, instanceId: id, kind: "provision", steps });
  await db.insert(servers).values({ id: `srv_${run}`, instanceId: id, provider: "digitalocean", name: `vh-${run}`, status: "active", registrationToken: `once-${run}` });
});
after(async () => {
  await db.delete(servers).where(eq(servers.instanceId, id));
  await db.delete(instanceJobs).where(eq(instanceJobs.instanceId, id));
  await db.delete(instances).where(eq(instances.id, id));
  await app.close();
  await sql.end();
  rmSync(dir, { recursive: true, force: true });
});

test("the agent downloads itself", async () => {
  const res = await app.inject({ method: "GET", url: "/agent/binary" });
  assert.deepEqual([res.statusCode, res.body], [200, "binary"]);
});

test("a one-time token becomes the agent's own; the first check-in moves the order on", async () => {
  assert.equal((await post("/agent/register", { token: "wrong" })).status, 401);
  assert.equal((await post("/agent/register", {})).status, 401);
  const lost = await post("/agent/register", { token: `once-${run}` });
  const got = await post("/agent/register", { token: `once-${run}` });
  assert.equal(got.status, 200);
  const token = got.body.agentToken as string;
  assert.equal((await post("/agent/heartbeat", {}, lost.body.agentToken)).status, 401, "an earlier answer no longer works");
  assert.notEqual((await look()).s.agentTokenHash, token, "only a hash is stored");
  assert.equal(agentView((await look()).s).state, "waiting");

  const first = await post("/agent/heartbeat", { version: "0.1.0", stats }, token);
  assert.deepEqual(first.body, { intervalSeconds: 20, desired: null, logsRequest: null, agentSha256: createHash("sha256").update("binary").digest("hex"), backup: null, restore: null });
  const a = await look();
  assert.deepEqual(a.j.steps.map((s) => s.state), ["done", "done", "done", "running"]);
  assert.deepEqual([a.i.status, a.s.registrationToken, a.s.stats], ["deploying", null, stats]);
  assert.equal(agentView(a.s).state, "online");
  assert.equal(agentView(a.s, Date.now() + 5 * 60_000).state, "offline");
  assert.equal((await post("/agent/register", { token: `once-${run}` })).status, 401, "used up");

  const desired = { revision: "r1", compose: "services: {}\n" };
  await db.update(servers).set({ desired: { revision: "r1", compose: seal(desired.compose, process.env.SECRETS_KEY) } }).where(eq(servers.instanceId, id));
  assert.deepEqual((await post("/agent/heartbeat", { stats, appliedRevision: "r0", applyError: "boom" }, token)).body.desired, desired);
  assert.equal((await look()).s.agentError, "boom");

  await db.update(servers).set({ status: "deleted" }).where(eq(servers.instanceId, id));
  assert.equal((await post("/agent/heartbeat", {}, token)).status, 401, "a removed server is not listened to");
});
