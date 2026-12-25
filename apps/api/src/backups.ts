// Backups: the customer's list, schedule and Back up now; staff set where backups are stored (docs/specs/phase-5-2-backups.md).
// The agent does the work: see agent.ts (the request goes out with the heartbeat reply) and packages/db/src/backups.ts.
import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { AwsClient } from "aws4fetch";
import { and, auditLog, backups, backupStorage, desc, eq, instanceJobs, instances, isNull, requestBackup, requestRestore, seal, templateVersions, unseal, type Db } from "@vps/db";
import { checkTemplate } from "@vps/templates";
import type { AdminBackups, Backup, BackupSchedule, BackupStorage, BackupStorageInput, BackupStorageTest, Job } from "@vps/types";
import { requireStaff, requireTeamAdmin } from "./auth.ts";

const err = (message: string) => ({ error: message });
const MB = 1024 * 1024;

type Row = typeof backupStorage.$inferSelect;
const FOLDER = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,100}$/;

/** What staff typed, checked; or a sentence saying what is wrong. */
export function cleanStorage(input: Partial<BackupStorageInput>): { value: Omit<BackupStorageInput, "secretKey"> & { secretKey?: string } } | { error: string } {
  const endpoint = String(input.endpoint ?? "").trim().replace(/\/+$/, "");
  if (endpoint && !/^https?:\/\/[^\s/]+(\/[^\s]*)?$/.test(endpoint)) return { error: "The endpoint must be a web address starting with https:// (or empty for AWS)." };
  const bucket = String(input.bucket ?? "").trim();
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) return { error: "The bucket name is not valid (3 to 63 lowercase letters, digits, dots or dashes)." };
  const folder = String(input.folder ?? "").trim().replace(/^\/+|\/+$/g, "") || "vps-backups";
  if (!FOLDER.test(folder) || folder.includes("..") || folder.includes("//")) return { error: "The folder can use letters, digits, dots, dashes, underscores and slashes only." };
  const accessKeyId = String(input.accessKeyId ?? "").trim();
  if (!accessKeyId) return { error: "The access key id is needed." };
  const region = String(input.region ?? "").trim() || "auto";
  const secretKey = input.secretKey ? String(input.secretKey).trim() : undefined;
  return { value: { endpoint, region, bucket, accessKeyId, secretKey, folder } };
}

const objectUrl = (s: Pick<Row, "endpoint" | "bucket" | "region">, key: string) =>
  s.endpoint ? `${s.endpoint}/${s.bucket}/${key}` : `https://${s.bucket}.s3.${s.region === "auto" ? "us-east-1" : s.region}.amazonaws.com/${key}`;

/** Writes, reads and deletes a small object, the way a backup will use the bucket. */
export async function testStorage(s: Pick<Row, "endpoint" | "bucket" | "region" | "accessKeyId" | "folder"> & { secret: string }): Promise<BackupStorageTest> {
  const client = new AwsClient({ accessKeyId: s.accessKeyId, secretAccessKey: s.secret, region: s.region === "auto" && !s.endpoint ? "us-east-1" : s.region, service: "s3" });
  const url = objectUrl(s, `${s.folder}/.connection-test-${randomBytes(6).toString("hex")}`);
  const body = `ok ${Date.now()}`;
  const say = (status: number, what: string) =>
    status === 403 || status === 401 ? `The storage refused the keys while ${what} (${status}). Check the keys and that they may write to this bucket.` : status === 404 ? `The bucket was not found while ${what}. Check the bucket name, region and endpoint.` : `The storage answered ${status} while ${what}.`;
  try {
    const put = await client.fetch(url, { method: "PUT", body, signal: AbortSignal.timeout(15_000) });
    if (!put.ok) return { ok: false, message: say(put.status, "writing a test file") };
    const get = await client.fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!get.ok || (await get.text()) !== body) return { ok: false, message: get.ok ? "The test file came back different from what was written." : say(get.status, "reading the test file back") };
    const del = await client.fetch(url, { method: "DELETE", signal: AbortSignal.timeout(15_000) });
    if (!del.ok) return { ok: false, message: say(del.status, "deleting the test file") };
    return { ok: true, message: "Connected. A test file was written, read and deleted." };
  } catch (e) {
    return { ok: false, message: `Could not reach the storage: ${e instanceof Error ? e.message : e}` };
  }
}

/** What the agent needs to reach this instance's backups. Never stored anywhere but here, built when asked. */
export async function backupAccess(db: Db, instanceId: string, secretsKey: string | undefined) {
  const [s] = await db.select().from(backupStorage).where(eq(backupStorage.id, "main"));
  const [i] = await db.select({ pw: instances.repoPassword }).from(instances).where(eq(instances.id, instanceId));
  if (!s || !i?.pw) return null;
  const host = s.endpoint || `https://s3.${s.region === "auto" ? "us-east-1" : s.region}.amazonaws.com`;
  return {
    repo: `s3:${host}/${s.bucket}/${s.folder}/${instanceId}`,
    env: { AWS_ACCESS_KEY_ID: s.accessKeyId, AWS_SECRET_ACCESS_KEY: unseal(s.secretKey, secretsKey), AWS_DEFAULT_REGION: s.region },
    password: unseal(i.pw, secretsKey),
  };
}

const view = (s: Row | undefined): BackupStorage => ({
  configured: !!s,
  endpoint: s?.endpoint ?? "",
  region: s?.region ?? "auto",
  bucket: s?.bucket ?? "",
  accessKeyId: s?.accessKeyId ?? "",
  secretKeySet: !!s,
  folder: s?.folder ?? "vps-backups",
});

/** The customer sees a sentence, staff see what the storage said. */
const plain = (error: string) => (/did not finish|server is gone/i.test(error) ? error : "The backup could not be saved to storage. We will try again tomorrow.");

export function backupRoutes(api: FastifyInstance, db: Db, secretsKey = process.env.SECRETS_KEY) {
  const own = async (orgId: string, id: string) => (await db.select().from(instances).where(and(eq(instances.id, id), eq(instances.orgId, orgId), isNull(instances.deletedAt))))[0];
  const ready = async () => (await db.select({ id: backupStorage.id }).from(backupStorage)).length > 0;

  api.get<{ Params: { id: string } }>("/instances/:id/backups", async (req, reply): Promise<Backup[] | { error: string }> => {
    const i = await own(req.caller.orgId, req.params.id);
    if (!i) return reply.code(404).send(err("That instance does not exist."));
    const rows = await db.select().from(backups).where(eq(backups.instanceId, i.id)).orderBy(desc(backups.startedAt)).limit(60);
    return rows.map((b) => ({ id: b.id, at: (b.finishedAt ?? b.startedAt).toISOString(), sizeMb: Math.round(b.sizeBytes / MB), kind: b.kind, appVersion: b.appVersion, status: b.status, error: b.error ? plain(b.error) : undefined }));
  });

  api.post<{ Params: { id: string } }>("/instances/:id/backups", { preHandler: requireTeamAdmin }, async (req, reply): Promise<Job | { error: string }> => {
    const i = await own(req.caller.orgId, req.params.id);
    if (!i) return reply.code(404).send(err("That instance does not exist."));
    const [v] = i.templateVersionId ? await db.select({ text: templateVersions.text }).from(templateVersions).where(eq(templateVersions.id, i.templateVersionId)) : [];
    const plan = (v && checkTemplate(v.text).info?.backup) || { volumes: [], databases: [] };
    const r = await requestBackup(db, { instanceId: i.id, orgId: req.caller.orgId, kind: "manual", plan: { volumes: plan.volumes, databases: plan.databases }, secretsKey });
    if ("error" in r) return reply.code(r.code).send(err(r.error));
    const [j] = await db.select().from(instanceJobs).where(eq(instanceJobs.id, r.jobId));
    return { id: j.id, kind: "backup", instanceId: j.instanceId, status: j.status, startedAt: j.startedAt.toISOString(), steps: j.steps };
  });

  // Restore: any team admin, from the Backups tab. A safety backup of the current state is taken first.
  api.post<{ Params: { id: string; backupId: string } }>("/instances/:id/backups/:backupId/restore", { preHandler: requireTeamAdmin }, async (req, reply): Promise<Job | { error: string }> => {
    const i = await own(req.caller.orgId, req.params.id);
    if (!i) return reply.code(404).send(err("That instance does not exist."));
    const [v] = i.templateVersionId ? await db.select({ text: templateVersions.text }).from(templateVersions).where(eq(templateVersions.id, i.templateVersionId)) : [];
    const plan = (v && checkTemplate(v.text).info?.backup) || { volumes: [], databases: [] };
    const r = await requestRestore(db, { instanceId: i.id, orgId: req.caller.orgId, backupId: req.params.backupId, plan: { volumes: plan.volumes, databases: plan.databases }, secretsKey });
    if ("error" in r) return reply.code(r.code).send(err(r.error));
    await db.insert(auditLog).values({ by: req.caller.userId, action: "backups.restore", targetType: "instance", targetId: i.id, detail: `restore of ${req.params.backupId}` });
    const [j] = await db.select().from(instanceJobs).where(eq(instanceJobs.id, r.jobId));
    return { id: j.id, kind: "restore", instanceId: j.instanceId, status: j.status, startedAt: j.startedAt.toISOString(), steps: j.steps };
  });

  api.get<{ Params: { id: string } }>("/instances/:id/backups/schedule", async (req, reply): Promise<BackupSchedule | { error: string }> => {
    const i = await own(req.caller.orgId, req.params.id);
    if (!i) return reply.code(404).send(err("That instance does not exist."));
    return { enabled: i.backupEnabled, hour: i.backupHour, keepDays: i.backupKeep, storageReady: await ready() };
  });

  api.put<{ Params: { id: string }; Body: Partial<BackupSchedule> }>("/instances/:id/backups/schedule", { preHandler: requireTeamAdmin }, async (req, reply): Promise<BackupSchedule | { error: string }> => {
    const i = await own(req.caller.orgId, req.params.id);
    if (!i) return reply.code(404).send(err("That instance does not exist."));
    const b = req.body ?? {};
    if (typeof b.enabled !== "boolean") return reply.code(400).send(err("Say whether automatic backups are on."));
    if (!Number.isInteger(b.hour) || b.hour! < 0 || b.hour! > 23) return reply.code(400).send(err("The hour must be from 0 to 23."));
    if (!Number.isInteger(b.keepDays) || b.keepDays! < 1 || b.keepDays! > 30) return reply.code(400).send(err("Keep between 1 and 30 days."));
    await db.update(instances).set({ backupEnabled: b.enabled, backupHour: b.hour!, backupKeep: b.keepDays! }).where(eq(instances.id, i.id));
    return { enabled: b.enabled, hour: b.hour!, keepDays: b.keepDays!, storageReady: await ready() };
  });

  // ---- staff -----------------------------------------------------------------------------------------
  api.get("/admin/backup-storage", { preHandler: requireStaff }, async (): Promise<BackupStorage> => view((await db.select().from(backupStorage).where(eq(backupStorage.id, "main")))[0]));

  api.put<{ Body: Partial<BackupStorageInput> }>("/admin/backup-storage", { preHandler: requireStaff }, async (req, reply): Promise<BackupStorage | { error: string }> => {
    const c = cleanStorage(req.body ?? {});
    if ("error" in c) return reply.code(400).send(err(c.error));
    const [old] = await db.select().from(backupStorage).where(eq(backupStorage.id, "main"));
    if (!c.value.secretKey && !old) return reply.code(400).send(err("The secret key is needed."));
    const { secretKey, ...rest } = c.value;
    const row = { ...rest, secretKey: secretKey ? seal(secretKey, secretsKey) : old!.secretKey, updatedAt: new Date() };
    await db.transaction(async (tx) => {
      await tx.insert(backupStorage).values({ id: "main", ...row }).onConflictDoUpdate({ target: backupStorage.id, set: row });
      // what changed, never the secret
      await tx.insert(auditLog).values({ by: req.caller.userId, action: "backups.storage", targetType: "backups", targetId: "main", detail: `${rest.endpoint || "AWS"} / ${rest.bucket} / ${rest.folder}${secretKey ? ", new secret" : ""}` });
    });
    return view((await db.select().from(backupStorage).where(eq(backupStorage.id, "main")))[0]);
  });

  api.post<{ Body: Partial<BackupStorageInput> }>("/admin/backup-storage/test", { preHandler: requireStaff }, async (req, reply): Promise<BackupStorageTest | { error: string }> => {
    // tests what is in the form; a blank secret means the saved one
    const c = cleanStorage(req.body ?? {});
    if ("error" in c) return reply.code(400).send(err(c.error));
    const [old] = await db.select().from(backupStorage).where(eq(backupStorage.id, "main"));
    const secret = c.value.secretKey ?? (old ? unseal(old.secretKey, secretsKey) : "");
    if (!secret) return reply.code(400).send(err("The secret key is needed."));
    const { secretKey: _ignored, ...rest } = c.value;
    return testStorage({ ...rest, secret });
  });

  api.get("/admin/backups", { preHandler: requireStaff }, async (): Promise<AdminBackups> => {
    const rows = await db.select({ b: backups, name: instances.name }).from(backups).innerJoin(instances, eq(instances.id, backups.instanceId)).orderBy(desc(backups.startedAt)).limit(100);
    const all = await db.select({ size: backups.sizeBytes }).from(backups).where(eq(backups.status, "done"));
    const recent = rows.map(({ b, name }) => ({ id: b.id, instanceId: b.instanceId, instanceName: name, at: (b.finishedAt ?? b.startedAt).toISOString(), status: b.status, kind: b.kind, sizeMb: Math.round(b.sizeBytes / MB), error: b.error ?? undefined }));
    recent.sort((a, b) => Number(b.status === "failed") - Number(a.status === "failed") || b.at.localeCompare(a.at));
    return { storage: view((await db.select().from(backupStorage).where(eq(backupStorage.id, "main")))[0]), recent, totalMb: Math.round(all.reduce((n, r) => n + r.size, 0) / MB) };
  });
}
