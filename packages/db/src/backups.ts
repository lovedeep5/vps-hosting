// Daily backups of an instance (docs/specs/phase-5-2-backups.md). The API asks for one (Back up now) and the worker asks
// once a day; both go through requestBackup. The agent does the work (restic straight to the bucket) and reports back
// through reportBackup. One backup a day at most: a new one replaces the day's older ones when it is done.
import { randomBytes, randomUUID } from "node:crypto";
import { and, desc, eq, inArray, isNull, lt, ne } from "drizzle-orm";
import type { Db } from "./index.ts";
import { backups, backupStorage, catalogApps, instanceJobs, instances, servers } from "./schema.ts";
import { seal } from "./secrets.ts";

export const BACKUP_STEPS = ["Preparing", "Copying your data", "Removing old backups"];
/** A backup not finished after this long failed. */
export const BACKUP_GIVE_UP_MS = 24 * 3600_000;
/** The agent must have checked in this recently for a backup to be asked of it. */
const AGENT_FRESH_MS = 2 * 60_000;

export interface BackupPlan {
  /** the template's named volumes */
  volumes: string[];
  /** databases the platform dumps ("postgres") */
  databases: string[];
}

/** The customer's calendar day and hour. */
export function localDay(timeZone: string, ms: number) {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(ms);
  } catch {
    parts = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(ms);
  }
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return { day: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
}

type Refusal = { error: string; code: number };

/** Starts a backup of one instance: the row, the job and the request the agent will hear at its next check-in. */
export async function requestBackup(db: Db, input: { instanceId: string; orgId?: string; kind: "automatic" | "manual"; plan: BackupPlan; secretsKey: string | undefined; now?: number }): Promise<{ backupId: string; jobId: string } | Refusal> {
  const now = input.now ?? Date.now();
  return db.transaction(async (tx): Promise<{ backupId: string; jobId: string } | Refusal> => {
    const [i] = await tx
      .select()
      .from(instances)
      .where(and(eq(instances.id, input.instanceId), isNull(instances.deletedAt), input.orgId ? eq(instances.orgId, input.orgId) : undefined))
      .for("update");
    if (!i) return { error: "That instance does not exist.", code: 404 };
    if (i.status !== "running" || i.power !== "on") return { error: "A backup needs the app to be running.", code: 409 };
    const [busy] = await tx.select({ id: instanceJobs.id }).from(instanceJobs).where(and(eq(instanceJobs.instanceId, i.id), eq(instanceJobs.status, "running")));
    if (busy) return { error: "Something is already running on this instance. Try again when it finishes.", code: 409 };
    const [storage] = await tx.select({ id: backupStorage.id }).from(backupStorage);
    if (!storage) return { error: "Backups are not set up yet.", code: 409 };
    const [server] = await tx.select().from(servers).where(and(eq(servers.instanceId, i.id), eq(servers.status, "active")));
    if (!server || !server.lastSeenAt || now - server.lastSeenAt.getTime() > AGENT_FRESH_MS) return { error: "The server is not answering right now. Try again in a minute.", code: 409 };

    const [app] = await tx.select({ version: catalogApps.version }).from(catalogApps).where(eq(catalogApps.id, i.appId));
    const { day } = localDay(i.timeZone, now);
    const id = `bk_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const jobId = `job_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
    if (!i.repoPassword) await tx.update(instances).set({ repoPassword: seal(randomBytes(32).toString("base64url"), input.secretsKey) }).where(eq(instances.id, i.id));
    await tx.insert(backups).values({ id, instanceId: i.id, kind: input.kind, day, appVersion: app?.version ?? "", startedAt: new Date(now) });
    await tx.insert(instanceJobs).values({ id: jobId, instanceId: i.id, kind: "backup", steps: BACKUP_STEPS.map((label, n) => ({ label, state: n === 0 ? ("running" as const) : ("pending" as const) })) });
    await tx.update(servers).set({ backupRequest: { id, day, keepDays: i.backupKeep, volumes: input.plan.volumes, databases: input.plan.databases } }).where(eq(servers.id, server.id));
    return { backupId: id, jobId };
  });
}

export interface BackupReport {
  id: string;
  state: "running" | "done" | "failed";
  /** "prepare", "upload" or "tidy" */
  step?: string;
  snapshotIds?: string[];
  sizeBytes?: number;
  error?: string;
}

const STEP_AT: Record<string, number> = { prepare: 0, upload: 1, tidy: 2 };

/** What the agent says about the backup it was asked for. Safe to repeat. */
export async function reportBackup(db: Db, serverId: string, r: BackupReport, now = Date.now()) {
  await db.transaction(async (tx) => {
    const [b] = await tx.select().from(backups).where(eq(backups.id, r.id)).for("update");
    const [srv] = await tx.select({ instanceId: servers.instanceId }).from(servers).where(eq(servers.id, serverId));
    if (!b || !srv || b.instanceId !== srv.instanceId || b.status !== "running") return;
    const [job] = await tx.select().from(instanceJobs).where(and(eq(instanceJobs.instanceId, b.instanceId), eq(instanceJobs.kind, "backup"), eq(instanceJobs.status, "running")));
    const at = STEP_AT[r.step ?? ""] ?? 0;
    const steps = (job?.steps ?? []).map((s, n) => ({ ...s, state: r.state === "done" ? ("done" as const) : r.state === "failed" ? (n === at ? ("failed" as const) : n < at ? ("done" as const) : s.state) : n < at ? ("done" as const) : n === at ? ("running" as const) : ("pending" as const) }));
    if (r.state === "running") {
      await tx.update(backups).set({ step: r.step ?? null }).where(eq(backups.id, b.id));
      if (job) await tx.update(instanceJobs).set({ steps }).where(eq(instanceJobs.id, job.id));
      return;
    }
    const finishedAt = new Date(now);
    if (r.state === "failed") {
      await tx.update(backups).set({ status: "failed", error: (r.error ?? "The backup failed.").slice(0, 600), finishedAt }).where(eq(backups.id, b.id));
      if (job) await tx.update(instanceJobs).set({ steps, status: "failed", note: "The backup failed. The previous one is kept.", finishedAt }).where(eq(instanceJobs.id, job.id));
    } else {
      await tx.update(backups).set({ status: "done", snapshotIds: r.snapshotIds ?? [], sizeBytes: Math.round(r.sizeBytes ?? 0), finishedAt }).where(eq(backups.id, b.id));
      if (job) await tx.update(instanceJobs).set({ steps, status: "done", note: null, finishedAt }).where(eq(instanceJobs.id, job.id));
      // the new one replaces the day's older ones; the agent has already removed their data
      const [inst] = await tx.select({ keep: instances.backupKeep }).from(instances).where(eq(instances.id, b.instanceId));
      await tx.delete(backups).where(and(eq(backups.instanceId, b.instanceId), eq(backups.day, b.day), ne(backups.id, b.id)));
      const done = await tx.select({ id: backups.id, day: backups.day }).from(backups).where(and(eq(backups.instanceId, b.instanceId), eq(backups.status, "done"))).orderBy(desc(backups.day));
      const keep = new Set(done.map((x) => x.day).slice(0, inst?.keep ?? 7));
      const old = done.filter((x) => !keep.has(x.day)).map((x) => x.id);
      if (old.length) await tx.delete(backups).where(inArray(backups.id, old));
    }
    await tx.update(servers).set({ backupRequest: null }).where(eq(servers.id, serverId));
  });
}

/** Backups that never finished (the server went away, the agent died) fail after a day. */
export async function failStaleBackups(db: Db, now = Date.now()) {
  const stale = await db.select({ id: backups.id, instanceId: backups.instanceId }).from(backups).where(and(eq(backups.status, "running"), lt(backups.startedAt, new Date(now - BACKUP_GIVE_UP_MS))));
  for (const b of stale) {
    const [s] = await db.select({ id: servers.id }).from(servers).where(and(eq(servers.instanceId, b.instanceId), ne(servers.status, "deleted")));
    if (s) await reportBackup(db, s.id, { id: b.id, state: "failed", error: "The backup did not finish in a day." }, now);
    else await db.update(backups).set({ status: "failed", error: "The server is gone.", finishedAt: new Date(now) }).where(eq(backups.id, b.id));
  }
}
