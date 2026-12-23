import { Queue, Worker, type Job } from "bullmq";
import { Redis } from "ioredis";
import { connect, DEAD_LETTER_QUEUE, JOB_QUEUE, jobRuns, runBilling, WORKER_HEARTBEAT_KEY, env } from "@vps/db";
import { cloudFromEnv, dnsFromEnv, handlers } from "./handlers.ts";
import { relayOnce } from "./relay.ts";
import { scheduleBackups } from "./backups.ts";
import { watchHealth } from "./health.ts";
import { reconcile, startingLimit } from "./servers.ts";
import { runTemplateTests } from "./template-test.ts";

export type WorkerOptions = {
  databaseUrl?: string;
  redisUrl?: string;
  /** BullMQ key prefix; tests use a unique one */
  prefix?: string;
  relayEveryMs?: number;
  /** how often renewals and unpaid bills are looked at; 0 = never (tests) */
  billingEveryMs?: number;
  log?: (msg: string) => void;
};

/** Starts the job worker, the outbox relay and the heartbeat. Returns a stop function. */
export async function startWorker(opts: WorkerOptions = {}) {
  const log = opts.log ?? ((m: string) => console.log(`[worker] ${m}`));
  const redisUrl = opts.redisUrl ?? env("REDIS_URL");
  const prefix = opts.prefix ?? "bull";
  const { sql, db } = connect(opts.databaseUrl, 5);
  const cloud = cloudFromEnv();
  const dns = cloud ? dnsFromEnv() : undefined;
  // before any order is picked up
  const limit = Number(process.env.SERVER_LIMIT ?? "");
  if (cloud && process.env.SERVER_LIMIT && Number.isInteger(limit) && limit >= 0) await startingLimit(db, limit);
  const redis = () => new Redis(redisUrl, { maxRetriesPerRequest: null });
  const conn = redis();
  const workerConn = redis();
  const queue = new Queue(JOB_QUEUE, { connection: conn, prefix });
  const dead = new Queue(DEAD_LETTER_QUEUE, { connection: conn, prefix });

  const record = (job: Job, status: "completed" | "failed" | "dead", extra: { error?: string; result?: unknown }) =>
    db
      .insert(jobRuns)
      .values({ jobId: String(job.id), queue: JOB_QUEUE, name: job.name, status, attempts: job.attemptsMade, payload: job.data, ...extra })
      .onConflictDoUpdate({
        target: jobRuns.jobId,
        set: { status, attempts: job.attemptsMade, error: extra.error ?? null, result: extra.result ?? null, updatedAt: new Date() },
      });

  const worker = new Worker(
    JOB_QUEUE,
    async (job) => {
      const handler = handlers[job.name];
      if (!handler) throw new Error(`No handler for ${job.name}`);
      return handler(job, { db, cloud });
    },
    { connection: workerConn, prefix, concurrency: 5 },
  );

  worker.on("completed", (job, result) => {
    record(job, "completed", { result }).catch((e) => log(`record failed: ${e}`));
  });
  worker.on("failed", async (job, err) => {
    if (!job) return;
    const final = job.attemptsMade >= (job.opts.attempts ?? 1);
    try {
      if (final) await dead.add(job.name, { jobId: job.id, data: job.data, error: err.message }, { jobId: `dead-${job.id}` });
      await record(job, final ? "dead" : "failed", { error: err.message });
    } catch (e) {
      log(`record failed: ${e}`);
    }
    log(`${job.name} ${job.id} ${final ? "dead" : "failed, will retry"}: ${err.message}`);
  });
  worker.on("error", (e) => log(`error: ${e.message}`));

  // relay loop: never overlaps itself
  let stopped = false;
  const relayEvery = opts.relayEveryMs ?? 1000;
  const relayLoop = (async () => {
    while (!stopped) {
      try {
        const n = await relayOnce(sql, queue);
        if (n) log(`relayed ${n}`);
        if (n) continue;
      } catch (e) {
        log(`relay error: ${e instanceof Error ? e.message : e}`);
      }
      await new Promise((r) => setTimeout(r, relayEvery));
    }
  })();

  const beat = () => conn.set(WORKER_HEARTBEAT_KEY, new Date().toISOString(), "EX", 30).catch(() => {});
  await beat();
  const heartbeat = setInterval(beat, 10_000);

  // renewals, retries, pauses and endings: once a minute, never two runs at the same time
  let billing: Promise<void> | null = null;
  const bill = () => {
    billing ??= runBilling(db)
      .catch((e) => log(`billing error: ${e instanceof Error ? e.message : e}`))
      .finally(() => (billing = null));
  };
  const billingEvery = opts.billingEveryMs ?? 60_000;
  const billingTimer = billingEvery ? setInterval(bill, billingEvery) : undefined;
  // real servers: remove the ones no longer needed, and move waiting or interrupted setups on
  let tidying: Promise<void> | null = null;
  const tidy = () => {
    tidying ??= reconcile(db, cloud!, { dns, log })
      .catch((e) => log(`servers error: ${e instanceof Error ? e.message : e}`))
      .finally(() => (tidying = null));
  };
  const tidyTimer = cloud ? setInterval(tidy, 10_000) : undefined;
  // health checks of running apps, once a minute
  let watching: Promise<void> | null = null;
  const watch = () => {
    watching ??= watchHealth(db, { log })
      .catch((e) => log(`health error: ${e instanceof Error ? e.message : e}`))
      .finally(() => (watching = null));
  };
  const watchTimer = cloud ? setInterval(watch, 60_000) : undefined;
  // daily backups: ask the agents of apps whose backup hour has come
  let planning: Promise<unknown> | null = null;
  const plan = () => {
    planning ??= scheduleBackups(db, { log })
      .catch((e) => log(`backups error: ${e instanceof Error ? e.message : e}`))
      .finally(() => (planning = null));
  };
  const planTimer = cloud ? setInterval(plan, 60_000) : undefined;
  // template tests take minutes: their own loop, so they never hold up the one above
  let testing: Promise<void> | null = null;
  const testNext = () => {
    testing ??= runTemplateTests(db, cloud ?? null, { dns, log })
      .catch((e) => log(`template test error: ${e instanceof Error ? e.message : e}`))
      .finally(() => (testing = null));
  };
  const testTimer = setInterval(testNext, 5_000);
  log(cloud ? "started, creating real servers" : "started");

  return {
    queue,
    dead,
    async stop() {
      stopped = true;
      clearInterval(heartbeat);
      clearInterval(billingTimer);
      clearInterval(tidyTimer);
      clearInterval(watchTimer);
      clearInterval(planTimer);
      clearInterval(testTimer);
      await billing;
      await tidying;
      await watching;
      await testing;
      await relayLoop;
      await worker.close();
      await queue.close();
      await dead.close();
      await workerConn.quit();
      await conn.quit();
      await sql.end();
    },
  };
}
