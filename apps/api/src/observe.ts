// What the customer sees of a running app: how the machine is doing (Metrics) and what the containers wrote (Logs).
// Both come from the agent (apps/api/src/agent.ts) and the health check (apps/worker/src/health.ts).
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { and, desc, eq, gt, instanceMetrics, instances, isNull, ne, plans, servers, unseal, type Db } from "@vps/db";
import type { InstanceMetrics, LogLine } from "@vps/types";

const err = (message: string) => ({ error: message });
/** Logs younger than this are served again without asking the server. */
const FRESH_MS = 15_000;
/** How long a request for logs waits for the server (it checks in every 20 seconds). */
const WAIT_MS = 35_000;
/** Samples older than this no longer describe the server. */
const STALE_MS = 3 * 60_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function observeRoutes(api: FastifyInstance, db: Db, secretsKey = process.env.SECRETS_KEY, waitMs = WAIT_MS) {
  const own = async (orgId: string, id: string) => (await db.select().from(instances).where(and(eq(instances.id, id), eq(instances.orgId, orgId), isNull(instances.deletedAt))))[0];
  const liveServer = async (id: string) => (await db.select().from(servers).where(and(eq(servers.instanceId, id), ne(servers.status, "deleted"))))[0];

  api.get<{ Params: { id: string } }>("/instances/:id/metrics", async (req, reply): Promise<InstanceMetrics | ReturnType<typeof err>> => {
    const i = await own(req.caller.orgId, req.params.id);
    if (!i) return reply.code(404).send(err("That instance does not exist."));
    const since = new Date(Date.now() - 24 * 3600_000);
    const rows = await db.select().from(instanceMetrics).where(and(eq(instanceMetrics.instanceId, i.id), gt(instanceMetrics.at, since))).orderBy(desc(instanceMetrics.at));
    const latest = rows.find((r) => r.memoryTotalMb !== null);
    // the server stopped reporting: show nothing running rather than its last numbers
    const machine = latest && Date.now() - latest.at.getTime() < STALE_MS ? latest : undefined;
    const [plan] = await db.select().from(plans).where(eq(plans.size, i.size));
    // per hour, oldest first: the share of health checks that were answered
    const hours = Array.from({ length: 24 }, (_, n) => {
      const from = Date.now() - (24 - n) * 3600_000;
      const checks = rows.filter((r) => r.up !== null && r.at.getTime() > from && r.at.getTime() <= from + 3600_000);
      return checks.length ? Math.round((checks.filter((r) => r.up).length / checks.length) * 100) : 0;
    });
    const times = rows.flatMap((r) => (r.responseMs !== null ? [r.responseMs] : [])).sort((a, b) => a - b);
    return {
      cpuPercent: machine?.cpuPercent ?? 0,
      cpuCores: plan?.cpu ?? 1,
      memoryUsedGb: Math.round(((machine?.memoryUsedMb ?? 0) / 1024) * 10) / 10,
      memoryTotalGb: plan?.memoryGb ?? 0,
      diskUsedGb: latest?.diskUsedGb ?? 0,
      diskTotalGb: latest?.diskTotalGb ?? plan?.diskGb ?? 0,
      answered24h: hours,
      responseMs: times.length ? times[Math.floor(times.length / 2)] : 0,
    };
  });

  api.get<{ Params: { id: string } }>("/instances/:id/logs", async (req, reply): Promise<LogLine[] | ReturnType<typeof err>> => {
    const i = await own(req.caller.orgId, req.params.id);
    if (!i) return reply.code(404).send(err("That instance does not exist."));
    const s = await liveServer(i.id);
    if (!s || !s.lastSeenAt) return [];
    const read = (row: typeof s) => (row.logs ? (JSON.parse(unseal(row.logs, secretsKey)) as LogLine[]) : []);
    if (s.logsAt && Date.now() - s.logsAt.getTime() < FRESH_MS) return read(s);

    // ask, unless someone already has: the answer to that request serves both
    const waiting = s.logsRequestId && s.logsFor !== s.logsRequestId;
    const request = waiting ? s.logsRequestId! : `lr_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
    if (!waiting) await db.update(servers).set({ logsRequestId: request }).where(eq(servers.id, s.id));
    for (const end = Date.now() + waitMs; Date.now() < end; ) {
      await sleep(Math.min(1000, Math.max(5, waitMs / 5)));
      const [now] = await db.select().from(servers).where(eq(servers.id, s.id));
      if (now?.logsFor === request) return read(now);
    }
    // the server did not answer: older lines are better than none
    if (s.logs) return read(s);
    return reply.code(504).send(err("The server did not answer in time. Try again in a moment."));
  });
}
