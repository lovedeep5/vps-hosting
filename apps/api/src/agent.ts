// What the agent on each customer server talks to. It only calls us: once to swap its one-time registration token for
// its own, then every few seconds to say how it is doing and to hear what should be running. It also downloads itself
// from here on first boot.
import { createHash, randomBytes } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, eq, instanceJobs, instances, isNull, ne, servers, unseal, type Db } from "@vps/db";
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
  return Object.fromEntries(STATS.map((k) => [k, Math.round(s[k] as number)])) as Row["stats"];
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

  app.post<{ Body: { version?: string; stats?: unknown; appliedRevision?: string; applyError?: string } }>("/agent/heartbeat", async (req, reply) => {
    const server = await caller(req);
    if (!server) return reply.code(401).send({ error: "That token is not valid." });
    const body = req.body ?? {};
    await db
      .update(servers)
      .set({
        lastSeenAt: new Date(),
        registrationToken: null,
        agentVersion: short(body.version, 40),
        stats: readStats(body.stats),
        appliedRevision: short(body.appliedRevision, 200),
        agentError: short(body.applyError, 600),
      })
      .where(eq(servers.id, server.id));
    await moveOn(db, server.instanceId);
    // stored sealed: it holds the app's passwords
    const desired = server.desired ? { revision: server.desired.revision, compose: unseal(server.desired.compose, secretsKey) } : null;
    return { intervalSeconds: INTERVAL_SECONDS, desired };
  });
}
