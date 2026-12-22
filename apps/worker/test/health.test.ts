// Watching running apps: three misses make an app down, one answer brings it back. Needs Postgres.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { catalogApps, connect, eq, instanceJobs, instanceMetrics, instances, runMigrations, servers, templateVersions } from "@vps/db";
import { UPTIME_KUMA } from "@vps/templates";
import { watchHealth } from "../src/health.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://vps:vps@localhost:55432/vps";
const { sql, db } = connect(DATABASE_URL, 3);
const run = `${process.pid}${Date.now()}`;
const appId = `app_hl_${run}`;
const versionId = `tpl_hl_${run}`;
const id = `ins_hl_${run}`;

before(async () => {
  await runMigrations(DATABASE_URL);
  await db.insert(catalogApps).values({ id: appId, name: "Test", version: "1", minSize: "1gb", enabled: false });
  await db.insert(templateVersions).values({ id: versionId, appId, number: 1, text: UPTIME_KUMA, by: "system" });
  await db.insert(instances).values({ id, orgId: `org_hl_${run}`, createdBy: "u", name: "hl", appId, templateVersionId: versionId, tier: "standard", size: "1gb", region: "us", months: 1, offerId: "x", offerCost: 300, status: "running", health: "healthy" });
  await db.insert(servers).values({ id: `srv_${id}`, instanceId: id, provider: "digitalocean", name: `vh-${id}`, status: "active", hostname: `hl.apps.example.com`, desired: { revision: "r1", compose: "x" }, appliedRevision: "r1" });
});
after(async () => {
  await db.delete(instanceMetrics).where(eq(instanceMetrics.instanceId, id));
  await db.delete(instanceJobs).where(eq(instanceJobs.instanceId, id));
  await db.delete(servers).where(eq(servers.instanceId, id));
  await db.delete(instances).where(eq(instances.id, id));
  await db.delete(templateVersions).where(eq(templateVersions.id, versionId));
  await db.delete(catalogApps).where(eq(catalogApps.id, appId));
  await sql.end();
});
const look = async () => (await db.select().from(instances).where(eq(instances.id, id)))[0];

test("three misses in a row make it down, one answer makes it healthy, a restart in progress is left alone", async () => {
  let status: number | null = null;
  let clock = Date.now();
  const opts = { only: [id], reach: async () => status, now: () => clock };
  const check = async () => {
    clock += 60_000;
    await watchHealth(db, opts);
    return look();
  };
  assert.deepEqual((await check()).health, "healthy");
  assert.deepEqual([(await check()).healthFailures, (await look()).health], [2, "healthy"]);
  const down = await check();
  assert.deepEqual([down.health, down.healthFailures, !!down.downSince], ["down", 3, true]);
  const first = down.downSince!.getTime();
  assert.equal((await check()).downSince!.getTime(), first, "down since the first time");

  status = 200;
  const back = await check();
  assert.deepEqual([back.health, back.healthFailures, back.downSince], ["healthy", 0, null]);
  const samples = await db.select().from(instanceMetrics).where(eq(instanceMetrics.instanceId, id));
  assert.equal(samples.length, 5);
  assert.deepEqual([samples.filter((s) => s.up).length, samples.filter((s) => s.responseMs !== null).length], [1, 1]);

  status = null;
  await db.insert(instanceJobs).values({ id: `job_${id}`, instanceId: id, kind: "restart", steps: [{ label: "Restarting the app", state: "running" }] });
  await check();
  await check();
  assert.deepEqual([(await check()).health, (await look()).healthFailures], ["healthy", 0], "a restart is not an outage");
});

test("old samples go", async () => {
  await db.insert(instanceMetrics).values({ instanceId: id, at: new Date(Date.now() - 25 * 3600_000), up: true });
  await watchHealth(db, { only: [id], now: () => Date.now() });
  assert.equal((await db.select().from(instanceMetrics).where(eq(instanceMetrics.instanceId, id))).filter((s) => s.at.getTime() < Date.now() - 24 * 3600_000).length, 0);
});
