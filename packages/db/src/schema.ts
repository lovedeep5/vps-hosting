import { sql } from "drizzle-orm";
import { bigserial, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

/**
 * Transactional outbox. A state change and the job it triggers are written in the same
 * transaction; the relay in the worker moves unpublished rows onto the BullMQ queue.
 */
export const outbox = pgTable(
  "outbox",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    topic: text("topic").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
  },
  (t) => [index("outbox_unpublished_idx").on(t.id).where(sql`${t.publishedAt} is null`)],
);

/** One row per queued job: its latest outcome (failed while retrying, then completed or dead). */
export const jobRuns = pgTable(
  "job_runs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    jobId: text("job_id").notNull(),
    queue: text("queue").notNull(),
    name: text("name").notNull(),
    status: text("status", { enum: ["completed", "failed", "dead"] }).notNull(),
    attempts: integer("attempts").notNull(),
    error: text("error"),
    payload: jsonb("payload").$type<Record<string, unknown>>(),
    result: jsonb("result"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("job_runs_job_id_idx").on(t.jobId)],
);
