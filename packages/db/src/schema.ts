import { sql } from "drizzle-orm";
import { bigint, bigserial, boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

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

// ---- people and teams, mirrored from Clerk by the webhook (apps/api/src/clerk-webhook.ts) ----------
// Ids are Clerk's. `clerkUpdatedAt` (ms) drops out-of-order events; deletes are soft so history stays.
// No foreign keys between them: Clerk does not promise event order, so a membership may arrive first.

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email"),
  name: text("name"),
  /** platform staff: may open /admin (Clerk public_metadata.staff) */
  staff: boolean("staff").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  clerkUpdatedAt: bigint("clerk_updated_at", { mode: "number" }).notNull().default(0),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

/** A team (Clerk Organization): owns instances and billing. */
export const organizations = pgTable("organizations", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  clerkUpdatedAt: bigint("clerk_updated_at", { mode: "number" }).notNull().default(0),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

export const memberships = pgTable(
  "memberships",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull(),
    userId: text("user_id").notNull(),
    role: text("role", { enum: ["admin", "member"] }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    clerkUpdatedAt: bigint("clerk_updated_at", { mode: "number" }).notNull().default(0),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [index("memberships_org_idx").on(t.orgId), index("memberships_user_idx").on(t.userId)],
);

/** Every webhook delivery we processed (svix-id), so retries and duplicates are ignored. */
export const webhookEvents = pgTable("webhook_events", {
  id: text("id").primaryKey(),
  source: text("source").notNull(),
  type: text("type").notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Email preferences per user (Settings, Notifications). Missing row = defaults. */
export const notificationPrefs = pgTable("notification_prefs", {
  userId: text("user_id").primaryKey(),
  prefs: jsonb("prefs").$type<Record<string, boolean>>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
