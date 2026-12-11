import type { Queue } from "bullmq";
import { JOB_ATTEMPTS, JOB_BACKOFF_MS, type Sql } from "@vps/db";

/**
 * Moves unpublished outbox rows onto the queue. Rows are locked with SKIP LOCKED so several
 * relays can run at once, and the BullMQ job id is derived from the row id, so a row that is
 * added twice (crash between add and commit) still becomes one job.
 */
export async function relayOnce(sql: Sql, queue: Queue, limit = 100): Promise<number> {
  return sql.begin(async (tx) => {
    const rows = await tx<{ id: string; topic: string; payload: Record<string, unknown> }[]>`
      select id, topic, payload from outbox
      where published_at is null
      order by id
      limit ${limit}
      for update skip locked`;
    for (const r of rows) {
      await queue.add(r.topic, r.payload, {
        jobId: `outbox-${r.id}`,
        attempts: JOB_ATTEMPTS,
        backoff: { type: "exponential", delay: JOB_BACKOFF_MS },
        removeOnComplete: 1000,
        removeOnFail: 5000,
      });
    }
    if (rows.length) await tx`update outbox set published_at = now() where id in ${tx(rows.map((r) => r.id))}`;
    return rows.length;
  });
}
