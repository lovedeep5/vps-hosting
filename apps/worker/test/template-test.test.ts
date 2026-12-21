// The automatic template test, against pretend providers. Needs Postgres.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { catalogApps, connect, plans, eq, inArray, auditLog, runMigrations, servers, settings, templateTests, templateVersions } from "@vps/db";
import { UPTIME_KUMA } from "@vps/templates";
import type { Dns } from "../src/cloudflare.ts";
import { reconcile, type Cloud } from "../src/servers.ts";
import { runTemplateTests } from "../src/template-test.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://vps:vps@localhost:55432/vps";
const { sql, db } = connect(DATABASE_URL, 3);
const run = `${process.pid}${Date.now()}`;
const appId = `app_tt_${run}`;
const KEY = "test-secrets-key-of-at-least-32-characters";
process.env.SECRETS_KEY = KEY;
const ids: string[] = [];
let n = 0;
let addedPlan = false;

function pretend() {
  const created: string[] = [];
  const gone: string[] = [];
  const records = new Map<string, string>();
  const cloud: Cloud = { find: async () => null, create: async (s) => (created.push(s.name), `d-${s.name}`), ip: async () => "203.0.113.7", destroy: async (id) => void gone.push(id) };
  const dns: Dns = { base: "apps.example.com", upsert: async (name) => (records.set(`r-${name}`, name), `r-${name}`), remove: async (id) => void records.delete(id) };
  return { cloud, dns, created, gone, records };
}

/** A queued test on a new draft version. */
async function queue() {
  const number = ++n;
  const versionId = `tpl_tt_${run}_${number}`;
  const id = `tt_${run}_${number}`;
  ids.push(id);
  await db.insert(templateVersions).values({ id: versionId, appId, number, text: UPTIME_KUMA, by: "system" });
  const steps = ["a", "b", "c", "d", "e", "f"].map((label) => ({ label, state: "pending" as const }));
  await db.insert(templateTests).values({ id, versionId, appId, steps, createdBy: "test" });
  return { id, versionId };
}
const look = async (id: string, versionId: string) => ({
  t: (await db.select().from(templateTests).where(eq(templateTests.id, id)))[0],
  v: (await db.select().from(templateVersions).where(eq(templateVersions.id, versionId)))[0],
  s: (await db.select().from(servers).where(eq(servers.instanceId, `test_${id}`)))[0],
});

before(async () => {
  await runMigrations(DATABASE_URL);
  addedPlan = (await db.insert(plans).values({ size: "1gb", name: "1 GB", cpu: 1, memoryGb: 1, diskGb: 25 }).onConflictDoNothing().returning()).length > 0;
  await db.insert(catalogApps).values({ id: appId, name: "Test", version: "1", minSize: "1gb", enabled: false });
  await db.delete(settings).where(eq(settings.key, "servers"));
});
after(async () => {
  await db.delete(servers).where(inArray(servers.instanceId, ids.map((i) => `test_${i}`)));
  await db.delete(templateTests).where(eq(templateTests.appId, appId));
  await db.delete(templateVersions).where(eq(templateVersions.appId, appId));
  await db.delete(auditLog).where(eq(auditLog.targetId, appId));
  await db.delete(catalogApps).where(eq(catalogApps.id, appId));
  if (addedPlan) await db.delete(plans).where(eq(plans.size, "1gb"));
  await sql.end();
});

/** Plays the agent: checks in, applies what it was told, reports memory. */
function agent(id: string, memoryAvailableMb: number) {
  const timer = setInterval(async () => {
    const [s] = await db.select().from(servers).where(eq(servers.instanceId, `test_${id}`));
    if (!s?.desired) return;
    await db.update(servers).set({ lastSeenAt: new Date(Date.now() + 1000), appliedRevision: s.desired.revision, stats: { memoryTotalMb: 962, memoryAvailableMb, swapUsedMb: 0, diskTotalGb: 25, diskFreeGb: 20 } }).where(eq(servers.id, s.id));
  }, 20);
  return () => clearInterval(timer);
}
const fast = { pollMs: 5, settleMs: 30, waitScale: 0.002 };

test("a passing test measures the app, removes the server and its name, and marks a draft tested", async () => {
  const { id, versionId } = await queue();
  const p = pretend();
  const stop = agent(id, 300);
  await runTemplateTests(db, p.cloud, { ...fast, dns: p.dns, reach: async () => 200, agentUrl: "https://api.example.com" });
  stop();
  const { t, v, s } = await look(id, versionId);
  assert.deepEqual([t.status, v.status, t.simulated], ["passed", "tested", false]);
  assert.equal(t.result?.memoryAvailableMb, 300);
  assert.ok(t.steps.every((x) => x.state === "done"));
  assert.deepEqual([p.gone.length, p.records.size, s.status], [1, 0, "deleted"]);
});

test("an app that never answers fails the test, with the server still removed", async () => {
  const { id, versionId } = await queue();
  const p = pretend();
  const stop = agent(id, 300);
  const t0 = Date.now();
  // the real wait is minutes: a clock that jumps keeps the test fast
  await runTemplateTests(db, p.cloud, { ...fast, dns: p.dns, reach: async () => 502, agentUrl: "https://api.example.com", now: () => t0 + 1 });
  stop();
  const { t, v } = await look(id, versionId);
  assert.deepEqual([t.status, v.status], ["failed", "draft"]);
  assert.match(t.error ?? "", /never answered/);
  assert.deepEqual([p.gone.length, p.records.size], [1, 0]);
});

test("too little memory left fails the test", async () => {
  const { id, versionId } = await queue();
  const p = pretend();
  const stop = agent(id, 40);
  await runTemplateTests(db, p.cloud, { ...fast, dns: p.dns, reach: async () => 200, agentUrl: "https://api.example.com" });
  stop();
  const { t, v } = await look(id, versionId);
  assert.deepEqual([t.status, v.status], ["failed", "draft"]);
  assert.match(t.error ?? "", /Only 40 MB/);
  assert.equal(p.gone.length, 1);
});

test("at the server limit the test waits, and a server in flight is not reaped but an orphan is", async () => {
  const { id, versionId } = await queue();
  const p = pretend();
  await db.insert(settings).values({ key: "servers", value: { paused: 0, limit: 0 } }).onConflictDoUpdate({ target: settings.key, set: { value: { paused: 0, limit: 0 } } });
  await runTemplateTests(db, p.cloud, { ...fast, dns: p.dns });
  let l = await look(id, versionId);
  assert.deepEqual([l.t.status, p.created.length], ["queued", 0]);
  assert.match(l.t.note ?? "", /Waiting/);
  await db.delete(settings).where(eq(settings.key, "servers"));

  // a server that belongs to a running test is left alone; once the test is over it is an orphan
  await db.update(templateTests).set({ status: "running" }).where(eq(templateTests.id, id));
  await db.insert(servers).values({ id: `srv_${id}`, instanceId: `test_${id}`, provider: "digitalocean", name: `vt-${id}`, providerId: "d-orphan", ip: "203.0.113.7", status: "active" });
  await reconcile(db, p.cloud, { dns: p.dns, only: [`test_${id}`] });
  assert.equal(p.gone.length, 0);
  await db.update(templateTests).set({ status: "failed" }).where(eq(templateTests.id, id));
  await reconcile(db, p.cloud, { dns: p.dns, only: [`test_${id}`] });
  assert.deepEqual([p.gone, (await look(id, versionId)).s.status], [["d-orphan"], "deleted"]);
});

test("without a provider the test is simulated, and says so", async () => {
  process.env.FAKE_STEP_SCALE = "0.01";
  const { id, versionId } = await queue();
  await runTemplateTests(db, null);
  const { t, v } = await look(id, versionId);
  assert.deepEqual([t.status, t.simulated, v.status], ["passed", true, "tested"]);
});
