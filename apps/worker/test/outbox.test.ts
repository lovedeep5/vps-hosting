// Integration test: needs Postgres and Redis (docker compose up -d, or CI services).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { connect, enqueue, eq, jobRuns, runMigrations } from "@vps/db";
import { startWorker } from "../src/worker.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://vps:vps@localhost:55432/vps";
const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:56379";

const { sql, db } = connect(DATABASE_URL, 2);
let worker: Awaited<ReturnType<typeof startWorker>>;

async function waitFor<T>(fn: () => Promise<T | undefined>, ms = 15_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v !== undefined) return v;
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 100));
  }
}
const run = (outboxId: number, status?: string) =>
  waitFor(async () => {
    const [r] = await db.select().from(jobRuns).where(eq(jobRuns.jobId, `outbox-${outboxId}`));
    return r && (!status || r.status === status) ? r : undefined;
  });

before(async () => {
  await runMigrations(DATABASE_URL);
  worker = await startWorker({ databaseUrl: DATABASE_URL, redisUrl: REDIS_URL, prefix: `test-${process.pid}-${Date.now()}`, relayEveryMs: 100, billingEveryMs: 0, log: () => {} });
});
after(async () => {
  await worker.stop();
  await sql.end();
});

test("a committed outbox row runs once and is recorded", async () => {
  const id = await db.transaction((tx) => enqueue(tx, "system.ping", { hello: "world" }));
  const r = await run(id, "completed");
  assert.equal(r.attempts, 1);
  assert.deepEqual((r.result as { echo: unknown }).echo, { hello: "world" });
  const [o] = await sql`select published_at from outbox where id = ${id}`;
  assert.ok(o.published_at, "outbox row marked published");
});

test("a rolled-back transaction never queues its job", async () => {
  let id = 0;
  await assert.rejects(
    db.transaction(async (tx) => {
      id = await enqueue(tx, "system.ping");
      throw new Error("rollback");
    }),
  );
  const ping = await db.transaction((tx) => enqueue(tx, "system.ping")); // later row proves the relay moved past it
  await run(ping, "completed");
  const rows = await sql`select 1 from outbox where id = ${id}`;
  assert.equal(rows.length, 0);
  assert.equal((await db.select().from(jobRuns).where(eq(jobRuns.jobId, `outbox-${id}`))).length, 0);
});

test("a job that keeps failing is retried 3 times, then dead-lettered", async () => {
  const id = await db.transaction((tx) => enqueue(tx, "system.fail"));
  const r = await run(id, "dead");
  assert.equal(r.attempts, 3);
  assert.match(r.error ?? "", /always fails/);
  const dead = await worker.dead.getJob(`dead-outbox-${id}`);
  assert.ok(dead, "copied to the dead-letter queue");
});
