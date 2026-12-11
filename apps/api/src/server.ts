import Fastify from "fastify";
import { Redis } from "ioredis";
import { connect, env, WORKER_HEARTBEAT_KEY } from "@vps/db";

const withTimeout = <T>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);

export function buildServer(opts: { databaseUrl?: string; redisUrl?: string; logger?: boolean } = {}) {
  const { sql } = connect(opts.databaseUrl, 5);
  const redis = new Redis(opts.redisUrl ?? env("REDIS_URL"), { maxRetriesPerRequest: 1, lazyConnect: true });
  redis.on("error", () => {}); // reported through /health instead
  const app = Fastify({ logger: opts.logger ?? true });

  /**
   * 200 when Postgres and Redis answer. The worker is reported but does not fail the check,
   * so a stuck worker never takes the API down with it.
   */
  app.get("/health", async (_req, reply) => {
    const check = async (fn: () => Promise<unknown>) => {
      try {
        await withTimeout(fn(), 2000);
        return "ok" as const;
      } catch {
        return "down" as const;
      }
    };
    const [db, queue] = await Promise.all([check(() => sql`select 1`), check(() => redis.ping())]);
    let worker: "ok" | "stale" | "unknown" = "unknown";
    if (queue === "ok") {
      const seen = await redis.get(WORKER_HEARTBEAT_KEY).catch(() => null);
      worker = seen ? (Date.now() - Date.parse(seen) < 30_000 ? "ok" : "stale") : "stale";
    }
    const ok = db === "ok" && queue === "ok";
    return reply.code(ok ? 200 : 503).send({ status: ok ? "ok" : "down", db, queue, worker });
  });

  app.addHook("onClose", async () => {
    redis.disconnect();
    await sql.end();
  });
  return app;
}
