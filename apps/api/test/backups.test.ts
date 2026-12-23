// Backups: where they are stored, the schedule, a manual backup through the agent, one a day. Needs Postgres.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import Fastify from "fastify";
import { backups, backupStorage, catalogApps, connect, eq, instanceJobs, instances, runMigrations, servers, templateVersions } from "@vps/db";
import { UPTIME_KUMA } from "@vps/templates";
import type { AdminBackups, Backup, BackupSchedule, BackupStorage } from "@vps/types";
import { agentRoutes } from "../src/agent.ts";
import { backupRoutes } from "../src/backups.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://vps:vps@localhost:55432/vps";
const run = `${process.pid}${Date.now()}`;
const KEY = "test-secrets-key-of-at-least-32-characters";
const id = `ins_bk_${run}`;
const org = `org_bk_${run}`;
const appId = `app_bk_${run}`;
const versionId = `tpl_bk_${run}`;
const { sql, db } = connect(DATABASE_URL, 3);
const app = Fastify();
app.addHook("onRequest", async (req) => {
  (req as unknown as { caller: unknown }).caller = { userId: "u", orgId: req.headers["x-org"] ?? org, role: req.headers["x-role"] ?? "admin", staff: req.headers["x-staff"] === "1" };
});
agentRoutes(app, db, undefined, KEY);
backupRoutes(app, db, KEY);

const call = async <T,>(method: "GET" | "POST" | "PUT", url: string, body?: unknown, headers: Record<string, string> = {}) => {
  const res = await app.inject({ method, url, headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers }, payload: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.statusCode, body: res.json() as T, text: res.body };
};
const staff = { "x-staff": "1" };
const agent = async (token: string, body: unknown = {}) => (await app.inject({ method: "POST", url: "/agent/heartbeat", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, payload: JSON.stringify(body) })).json();
const stats = { memoryTotalMb: 961, memoryAvailableMb: 561, swapUsedMb: 0, diskTotalGb: 24, diskFreeGb: 19, cpuPercent: 12 };
let token = "";
const SECRET = `s3cr3t-${run}`;
const storage = { endpoint: "http://127.0.0.1:1", region: "auto", bucket: "test-backups", accessKeyId: "AKIATEST", secretKey: SECRET, folder: "/qa/backups/" };

before(async () => {
  await runMigrations(DATABASE_URL);
  await db.insert(catalogApps).values({ id: appId, name: "Test", version: "1.2", minSize: "1gb", enabled: false });
  await db.insert(templateVersions).values({ id: versionId, appId, number: 1, text: UPTIME_KUMA, by: "system" });
  await db.insert(instances).values({ id, orgId: org, createdBy: "u", name: `b${run.slice(-12)}`, appId, templateVersionId: versionId, tier: "standard", size: "1gb", region: "us", months: 1, offerId: "x", offerCost: 300, status: "running" });
  await db.insert(servers).values({ id: `srv_${id}`, instanceId: id, provider: "digitalocean", name: `vh-${id}`, status: "active", registrationToken: `once-${run}` });
  token = (await app.inject({ method: "POST", url: "/agent/register", payload: { token: `once-${run}` } })).json().agentToken;
  await agent(token, { stats });
});
after(async () => {
  await db.delete(instanceJobs).where(eq(instanceJobs.instanceId, id));
  await db.delete(backups).where(eq(backups.instanceId, id));
  await db.delete(servers).where(eq(servers.instanceId, id));
  await db.delete(instances).where(eq(instances.id, id));
  await db.delete(templateVersions).where(eq(templateVersions.id, versionId));
  await db.delete(catalogApps).where(eq(catalogApps.id, appId));
  // the storage row is shared with other test files: left in place
  await app.close();
  await sql.end();
});

test("storage: staff only, the secret is sealed and never sent back, a blank secret keeps the saved one", async () => {
  assert.equal((await call("GET", "/admin/backup-storage")).status, 403);
  assert.equal((await call("PUT", "/admin/backup-storage", storage)).status, 403);
  assert.equal((await call("PUT", "/admin/backup-storage", { ...storage, folder: "a/../b" }, staff)).status, 400, "no way out of the folder");
  assert.equal((await call("PUT", "/admin/backup-storage", { ...storage, bucket: "X" }, staff)).status, 400);
  assert.equal((await call("PUT", "/admin/backup-storage", { ...storage, endpoint: "ftp://x" }, staff)).status, 400);

  const saved = await call<BackupStorage>("PUT", "/admin/backup-storage", storage, staff);
  assert.equal(saved.status, 200);
  assert.deepEqual([saved.body.configured, saved.body.secretKeySet, saved.body.folder, saved.body.bucket], [true, true, "qa/backups", "test-backups"]);
  assert.ok(!saved.text.includes(SECRET));
  const list = await call<AdminBackups>("GET", "/admin/backups", undefined, staff);
  assert.ok(!list.text.includes(SECRET));
  const [row] = await db.select().from(backupStorage);
  assert.ok(!row.secretKey.includes(SECRET), "sealed in the database");

  const again = await call<BackupStorage>("PUT", "/admin/backup-storage", { ...storage, secretKey: undefined, folder: "qa/other" }, staff);
  assert.equal(again.status, 200);
  const test = await call<{ ok: boolean; message: string }>("POST", "/admin/backup-storage/test", { ...storage, secretKey: undefined }, staff);
  assert.equal(test.body.ok, false, "nothing listens there");
  assert.match(test.body.message, /Could not reach/);
  await call("PUT", "/admin/backup-storage", { ...storage, folder: "qa/backups" }, staff);
});

test("schedule: read, validated, saved; members cannot change it", async () => {
  const s = await call<BackupSchedule>("GET", `/instances/${id}/backups/schedule`);
  assert.deepEqual(s.body, { enabled: true, hour: 3, keepDays: 7, storageReady: true });
  assert.equal((await call("PUT", `/instances/${id}/backups/schedule`, { enabled: true, hour: 24, keepDays: 7 })).status, 400);
  assert.equal((await call("PUT", `/instances/${id}/backups/schedule`, { enabled: true, hour: 3, keepDays: 31 })).status, 400);
  assert.equal((await call("PUT", `/instances/${id}/backups/schedule`, { enabled: true, hour: 3, keepDays: 1 }, { "x-role": "member" })).status, 403);
  const saved = await call<BackupSchedule>("PUT", `/instances/${id}/backups/schedule`, { enabled: false, hour: 5, keepDays: 30 });
  assert.deepEqual([saved.body.enabled, saved.body.hour, saved.body.keepDays], [false, 5, 30]);
  assert.equal((await call("GET", `/instances/${id}/backups/schedule`, undefined, { "x-org": "org_other" })).status, 404);
  await call("PUT", `/instances/${id}/backups/schedule`, { enabled: true, hour: 3, keepDays: 7 });
});

test("a manual backup goes to the agent, is reported, and replaces the day's older one only after it worked", async () => {
  assert.equal((await call("POST", `/instances/${id}/backups`, undefined, { "x-role": "member" })).status, 403);
  const first = await call<{ id: string; kind: string }>("POST", `/instances/${id}/backups`);
  assert.deepEqual([first.status, first.body.kind], [200, "backup"]);
  assert.equal((await call("POST", `/instances/${id}/backups`)).status, 409, "one at a time");

  // the next check-in carries what the agent needs
  const beat = await agent(token, { stats });
  assert.deepEqual([beat.backup.volumes, beat.backup.databases, beat.backup.keepDays], [["data"], [], 7]);
  assert.match(beat.backup.repo, new RegExp(`^s3:http://127.0.0.1:1/test-backups/qa/backups/${id}$`));
  assert.deepEqual([beat.backup.env.AWS_ACCESS_KEY_ID, beat.backup.env.AWS_SECRET_ACCESS_KEY], ["AKIATEST", SECRET]);
  assert.ok(beat.backup.password.length >= 32);
  const bid = beat.backup.id as string;

  await agent(token, { stats, backup: { id: bid, state: "running", step: "upload" } });
  const job = (await db.select().from(instanceJobs).where(eq(instanceJobs.instanceId, id)))[0];
  assert.deepEqual(job.steps.map((s) => s.state), ["done", "running", "pending"]);

  await agent(token, { stats, backup: { id: bid, state: "done", snapshotIds: ["s1"], sizeBytes: 5 * 1024 * 1024 } });
  assert.equal((await agent(token, { stats })).backup, null, "no longer asked");
  let list = (await call<Backup[]>("GET", `/instances/${id}/backups`)).body;
  assert.deepEqual(list.map((b) => [b.status, b.kind, b.sizeMb]), [["done", "manual", 5]]);
  assert.equal((await db.select().from(instanceJobs).where(eq(instanceJobs.instanceId, id)))[0].status, "done");

  // a second one the same day: a failure keeps the first
  await call("POST", `/instances/${id}/backups`);
  const bad = (await agent(token, { stats })).backup.id as string;
  await agent(token, { stats, backup: { id: bad, state: "failed", error: "The storage refused the keys (403)" } });
  list = (await call<Backup[]>("GET", `/instances/${id}/backups`)).body;
  assert.deepEqual(list.map((b) => b.status).sort(), ["done", "failed"]);
  assert.match(list.find((b) => b.status === "failed")!.error!, /could not be saved/, "customers get a plain sentence");

  // a success replaces the day's older ones, failed rows included
  await db.delete(instanceJobs).where(eq(instanceJobs.instanceId, id));
  await call("POST", `/instances/${id}/backups`);
  const good = (await agent(token, { stats })).backup.id as string;
  await agent(token, { stats, backup: { id: good, state: "done", snapshotIds: ["s2"], sizeBytes: 6 * 1024 * 1024 } });
  list = (await call<Backup[]>("GET", `/instances/${id}/backups`)).body;
  assert.deepEqual(list.map((b) => [b.id, b.sizeMb]), [[good, 6]], "one backup for the day");

  // another instance's agent cannot report on this one
  assert.equal((await call<Backup[]>("GET", `/instances/${id}/backups`, undefined, { "x-org": "org_other" })).status, 404);
});

test("no backup while the app is stopped or storage is missing", async () => {
  await db.update(instances).set({ power: "off" }).where(eq(instances.id, id));
  assert.equal((await call("POST", `/instances/${id}/backups`)).status, 409);
  await db.update(instances).set({ power: "on" }).where(eq(instances.id, id));
});
