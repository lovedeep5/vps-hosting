// Metrics and logs: the agent reports, the customer reads. Needs Postgres.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import Fastify from "fastify";
import { connect, eq, instanceMetrics, instances, runMigrations, servers } from "@vps/db";
import type { InstanceMetrics, LogLine } from "@vps/types";
import { agentRoutes, parseLogs } from "../src/agent.ts";
import { observeRoutes } from "../src/observe.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://vps:vps@localhost:55432/vps";
const run = `${process.pid}${Date.now()}`;
const KEY = "test-secrets-key-of-at-least-32-characters";
const id = `ins_obs_${run}`;
const org = `org_obs_${run}`;
const { sql, db } = connect(DATABASE_URL, 3);
const app = Fastify();
app.addHook("onRequest", async (req) => {
  (req as unknown as { caller: unknown }).caller = { userId: "u", orgId: req.headers["x-org"] ?? org, role: "admin" };
});
agentRoutes(app, db, undefined, KEY);
observeRoutes(app, db, KEY, 3000);

const get = async <T,>(path: string, orgId?: string) => {
  const res = await app.inject({ method: "GET", url: path, headers: orgId ? { "x-org": orgId } : {} });
  return { status: res.statusCode, body: res.json() as T };
};
const post = async (url: string, body: unknown, token: string) => {
  const res = await app.inject({ method: "POST", url, headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, payload: JSON.stringify(body) });
  return { status: res.statusCode, body: res.json() };
};
const stats = { memoryTotalMb: 961, memoryAvailableMb: 561, swapUsedMb: 0, diskTotalGb: 24, diskFreeGb: 19, cpuPercent: 12 };
let token = "";

before(async () => {
  await runMigrations(DATABASE_URL);
  await db.insert(instances).values({ id, orgId: org, createdBy: "u", name: `o${run.slice(-12)}`, appId: "uptime-kuma", tier: "standard", size: "1gb", region: "us", months: 1, offerId: "x", offerCost: 300, status: "running" });
  await db.insert(servers).values({ id: `srv_${id}`, instanceId: id, provider: "digitalocean", name: `vh-${id}`, status: "active", registrationToken: `once-${run}` });
  token = (await app.inject({ method: "POST", url: "/agent/register", payload: { token: `once-${run}` } })).json().agentToken;
});
after(async () => {
  await db.delete(instanceMetrics).where(eq(instanceMetrics.instanceId, id));
  await db.delete(servers).where(eq(servers.instanceId, id));
  await db.delete(instances).where(eq(instances.id, id));
  await app.close();
  await sql.end();
});

test("docker's log lines become log lines with levels", () => {
  const lines = parseLogs([{ name: "app-app-1", text: "2026-12-23T10:00:01.5Z listening on 3001\n2026-12-23T10:00:00Z \u001b[31mERROR\u001b[0m db failed\nnoise without a time\n2026-12-23T10:00:02Z slow, timeout soon" }]);
  assert.deepEqual(lines.map((l) => [l.level, l.message]), [["error", "[app] ERROR db failed"], ["info", "[app] listening on 3001"], ["warn", "[app] slow, timeout soon"]]);
});

test("metrics: the agent's check-in and the health check fill the same minute", async () => {
  assert.equal((await get("/instances/nope/metrics")).status, 404);
  assert.equal((await get(`/instances/${id}/metrics`, "org_other")).status, 404, "someone else's instance");
  const empty = await get<InstanceMetrics>(`/instances/${id}/metrics`);
  assert.deepEqual([empty.body.cpuPercent, empty.body.answered24h.length, empty.body.responseMs], [0, 24, 0]);

  await post("/agent/heartbeat", { stats, containers: [{ name: "app-app-1", state: "running", memoryMb: 80 }] }, token);
  const at = new Date(Math.floor(Date.now() / 60_000) * 60_000);
  await db.update(instanceMetrics).set({ responseMs: 120, up: true }).where(eq(instanceMetrics.instanceId, id));
  const m = (await get<InstanceMetrics>(`/instances/${id}/metrics`)).body;
  assert.deepEqual([m.cpuPercent, m.memoryUsedGb, m.memoryTotalGb, m.diskUsedGb, m.responseMs, m.answered24h[23]], [12, 0.4, 1, 5, 120, 100]);
  assert.equal((await db.select().from(instanceMetrics).where(eq(instanceMetrics.instanceId, id))).length, 1, "one sample a minute");
  assert.equal((await db.select().from(servers).where(eq(servers.instanceId, id)))[0].containers?.[0].memoryMb, 80);
  void at;
});

test("logs: the customer asks, the next check-in tells the agent, which uploads them", async () => {
  const quiet = await get<{ error: string }>(`/instances/${id}/logs`);
  assert.equal(quiet.status, 504, "nobody answered");
  const asked = (await db.select().from(servers).where(eq(servers.instanceId, id)))[0].logsRequestId!;
  assert.ok(asked);

  // the agent's check-in hears the request, once it has answered it stops being sent
  const beat = await post("/agent/heartbeat", { stats }, token);
  assert.equal(beat.body.logsRequest, asked);
  assert.equal((await post("/agent/logs", { requestId: "other", containers: [] }, token)).status, 400);
  const pending = get<LogLine[]>(`/instances/${id}/logs`);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal((await post("/agent/logs", { requestId: asked, containers: [{ name: "app-app-1", text: "2026-12-23T10:00:00Z hello" }] }, token)).status, 200);
  const got = await pending;
  assert.deepEqual([got.status, got.body.map((l) => l.message)], [200, ["[app] hello"]]);
  const row = (await db.select().from(servers).where(eq(servers.instanceId, id)))[0];
  assert.ok(!row.logs!.includes("hello"), "stored sealed");
  assert.equal((await post("/agent/heartbeat", { stats }, token)).body.logsRequest, null);
  assert.equal((await get<LogLine[]>(`/instances/${id}/logs`)).body.length, 1, "fresh logs are served again without asking");
});
