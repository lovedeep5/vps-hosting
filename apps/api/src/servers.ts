// What staff see and control about real servers. The worker creates and destroys them; here it is only the limit,
// the pause switch and the list.
import type { FastifyInstance } from "fastify";
import { auditLog, desc, eq, instanceJobs, instances, ne, servers, settings, sqlTag, type Db } from "@vps/db";
import type { ServerOverview, ServerSettings } from "@vps/types";
import { agentView } from "./agent.ts";
import { requireStaff } from "./auth.ts";

export function serverRoutes(api: FastifyInstance, db: Db) {
  async function overview(): Promise<ServerOverview> {
    const [rows, [conf], [{ waiting }]] = await Promise.all([
      db.select({ s: servers, name: instances.name }).from(servers).leftJoin(instances, eq(instances.id, servers.instanceId)).where(ne(servers.status, "deleted")).orderBy(desc(servers.createdAt)),
      db.select().from(settings).where(eq(settings.key, "servers")),
      db.select({ waiting: sqlTag<number>`count(*)::int` }).from(instanceJobs).where(sqlTag`${instanceJobs.status} = 'running' and ${instanceJobs.note} is not null`),
    ]);
    return {
      limit: conf?.value.limit ?? null,
      paused: !!conf?.value.paused,
      waiting,
      servers: rows.map(({ s, name }) => ({
        id: s.id,
        instanceName: name ?? s.instanceId,
        provider: s.provider,
        providerId: s.providerId ?? undefined,
        ip: s.ip,
        hostname: s.hostname ?? undefined,
        status: s.status as "creating" | "active",
        error: s.error ?? s.agentError ?? undefined,
        createdAt: s.createdAt.toISOString(),
        agent: agentView(s),
      })),
    };
  }

  api.get("/admin/servers", { preHandler: requireStaff }, overview);

  api.put<{ Body: Partial<ServerSettings> }>("/admin/servers/settings", { preHandler: requireStaff }, async (req, reply) => {
    const { limit, paused } = req.body ?? {};
    if (typeof paused !== "boolean" || !(limit === null || (Number.isInteger(limit) && (limit as number) >= 0 && (limit as number) <= 10_000))) {
      return reply.code(400).send({ error: "The limit is a whole number from 0, or empty for no limit." });
    }
    const value: Record<string, number> = { paused: paused ? 1 : 0, ...(limit === null ? {} : { limit: limit as number }) };
    await db.transaction(async (tx) => {
      await tx.insert(settings).values({ key: "servers", value }).onConflictDoUpdate({ target: settings.key, set: { value } });
      await tx.insert(auditLog).values({ by: req.caller.userId, action: "servers.settings", targetType: "platform", targetId: "servers", detail: `limit ${limit ?? "none"}, ${paused ? "paused" : "open"}` });
    });
    return overview();
  });
}
