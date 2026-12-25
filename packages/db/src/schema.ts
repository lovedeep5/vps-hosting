import { sql } from "drizzle-orm";
import { bigint, bigserial, boolean, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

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

// ---- catalog: what we sell and the servers that can fill it (apps/api/src/catalog.ts) ----------------
// Money is in US cents. Seeded once from @vps/types/seed; after that admin edits are the truth.

export const plans = pgTable("plans", {
  size: text("size").primaryKey(), // "4gb"
  name: text("name").notNull(),
  cpu: integer("cpu").notNull(),
  memoryGb: integer("memory_gb").notNull(),
  diskGb: integer("disk_gb").notNull(),
});

export const locations = pgTable("locations", {
  code: text("code").primaryKey(),
  name: text("name").notNull(),
  city: text("city"),
  sort: integer("sort").notNull(),
});

export const tierPlans = pgTable(
  "tier_plans",
  {
    tier: text("tier", { enum: ["standard", "premium"] }).notNull(),
    size: text("size").notNull(),
    onSale: boolean("on_sale").notNull().default(true),
    minProfit: integer("min_profit").notNull(),
    price1: integer("price_1").notNull(),
    price3: integer("price_3").notNull(),
    price6: integer("price_6").notNull(),
    price12: integer("price_12").notNull(),
  },
  (t) => [primaryKey({ columns: [t.tier, t.size] })],
);

export const offers = pgTable("offers", {
  id: text("id").primaryKey(),
  tier: text("tier", { enum: ["standard", "premium"] }).notNull(),
  size: text("size").notNull(),
  region: text("region").notNull(),
  provider: text("provider", { enum: ["digitalocean", "hetzner", "interserver", "lightsail"] }).notNull(),
  sku: text("sku").notNull(),
  cpu: integer("cpu").notNull(),
  memoryGb: integer("memory_gb").notNull(),
  diskGb: integer("disk_gb").notNull(),
  arch: text("arch", { enum: ["x86", "arm"] }).notNull().default("x86"),
  cost: integer("cost").notNull(),
  priority: integer("priority").notNull().default(0),
  enabled: boolean("enabled").notNull().default(true),
  inStock: boolean("in_stock").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const priceHistory = pgTable("price_history", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  byUserId: text("by_user_id").notNull(),
  tier: text("tier", { enum: ["standard", "premium"] }).notNull(),
  size: text("size").notNull(),
  months: integer("months").notNull(),
  from: integer("from_price").notNull(),
  to: integer("to_price").notNull(),
});

/** Single-row platform settings, e.g. key "fees". */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<Record<string, number>>().notNull(),
});

// ---- ordering: apps, instances, subscriptions, invoices, payments, credit and coupons -----------------
// (apps/api/src/orders.ts, payments.ts). Money is in US cents. One team (Clerk org) = one customer.

export const catalogApps = pgTable("apps", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  version: text("version").notNull(),
  minSize: text("min_size").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  category: text("category").notNull().default(""),
  tagline: text("tagline").notNull().default(""),
  description: text("description").notNull().default(""),
  features: jsonb("features").$type<string[]>().notNull().default([]),
  website: text("website").notNull().default(""),
  glyph: text("glyph").notNull().default("box"),
  color: text("color").notNull().default("paper"),
  licenseName: text("license_name").notNull().default(""),
  licenseUrl: text("license_url").notNull().default(""),
  hosting: text("hosting").$type<"yes" | "no" | "pending">().notNull().default("pending"),
});

/** App templates (packages/templates). Only a draft changes; one published version per app. */
export const templateVersions = pgTable(
  "template_versions",
  {
    id: text("id").primaryKey(),
    appId: text("app_id")
      .notNull()
      .references(() => catalogApps.id),
    number: integer("number").notNull(),
    text: text("text").notNull(),
    status: text("status").$type<"draft" | "tested" | "published" | "retired">().notNull().default("draft"),
    by: text("by_user_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("template_versions_number").on(t.appId, t.number), uniqueIndex("template_versions_one_published").on(t.appId).where(sql`${t.status} = 'published'`)],
);

/** What staff changed. */
export const auditLog = pgTable("audit_log", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  by: text("by_user_id").notNull(),
  action: text("action").notNull(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id").notNull(),
  detail: text("detail"),
});

/** Payment details per team. The card is only a brand, last 4 and a fingerprint; the fake driver has no real card. */
export const customers = pgTable("customers", {
  orgId: text("org_id").primaryKey(),
  cardBrand: text("card_brand"),
  cardLast4: text("card_last4"),
  cardFingerprint: text("card_fingerprint"),
  /** test card that works now but is declined at renewal */
  cardFailsAtRenewal: boolean("card_fails_at_renewal").notNull().default(false),
  /** test control: creating the next server fails on the first option tried */
  failNextServer: boolean("fail_next_server").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const instances = pgTable(
  "instances",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull(),
    createdBy: text("created_by").notNull(),
    name: text("name").notNull(),
    appId: text("app_id").notNull(),
    tier: text("tier", { enum: ["standard", "premium"] }).notNull(),
    size: text("size").notNull(),
    region: text("region").notNull(),
    months: integer("months").notNull(),
    status: text("status").notNull().default("ordered"),
    health: text("health").notNull().default("unknown"),
    /** checks in a row that failed; three make the health "down" (apps/worker/src/health.ts) */
    healthFailures: integer("health_failures").notNull().default(0),
    /** daily backup (apps/worker/src/backups.ts): on or off, the hour in the customer's own time zone, days kept */
    backupEnabled: boolean("backup_enabled").notNull().default(true),
    backupHour: integer("backup_hour").notNull().default(3),
    backupKeep: integer("backup_keep").notNull().default(7),
    /** encrypts this instance's backups (restic), sealed with SECRETS_KEY; lost key = lost backups */
    repoPassword: text("repo_password"),
    downSince: timestamp("down_since", { withTimezone: true }),
    /** empty until a server exists */
    ipv4: text("ipv4").notNull().default(""),
    /** the server option we picked and what it costs us per month (never shown to customers) */
    /** the template it was ordered with; kept when a newer one is published */
    templateVersionId: text("template_version_id"),
    /** the customer's own variables; emptied when the instance is deleted */
    env: jsonb("env").$type<{ key: string; value: string; secret: boolean }[]>().notNull().default([]),
    offerId: text("offer_id").notNull(),
    offerCost: integer("offer_cost").notNull(),
    /** where the customer is; the server and app run on this clock */
    timeZone: text("time_zone").notNull().default("UTC"),
    /** passwords and keys generated for this app, sealed with SECRETS_KEY */
    secrets: text("secrets"),
    /** whether the app should be running on its server: off after Stop, an unpaid bill or the end of the period */
    power: text("power", { enum: ["on", "off"] }).notNull().default("on"),
    /** goes up with each Restart; the agent restarts the app when it sees a new number */
    restartCount: integer("restart_count").notNull().default(0),
    cancelAt: timestamp("cancel_at", { withTimezone: true }),
    suspendedReason: text("suspended_reason", { enum: ["payment", "abuse"] }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("instances_org_idx").on(t.orgId),
    // the name becomes name.<our domain>, so it is unique across the platform while the instance exists
    uniqueIndex("instances_name_live_idx").on(t.name).where(sql`${t.deletedAt} is null`),
  ],
);

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: text("id").primaryKey(),
    instanceId: text("instance_id").notNull(),
    orgId: text("org_id").notNull(),
    months: integer("months").notNull(),
    /** what one period costs, fixed at the order; renewals charge this */
    price: integer("price").notNull(),
    periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
    periodEnd: timestamp("period_end", { withTimezone: true }).notNull(),
    status: text("status", { enum: ["active", "past_due", "cancelled", "ended"] }).notNull().default("active"),
    couponId: text("coupon_id"),
    /** payments the coupon still covers; null = every payment */
    couponPaymentsLeft: integer("coupon_payments_left"),
    /** set while a renewal is unpaid */
    pastDueAt: timestamp("past_due_at", { withTimezone: true }),
    retries: integer("retries").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("subscriptions_instance_idx").on(t.instanceId), index("subscriptions_org_idx").on(t.orgId)],
);

export const invoices = pgTable(
  "invoices",
  {
    id: text("id").primaryKey(),
    number: bigserial("number", { mode: "number" }).notNull(),
    orgId: text("org_id").notNull(),
    subscriptionId: text("subscription_id").notNull(),
    description: text("description").notNull(),
    /** what was charged to the card */
    amount: integer("amount").notNull(),
    /** coupon and credit taken off */
    discount: integer("discount").notNull().default(0),
    status: text("status", { enum: ["paid", "open", "failed", "refunded", "void"] }).notNull(),
    /** why the last charge did not go through */
    failureReason: text("failure_reason"),
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("invoices_org_idx").on(t.orgId)],
);

/** Every payment event handled, so the same event arriving twice changes nothing the second time. */
export const paymentEvents = pgTable("payment_events", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  orgId: text("org_id"),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});

export const checkoutSessions = pgTable(
  "checkout_sessions",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull(),
    userId: text("user_id").notNull(),
    /** the order as chosen (CreateInstanceInput, name normalised) and the quote shown for it */
    input: jsonb("input").$type<Record<string, unknown>>().notNull(),
    quote: jsonb("quote").$type<Record<string, unknown>>().notNull(),
    couponId: text("coupon_id"),
    creditId: text("credit_id"),
    status: text("status", { enum: ["open", "paid", "cancelled"] }).notNull().default("open"),
    error: text("error"),
    instanceId: text("instance_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("checkout_sessions_org_idx").on(t.orgId)],
);

export const credits = pgTable(
  "credits",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    kind: text("kind", { enum: ["welcome", "granted"] }).notNull(),
    amount: integer("amount").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    /** the card that paid the order it was used on (welcome credit: once per card) */
    cardFingerprint: text("card_fingerprint"),
    /** the invoice it was spent on, so a refund can give it back */
    usedInvoiceId: text("used_invoice_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("credits_user_idx").on(t.userId),
    uniqueIndex("credits_welcome_user_idx").on(t.userId).where(sql`${t.kind} = 'welcome'`),
    uniqueIndex("credits_welcome_card_idx").on(t.cardFingerprint).where(sql`${t.kind} = 'welcome' and ${t.usedAt} is not null`),
  ],
);

export const coupons = pgTable(
  "coupons",
  {
    id: text("id").primaryKey(),
    code: text("code").notNull(),
    kind: text("kind", { enum: ["percent", "fixed"] }).notNull(),
    value: integer("value").notNull(),
    applies: text("applies", { enum: ["first", "count", "every"] }).notNull(),
    count: integer("count"),
    tiers: jsonb("tiers").$type<string[]>(),
    sizes: jsonb("sizes").$type<string[]>(),
    periods: jsonb("periods").$type<number[]>(),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    maxUses: integer("max_uses"),
    oncePerCustomer: boolean("once_per_customer").notNull().default(false),
    newCustomersOnly: boolean("new_customers_only").notNull().default(false),
    allowStacking: boolean("allow_stacking").notNull().default(false),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("coupons_code_idx").on(t.code)],
);

export const couponRedemptions = pgTable(
  "coupon_redemptions",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    couponId: text("coupon_id").notNull(),
    orgId: text("org_id").notNull(),
    userId: text("user_id").notNull(),
    invoiceId: text("invoice_id").notNull(),
    discount: integer("discount").notNull(),
    /** a later payment of the same subscription: counts towards the money taken off, not towards the uses */
    renewal: boolean("renewal").notNull().default(false),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("coupon_redemptions_coupon_idx").on(t.couponId), uniqueIndex("coupon_redemptions_invoice_idx").on(t.invoiceId)],
);

/** Long-running work on an instance (setup now; update, backup, resize... later), with live steps for the console. */
export const instanceJobs = pgTable(
  "instance_jobs",
  {
    id: text("id").primaryKey(),
    instanceId: text("instance_id").notNull(),
    kind: text("kind").notNull(),
    status: text("status", { enum: ["running", "done", "failed"] }).notNull().default("running"),
    steps: jsonb("steps").$type<{ label: string; state: "pending" | "running" | "done" | "failed" }[]>().notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    /** a restore: when the agent finished its part and the app was asked to start (the wait for the health check begins here) */
    waitingSince: timestamp("waiting_since", { withTimezone: true }),
    /** shown to the customer instead of the usual text, e.g. while setup waits */
    note: text("note"),
  },
  (t) => [index("instance_jobs_instance_idx").on(t.instanceId)],
);

/** Real servers at a provider. A row is written before the server is asked for, so none can go untracked. */
export const servers = pgTable(
  "servers",
  {
    id: text("id").primaryKey(),
    instanceId: text("instance_id").notNull(),
    provider: text("provider").notNull(),
    name: text("name").notNull(),
    providerId: text("provider_id"),
    ip: text("ip").notNull().default(""),
    status: text("status", { enum: ["creating", "active", "deleted"] }).notNull().default("creating"),
    attempts: integer("attempts").notNull().default(0),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    /** its public name, and the DNS record to remove with it */
    hostname: text("hostname"),
    dnsRecordId: text("dns_record_id"),
    // the agent on the server (apps/api/src/agent.ts)
    /** one-time: handed to the server at creation, cleared at its first check-in */
    registrationToken: text("registration_token"),
    /** sha256 of the token the agent signs its calls with */
    agentTokenHash: text("agent_token_hash"),
    agentVersion: text("agent_version"),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    stats: jsonb("stats").$type<{ memoryTotalMb: number; memoryAvailableMb: number; swapUsedMb: number; diskTotalGb: number; diskFreeGb: number; cpuPercent?: number }>(),
    /** the containers on the server as the agent last saw them */
    containers: jsonb("containers").$type<{ name: string; state: string; memoryMb?: number }[]>(),
    /** logs are pulled: the API asks (logsRequestId), the next heartbeat tells the agent, which uploads them (sealed, short-lived) */
    logsRequestId: text("logs_request_id"),
    logsFor: text("logs_for"),
    logs: text("logs"),
    logsAt: timestamp("logs_at", { withTimezone: true }),
    /** the backup the agent has been asked for; stays until the agent reports it done or failed */
    /** a restore the agent is asked to carry out: the job, the backup to restore, and the safety backup taken first */
    restoreRequest: jsonb("restore_request").$type<{ id: string; backupId: string; safetyId: string; day: string; keepDays: number; volumes: string[]; databases: string[] }>(),
    backupRequest: jsonb("backup_request").$type<{ id: string; day: string; keepDays: number; volumes: string[]; databases: string[] }>(),
    /** what the agent should be running; null = nothing yet */
    desired: jsonb("desired").$type<{ revision: string; compose: string; stopped?: boolean; restart?: number }>(),
    appliedRevision: text("applied_revision"),
    agentError: text("agent_error"),
  },
  (t) => [uniqueIndex("servers_instance_live_idx").on(t.instanceId).where(sql`${t.status} <> 'deleted'`)],
);

/** Automatic tests of a template version on a throwaway server (apps/worker/src/template-test.ts). */
export const templateTests = pgTable(
  "template_tests",
  {
    id: text("id").primaryKey(),
    versionId: text("version_id").notNull(),
    appId: text("app_id").notNull(),
    status: text("status", { enum: ["queued", "running", "passed", "failed"] }).notNull().default("queued"),
    steps: jsonb("steps").$type<{ label: string; state: "pending" | "running" | "done" | "failed" }[]>().notNull(),
    /** shown while the test waits, e.g. for a free server */
    note: text("note"),
    error: text("error"),
    /** nothing real was created (the worker has no provider) */
    simulated: boolean("simulated").notNull().default(false),
    result: jsonb("result").$type<{ secondsToHealthy: number; memoryTotalMb: number; memoryAvailableMb: number; swapUsedMb: number; diskFreeGb: number; size: string }>(),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("template_tests_version_idx").on(t.versionId)],
);


/** One sample a minute per instance, kept 24 hours. The agent fills the machine columns, the worker's health check the answer ones. */
export const instanceMetrics = pgTable(
  "instance_metrics",
  {
    instanceId: text("instance_id").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull(),
    cpuPercent: integer("cpu_percent"),
    memoryUsedMb: integer("memory_used_mb"),
    memoryTotalMb: integer("memory_total_mb"),
    diskUsedGb: integer("disk_used_gb"),
    diskTotalGb: integer("disk_total_gb"),
    responseMs: integer("response_ms"),
    /** the health check answered */
    up: boolean("up"),
  },
  (t) => [primaryKey({ columns: [t.instanceId, t.at] })],
);

/** Where backups go: one S3-compatible bucket (R2, AWS, Backblaze, MinIO...). Staff set it in Admin > Backups. */
export const backupStorage = pgTable("backup_storage", {
  id: text("id").primaryKey(), // "main"
  /** empty = AWS */
  endpoint: text("endpoint").notNull().default(""),
  region: text("region").notNull().default("auto"),
  bucket: text("bucket").notNull(),
  accessKeyId: text("access_key_id").notNull(),
  /** sealed with SECRETS_KEY, never sent back */
  secretKey: text("secret_key").notNull(),
  /** a folder at the root of the bucket; each instance gets its own folder inside it */
  folder: text("folder").notNull().default("vps-backups"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One backup of one instance. One a day at most: a newer one replaces the day's older ones once it is done. */
export const backups = pgTable(
  "backups",
  {
    id: text("id").primaryKey(),
    instanceId: text("instance_id").notNull(),
    kind: text("kind", { enum: ["automatic", "manual", "before-restore"] }).notNull(),
    status: text("status", { enum: ["running", "done", "failed"] }).notNull().default("running"),
    /** the customer's calendar day, "2026-12-24" */
    day: text("day").notNull(),
    appVersion: text("app_version").notNull().default(""),
    step: text("step"),
    snapshotIds: jsonb("snapshot_ids").$type<string[]>().notNull().default([]),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull().default(0),
    error: text("error"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("backups_instance_idx").on(t.instanceId, t.startedAt)],
);
