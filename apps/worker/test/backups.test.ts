// The daily backup scheduler: who is asked, when, and who is skipped. Needs Postgres.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { backups, backupStorage, catalogApps, connect, eq, instanceJobs, instances, runMigrations, seal, servers, templateVersions } from "@vps/db";
import { UPTIME_KUMA } from "@vps/templates";
import { scheduleBackups } from "../src/backups.ts";
import { lifecycle } from "../src/lifecycle.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://vps:vps@localhost:55432/vps";
const KEY = "test-secrets-key-of-at-least-32-characters";
const { sql, db } = connect(DATABASE_URL, 3);
const run = `${process.pid}${Date.now()}`;
const appId = `app_bs_${run}`;
const versionId = `tpl_bs_${run}`;
const ids = { ny: `ins_bs_ny_${run}`, tokyo: `ins_bs_tk_${run}`, off: `ins_bs_off_${run}`, stopped: `ins_bs_st_${run}` };
const all = Object.values(ids);

before(async () => {
  await runMigrations(DATABASE_URL);
  await db.insert(backupStorage).values({ id: "main", endpoint: "http://127.0.0.1:1", region: "auto", bucket: "b", accessKeyId: "k", secretKey: seal("s", KEY), folder: "vps-backups" }).onConflictDoNothing();
  await db.insert(catalogApps).values({ id: appId, name: "Test", version: "1", minSize: "1gb", enabled: false });
  await db.insert(templateVersions).values({ id: versionId, appId, number: 1, text: UPTIME_KUMA, by: "system" });
  const base = { orgId: `org_bs_${run}`, createdBy: "u", appId, templateVersionId: versionId, tier: "standard" as const, size: "1gb", region: "us", months: 1, offerId: "x", offerCost: 300, status: "running" as const };
  await db.insert(instances).values([
    { ...base, id: ids.ny, name: "ny", timeZone: "America/New_York", backupHour: 3 },
    { ...base, id: ids.tokyo, name: "tk", timeZone: "Asia/Tokyo", backupHour: 3 },
    { ...base, id: ids.off, name: "off", backupEnabled: false },
    { ...base, id: ids.stopped, name: "st", power: "off" },
  ]);
  for (const id of all) await db.insert(servers).values({ id: `srv_${id}`, instanceId: id, provider: "digitalocean", name: `vh-${id}`, status: "active", lastSeenAt: new Date() });
});
after(async () => {
  for (const id of all) {
    await db.delete(instanceJobs).where(eq(instanceJobs.instanceId, id));
    await db.delete(backups).where(eq(backups.instanceId, id));
    await db.delete(servers).where(eq(servers.instanceId, id));
    await db.delete(instances).where(eq(instances.id, id));
  }
  await db.delete(templateVersions).where(eq(templateVersions.id, versionId));
  await db.delete(catalogApps).where(eq(catalogApps.id, appId));
  await sql.end();
});
const seen = async (at: number) => {
  for (const id of all) await db.update(servers).set({ lastSeenAt: new Date(at) }).where(eq(servers.instanceId, id));
};
const taken = async () => (await db.select({ id: backups.instanceId, kind: backups.kind }).from(backups)).filter((b) => all.includes(b.id));

test("each app is asked once its own local hour has come, once a day, and only if it is running with backups on", async () => {
  // 18:30 UTC: 13:30 in New York and 03:30 the next day in Tokyo; both are past 03:00
  const evening = Date.parse("2026-12-24T18:30:00Z");
  await seen(evening);
  assert.equal(await scheduleBackups(db, { now: evening, secretsKey: KEY }), 2);
  assert.deepEqual((await taken()).map((b) => b.kind), ["automatic", "automatic"]);
  assert.equal(await scheduleBackups(db, { now: evening + 60_000, secretsKey: KEY }), 0, "not again today (a job is running; and a row exists)");

  // New York at 02:00 the next morning has not reached 03:00 for the new day; a new day for Tokyo has
  await db.delete(instanceJobs).where(eq(instanceJobs.instanceId, ids.ny));
  await db.delete(instanceJobs).where(eq(instanceJobs.instanceId, ids.tokyo));
  await db.delete(backups).where(eq(backups.instanceId, ids.ny));
  await db.delete(backups).where(eq(backups.instanceId, ids.tokyo));
  const early = Date.parse("2026-12-24T07:00:00Z"); // 02:00 New York, 16:00 Tokyo
  await seen(early);
  assert.equal(await scheduleBackups(db, { now: early, secretsKey: KEY }), 1);
  assert.deepEqual((await taken()).map((b) => b.id), [ids.tokyo]);
});

test("a failed day is not retried until tomorrow, and a backup that never finished is failed after a day", async () => {
  await db.update(backups).set({ status: "failed", error: "x" }).where(eq(backups.instanceId, ids.tokyo));
  await db.delete(instanceJobs).where(eq(instanceJobs.instanceId, ids.tokyo));
  await seen(Date.parse("2026-12-24T08:00:00Z"));
  // 03:00 has come in New York (asked), but Tokyo already has a row for its day
  assert.equal(await scheduleBackups(db, { now: Date.parse("2026-12-24T08:00:00Z"), secretsKey: KEY }), 1);
  assert.deepEqual((await db.select().from(backups).where(eq(backups.instanceId, ids.tokyo))).map((b) => b.status), ["failed"]);
  await db.delete(instanceJobs).where(eq(instanceJobs.instanceId, ids.tokyo));
  await db.update(backups).set({ status: "running", error: null }).where(eq(backups.instanceId, ids.tokyo));
  await scheduleBackups(db, { now: Date.parse("2026-12-26T00:00:00Z"), secretsKey: KEY });
  const [t] = await db.select().from(backups).where(eq(backups.instanceId, ids.tokyo));
  assert.equal(t.status, "failed");
});

test("a restore is closed when the app answers again, and failed when it does not", async () => {
  const id = ids.ny;
  await db.delete(instanceJobs).where(eq(instanceJobs.instanceId, id));
  await db.update(servers).set({ hostname: "ny.apps.example.com" }).where(eq(servers.instanceId, id));
  const steps = ["Safety backup", "Stopping the app", "Restoring files", "Restoring the database", "Starting the app", "Health check"].map((label, n) => ({ label, state: n < 5 ? ("done" as const) : ("running" as const) }));
  const job = async () => (await db.select().from(instanceJobs).where(eq(instanceJobs.instanceId, id)))[0];
  const start = Date.parse("2026-12-26T10:00:00Z");
  await db.insert(instanceJobs).values({ id: `job_rs_${run}`, instanceId: id, kind: "restore", steps, startedAt: new Date(start) });

  await lifecycle(db, { only: [id], reach: async () => null, now: () => start + 60_000 });
  assert.equal((await job()).status, "running", "still waiting for the app");
  await lifecycle(db, { only: [id], reach: async () => 200, now: () => start + 120_000 });
  const done = await job();
  assert.deepEqual([done.status, done.steps.every((x) => x.state === "done")], ["done", true]);

  // started three hours ago, the agent said it was done 11 minutes ago, and the app still does not answer
  await db.insert(instanceJobs).values({ id: `job_rs2_${run}`, instanceId: id, kind: "restore", steps, startedAt: new Date(start - 3 * 3600_000), waitingSince: new Date(start) });
  await lifecycle(db, { only: [id], reach: async () => null, now: () => start + 11 * 60_000 });
  const failed = (await db.select().from(instanceJobs).where(eq(instanceJobs.id, `job_rs2_${run}`)))[0];
  assert.deepEqual([failed.status, /did not answer/.test(failed.note ?? "")], ["failed", true]);

  // a restore the agent has not finished yet is left alone
  // (even after hours: a big restore is still copying data)
  await db.insert(instanceJobs).values({ id: `job_rs3_${run}`, instanceId: id, kind: "restore", steps: steps.map((x, n) => ({ ...x, state: n === 2 ? ("running" as const) : n < 2 ? ("done" as const) : ("pending" as const) })), startedAt: new Date(start) });
  await lifecycle(db, { only: [id], reach: async () => 200, now: () => start + 5 * 3600_000 });
  assert.equal((await db.select().from(instanceJobs).where(eq(instanceJobs.id, `job_rs3_${run}`)))[0].status, "running");
});
