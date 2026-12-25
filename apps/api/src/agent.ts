// What the agent on each customer server talks to. It only calls us: once to swap its one-time registration token for
// its own, then every few seconds to say how it is doing and to hear what should be running. It also downloads itself
// from here on first boot.
import { createHash, randomBytes } from "node:crypto";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, eq, instanceJobs, instanceMetrics, instances, isNull, ne, reportBackup, reportRestore, seal, servers, unseal, type BackupReport, type RestoreReport, type Db } from "@vps/db";
import type { LogLine } from "@vps/types";
import { backupAccess } from "./backups.ts";
import type { ServerOverview } from "@vps/types";

const INTERVAL_SECONDS = 20;
/** Missing a few check-ins in a row means offline. */
const ONLINE_MS = 90_000;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
type Row = typeof servers.$inferSelect;

export function agentView(s: Row, now = Date.now()): ServerOverview["servers"][number]["agent"] {
  if (!s.lastSeenAt) return { state: "waiting" };
  const { memoryTotalMb, memoryAvailableMb, diskTotalGb, diskFreeGb } = s.stats ?? {};
  return { state: now - s.lastSeenAt.getTime() < ONLINE_MS ? "online" : "offline", lastSeenAt: s.lastSeenAt.toISOString(), memoryTotalMb, memoryAvailableMb, diskTotalGb, diskFreeGb };
}

const STATS = ["memoryTotalMb", "memoryAvailableMb", "swapUsedMb", "diskTotalGb", "diskFreeGb"] as const;
function readStats(value: unknown): Row["stats"] {
  const s = value as Record<string, unknown> | null | undefined;
  if (!s || !STATS.every((k) => Number.isFinite(s[k]))) return null;
  const read = Object.fromEntries(STATS.map((k) => [k, Math.round(s[k] as number)])) as NonNullable<Row["stats"]>;
  if (Number.isFinite(s.cpuPercent)) read.cpuPercent = Math.min(100, Math.max(0, Math.round(s.cpuPercent as number)));
  return read;
}
function readContainers(value: unknown): Row["containers"] {
  if (!Array.isArray(value)) return null;
  return value.slice(0, 30).flatMap((c) => (typeof c?.name === "string" && typeof c?.state === "string" ? [{ name: c.name.slice(0, 80), state: c.state.slice(0, 20), ...(Number.isFinite(c.memoryMb) ? { memoryMb: Math.round(c.memoryMb) } : {}) }] : []));
}

/** Docker's `--timestamps` lines as log lines: "2026-12-23T10:00:00.123Z message". */
export function parseLogs(containers: { name: string; text: string }[]): LogLine[] {
  const out: LogLine[] = [];
  for (const { name, text } of containers) {
    for (const raw of text.split("\n")) {
      const m = raw.match(/^(\d{4}-\d\d-\d\dT[\d:.]+Z)\s?(.*)$/);
      if (!m) continue;
      // the container is named once a line: "app" and the like are what customers recognise
      const message = `[${name.replace(/^app-|-1$/g, "")}] ${m[2].replace(/\u001b\[[0-9;]*m/g, "")}`;
      const level: LogLine["level"] = /\b(error|fatal|panic|exception|failed)\b/i.test(m[2]) ? "error" : /\b(warn|warning|timeout|deprecated)\b/i.test(m[2]) ? "warn" : "info";
      out.push({ at: new Date(m[1]).toISOString(), level, message: message.slice(0, 2000) });
    }
  }
  return out.filter((l) => !Number.isNaN(Date.parse(l.at))).sort((a, b) => a.at.localeCompare(b.at)).slice(-600);
}
const short = (v: unknown, max: number) => (typeof v === "string" && v ? v.slice(0, max) : null);

/** The server's first check-in finishes "Installing Docker and the agent". Does nothing on later ones. */
async function moveOn(db: Db, instanceId: string) {
  const [job] = await db.select().from(instanceJobs).where(and(eq(instanceJobs.instanceId, instanceId), eq(instanceJobs.kind, "provision"), eq(instanceJobs.status, "running")));
  // step 1 (creating the server) may still be finishing: the next check-in catches it
  if (!job || job.steps[1]?.state !== "done" || job.steps[2]?.state === "done") return;
  const steps: typeof job.steps = job.steps.map((s, n) => (n === 2 ? { ...s, state: "done" } : n === 3 ? { ...s, state: "running" } : s));
  await db.update(instanceJobs).set({ steps, note: null }).where(eq(instanceJobs.id, job.id));
  await db.update(instances).set({ status: "deploying" }).where(and(eq(instances.id, instanceId), isNull(instances.deletedAt)));
}

/** The hash of the agent binary we serve, so running agents can tell whether they are current. Read again when the file changes. */
let served: { path: string; mtime: number; sha: string } | null = null;
function binaryHash(path?: string) {
  if (!path || !existsSync(path)) return null;
  const mtime = statSync(path).mtimeMs;
  if (!served || served.path !== path || served.mtime !== mtime) served = { path, mtime, sha: createHash("sha256").update(readFileSync(path)).digest("hex") };
  return served.sha;
}

export function agentRoutes(app: FastifyInstance, db: Db, binary?: string, secretsKey = process.env.SECRETS_KEY) {
  app.get("/agent/binary", (_req, reply) => {
    if (!binary || !existsSync(binary)) return reply.code(404).send({ error: "This API was built without the agent." });
    return reply.type("application/octet-stream").send(createReadStream(binary));
  });

  app.post<{ Body: { token?: string } }>("/agent/register", async (req, reply) => {
    const token = req.body?.token;
    const agentToken = randomBytes(32).toString("base64url");
    // may be repeated until the first check-in, in case the answer was lost
    const [row] =
      typeof token === "string" && token
        ? await db
            .update(servers)
            .set({ agentTokenHash: hash(agentToken) })
            .where(and(eq(servers.registrationToken, token), ne(servers.status, "deleted")))
            .returning({ id: servers.id })
        : [];
    if (!row) return reply.code(401).send({ error: "That token is not valid." });
    return { agentToken };
  });

  async function caller(req: FastifyRequest) {
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) return null;
    const [row] = await db.select().from(servers).where(and(eq(servers.agentTokenHash, hash(token)), ne(servers.status, "deleted")));
    return row ?? null;
  }

  app.post<{ Body: { version?: string; stats?: unknown; containers?: unknown; backup?: BackupReport; restore?: RestoreReport; appliedRevision?: string; applyError?: string } }>("/agent/heartbeat", async (req, reply) => {
    const server = await caller(req);
    if (!server) return reply.code(401).send({ error: "That token is not valid." });
    const body = req.body ?? {};
    const stats = readStats(body.stats);
    await db
      .update(servers)
      .set({
        lastSeenAt: new Date(),
        registrationToken: null,
        agentVersion: short(body.version, 40),
        stats,
        containers: readContainers(body.containers),
        appliedRevision: short(body.appliedRevision, 200),
        agentError: short(body.applyError, 600),
      })
      .where(eq(servers.id, server.id));
    await moveOn(db, server.instanceId);
    const report = body.backup;
    if (report && typeof report.id === "string" && ["running", "done", "failed"].includes(report.state)) {
      await reportBackup(db, server.id, { id: report.id, state: report.state, step: short(report.step, 20) ?? undefined, snapshotIds: Array.isArray(report.snapshotIds) ? report.snapshotIds.slice(0, 20).map((x) => String(x).slice(0, 80)) : undefined, sizeBytes: Number.isFinite(report.sizeBytes) ? report.sizeBytes : undefined, error: short(report.error, 600) ?? undefined });
    }
    // one sample a minute for the Metrics tab (test servers have no instance)
    if (stats && !server.instanceId.startsWith("test_")) {
      const at = new Date(Math.floor(Date.now() / 60_000) * 60_000);
      const machine = { cpuPercent: stats.cpuPercent ?? null, memoryUsedMb: stats.memoryTotalMb - stats.memoryAvailableMb, memoryTotalMb: stats.memoryTotalMb, diskUsedGb: stats.diskTotalGb - stats.diskFreeGb, diskTotalGb: stats.diskTotalGb };
      await db.insert(instanceMetrics).values({ instanceId: server.instanceId, at, ...machine }).onConflictDoUpdate({ target: [instanceMetrics.instanceId, instanceMetrics.at], set: machine });
    }
    // stored sealed: it holds the app's passwords
    const desired = server.desired ? { ...server.desired, compose: unseal(server.desired.compose, secretsKey) } : null;
    const logsRequest = server.logsRequestId && server.logsFor !== server.logsRequestId ? server.logsRequestId : null;
    const rr = body.restore;
    if (rr && typeof rr.id === "string" && ["running", "done", "failed"].includes(rr.state)) {
      await reportRestore(db, server.id, { id: rr.id, state: rr.state, step: short(rr.step, 20) ?? undefined, safetySnapshotIds: Array.isArray(rr.safetySnapshotIds) ? rr.safetySnapshotIds.slice(0, 20).map((x) => String(x).slice(0, 80)) : undefined, safetyBytes: Number.isFinite(rr.safetyBytes) ? rr.safetyBytes : undefined, error: short(rr.error, 600) ?? undefined });
    }
    // a backup the agent has been asked for, with what it needs to reach the bucket (built now, never stored)
    const [fresh] = await db.select({ request: servers.backupRequest }).from(servers).where(eq(servers.id, server.id));
    const access = fresh?.request ? await backupAccess(db, server.instanceId, secretsKey) : null;
    const backup = fresh?.request && access ? { ...fresh.request, ...access } : null;
    const [again] = await db.select({ request: servers.restoreRequest }).from(servers).where(eq(servers.id, server.id));
    const restoreAccess = again?.request ? await backupAccess(db, server.instanceId, secretsKey) : null;
    const restore = again?.request && restoreAccess ? { ...again.request, ...restoreAccess } : null;
    return { intervalSeconds: INTERVAL_SECONDS, desired, logsRequest, agentSha256: binaryHash(binary), backup, restore };
  });

  app.post<{ Body: { requestId?: string; containers?: { name?: string; text?: string }[] } }>("/agent/logs", async (req, reply) => {
    const server = await caller(req);
    if (!server) return reply.code(401).send({ error: "That token is not valid." });
    const { requestId, containers } = req.body ?? {};
    if (!requestId || requestId !== server.logsRequestId || !Array.isArray(containers)) return reply.code(400).send({ error: "That is not the logs we asked for." });
    const lines = parseLogs(containers.map((c) => ({ name: String(c?.name ?? "").slice(0, 80), text: String(c?.text ?? "") })));
    // sealed: logs can hold passwords; deleted by the worker after a few minutes
    await db.update(servers).set({ logs: seal(JSON.stringify(lines), secretsKey), logsFor: requestId, logsAt: new Date() }).where(eq(servers.id, server.id));
    return { ok: true };
  });
}
