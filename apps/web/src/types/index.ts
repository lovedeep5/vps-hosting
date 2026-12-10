// Domain types shared by api/, stores/ and components. These are the contract the real API must return.
// (Moves to a shared package in Phase 0.3 so the backend uses the same definitions.)

/** Lifecycle from PLAN.md: ordered > provisioning > deploying > running > updating > failed > suspended > deleted */
export type InstanceStatus =
  | "ordered"
  | "provisioning"
  | "deploying"
  | "running"
  | "updating"
  | "failed"
  | "suspended"
  | "deleted";

/** Live health from the agent's checks; independent of lifecycle status. */
export type Health = "healthy" | "down" | "unknown";

export type SizeId = "small" | "medium" | "large";

export interface Size {
  id: SizeId;
  name: string;
  cpu: number;
  memoryGb: number;
  diskGb: number;
  /** minor units per month */
  price: number;
  currency: string;
}

export interface Region {
  code: string; // e.g. "de-fsn"
  name: string; // e.g. "Germany"
  /** data centre city, e.g. "Falkenstein" */
  city?: string;
}

/** Everything the new-instance form needs. */
export interface OrderOptions {
  sizes: Size[];
  regions: Region[];
  /** base domain for the free subdomain, e.g. "yourbrand.com" */
  baseDomain: string;
  trialDays: number;
}

export interface CreateInstanceInput {
  appId: string;
  name: string;
  size: SizeId;
  region: string; // Region.code
}

export interface Instance {
  id: string;
  name: string;
  appId: string;
  appName: string;
  size: SizeId;
  region: Region;
  domain: string;
  status: InstanceStatus;
  health: Health;
  /** ISO time the health check started failing (when health is "down") */
  downSince?: string;
  /** set when a newer app version is ready to install */
  updateAvailable?: { from: string; to: string };
  /** ISO time of the last successful backup */
  lastBackupAt?: string;
  /** price in minor units (cents) */
  monthlyPrice: number;
  /** installed app version */
  appVersion: string;
  ipv4: string;
  /** ISO time the instance was ordered */
  createdAt: string;
  /** ISO time the free trial ends; absent once paid */
  trialEndsAt?: string;
  /** long-running work in progress (setup, update, restore, backup); poll jobsApi.get */
  activeJob?: { id: string; kind: JobKind };
}

export interface UsagePoint {
  /** ISO time */
  at: string;
  /** percent 0-100, averaged over all instances */
  cpu: number;
  memory: number;
}

export interface StorageItem {
  instanceId: string;
  name: string;
  usedGb: number;
}

export interface UsageSummary {
  /** last 24 h, evenly spaced, oldest first */
  today: UsagePoint[];
  /** same hours one day earlier, for comparison */
  yesterday: UsagePoint[];
  storage: StorageItem[];
  storageTotalGb: number;
  /** percent over the last 30 days */
  uptime30d: number;
  downtimeMinutes30d: number;
  backupsKept: number;
  backupRetentionDays: number;
}

export interface BillingSummary {
  currency: string; // ISO 4217
  /** minor units */
  monthlyTotal: number;
  /** ISO date */
  nextInvoiceAt: string;
}

export interface Account {
  id: string;
  name: string;
  email: string;
  /** staff see the Admin area */
  role: "user" | "admin";
}

/** Whether the app's license lets us sell it as a hosted service. Only "yes" can be installed (PLAN.md section 5). */
export type CommercialHosting = "yes" | "no" | "pending";

/** Icon key for an app without a logo yet. Mapped to an icon in the UI; unknown keys fall back to the initial. */
export type AppGlyph = "pen" | "pulse" | "chart" | "flow" | "git" | "lock" | "cloud" | "mail" | "database" | "box";

/** Brand swatch behind the glyph; one of the style-guide fruit colours. */
export type AppColor = "paper" | "yellow" | "rind" | "blueberry" | "dragonfruit" | "watermelon";

/** A marketplace entry. Built from an app template (data, not code). */
export interface CatalogApp {
  id: string; // slug, e.g. "ghost"
  name: string;
  category: string;
  /** one line for the catalog card */
  tagline: string;
  /** a short paragraph for the detail page */
  description: string;
  /** what the user gets, shown as a list on the detail page */
  features: string[];
  version: string;
  glyph: AppGlyph;
  color: AppColor;
  website: string;
  license: { name: string; commercialHosting: CommercialHosting; url: string };
  /** smallest server size the template supports */
  minSize: SizeId;
  /** monthly price of minSize, minor units */
  fromPrice: number;
  currency: string;
}

/** One line in the account's activity feed (newest first). */
export interface ActivityEvent {
  id: string;
  /** ISO time */
  at: string;
  tone: "ok" | "warn" | "bad" | "info";
  title: string;
  detail?: string;
  instanceId?: string;
}

// ---- long-running jobs ---------------------------------------------------

export type JobKind = "provision" | "update" | "restore" | "backup";
export type StepState = "pending" | "running" | "done" | "failed";

export interface Job {
  id: string;
  kind: JobKind;
  instanceId: string;
  status: "running" | "done" | "failed";
  /** ISO */
  startedAt: string;
  finishedAt?: string;
  steps: { label: string; state: StepState }[];
}

// ---- instance detail -----------------------------------------------------

export interface InstanceMetrics {
  cpuPercent: number;
  cpuCores: number;
  memoryUsedGb: number;
  memoryTotalGb: number;
  diskUsedGb: number;
  diskTotalGb: number;
  /** requests per hour over the last 24 h, oldest first */
  requests24h: number[];
  /** median response time, ms */
  responseMs: number;
}

export interface Backup {
  id: string;
  /** ISO */
  at: string;
  sizeMb: number;
  kind: "automatic" | "manual" | "before-update" | "before-restore";
  /** app version the backup was taken from */
  appVersion: string;
}

export interface EnvVar {
  key: string;
  value: string;
  /** shown masked; value is write-only in the real API */
  secret: boolean;
  /** set and owned by the platform (database URL, app URL); read-only for the user */
  managed: boolean;
  description?: string;
}

export interface Domain {
  name: string;
  kind: "default" | "custom";
  status: "active" | "pending" | "failed";
  /** the record the user must add for a custom domain */
  dns?: { type: "A" | "CNAME"; host: string; value: string };
  /** ISO */
  addedAt: string;
}

export interface LogLine {
  /** ISO */
  at: string;
  level: "info" | "warn" | "error";
  message: string;
}

// ---- billing -------------------------------------------------------------

export interface PaymentMethod {
  brand: string; // "Visa"
  last4: string;
  expMonth: number;
  expYear: number;
}

export interface BillingLine {
  instanceId: string;
  name: string;
  appName: string;
  size: SizeId;
  /** minor units per month */
  price: number;
  /** ISO date of the next charge */
  renewsAt: string;
  trialEndsAt?: string;
}

export interface Invoice {
  id: string;
  number: string; // "INV-0042"
  /** ISO date */
  issuedAt: string;
  /** minor units */
  amount: number;
  status: "paid" | "open" | "failed";
  /** link to the PDF (hosted by the payment provider) */
  pdfUrl?: string;
}

export interface BillingDetails {
  currency: string;
  paymentMethod: PaymentMethod | null;
  lines: BillingLine[];
  invoices: Invoice[];
}

// ---- auth and account settings -----------------------------------------------

export interface SignUpInput {
  name: string;
  email: string;
  password: string;
}

/** Result of a sign-in or sign-up step. "verify" means a 6-digit code was emailed. */
export type AuthStep = { next: "done" } | { next: "verify"; email: string };

export type NotificationKey = "instanceDown" | "updateAvailable" | "backupFailed" | "billing" | "product";

export interface AccountSettings {
  name: string;
  email: string;
  /** IANA zone, e.g. "Asia/Kolkata" */
  timezone: string;
  twoFactor: boolean;
  notifications: Record<NotificationKey, boolean>;
}

export interface Session {
  id: string;
  device: string; // "Windows, Edge"
  location: string; // "Mumbai, India"
  /** ISO */
  lastActiveAt: string;
  current: boolean;
}

// ---- admin ---------------------------------------------------------------------

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  country: string;
  /** ISO */
  createdAt: string;
  lastSeenAt: string;
  status: "active" | "trial" | "suspended" | "past_due";
  instances: number;
  /** monthly revenue from this user, minor units */
  mrr: number;
}

export interface AdminInstance {
  id: string;
  name: string;
  appId: string;
  appName: string;
  appVersion: string;
  size: SizeId;
  region: string; // Region.code
  status: InstanceStatus;
  health: Health;
  ownerId: string;
  ownerEmail: string;
  /** provider server id, e.g. "hz-48213977" */
  serverId: string;
  ipv4: string;
  agentVersion: string;
  /** ISO time of the agent's last heartbeat */
  agentSeenAt: string;
  createdAt: string;
  monthlyPrice: number;
}

export type AdminJobKind = "provision" | "update" | "backup" | "restore" | "dns" | "delete" | "billing-sync";

export interface AdminJob {
  id: string;
  kind: AdminJobKind;
  status: "queued" | "running" | "done" | "failed";
  instanceName?: string;
  ownerEmail?: string;
  attempts: number;
  maxAttempts: number;
  /** ISO */
  createdAt: string;
  durationMs?: number;
  error?: string;
}

export interface AdminApp extends CatalogApp {
  /** visible and orderable by customers; only possible when license.commercialHosting is "yes" */
  enabled: boolean;
  installs: number;
}

export interface PricingConfig {
  currency: string;
  sizes: (Size & { enabled: boolean })[];
  regions: (Region & { enabled: boolean })[];
  trialDays: number;
}

export interface AdminStats {
  mrr: number;
  mrrChange: number; // percent vs last month
  activeInstances: number;
  users: number;
  signups30d: number;
  trialConversion: number; // percent
  churn30d: number; // percent
  jobFailureRate7d: number; // percent
  /** last 12 months, oldest first, minor units */
  mrrHistory: { month: string; mrr: number }[];
  /** last 12 weeks, oldest first */
  signupsWeekly: number[];
  byApp: { name: string; count: number }[];
  byRegion: { name: string; count: number }[];
}
