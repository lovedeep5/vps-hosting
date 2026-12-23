// Instances, sizes and regions, long-running jobs and the instance detail tabs.

/** Lifecycle from PLAN.md: ordered > provisioning > deploying > running > updating > failed > suspended > deleted.
 * "stopped" = the user turned it off (server kept and billed); "suspended" = we paused it (unpaid bill or abuse). */
export type InstanceStatus =
  | "ordered"
  | "provisioning"
  | "deploying"
  | "running"
  | "stopped"
  | "updating"
  | "failed"
  | "suspended"
  | "deleted";

/** Live health from the agent's checks; independent of lifecycle status. */
export type Health = "healthy" | "down" | "unknown";

/** A plan is named by its memory. */
export type SizeId = "1gb" | "2gb" | "4gb" | "8gb" | "16gb";

export type TierId = "standard" | "premium";

/** Billing period in months. */
export type Months = 1 | 3 | 6 | 12;

/** A plan's guaranteed minimum specs, the same in both tiers. */
export interface Size {
  id: SizeId;
  name: string; // "4 GB"
  cpu: number;
  memoryGb: number;
  diskGb: number;
}

/** Where a customer can put a server. Customers never see the provider behind it. */
export interface Region {
  code: string; // "us", "eu"
  name: string; // e.g. "Europe"
  city?: string;
}

/** One plan in one tier, as the order form sees it. No provider or cost. */
export interface PlanChoice {
  tier: TierId;
  size: SizeId;
  /** total for the whole period, minor units */
  prices: Record<Months, number>;
  /** location codes this tier offers for the plan */
  locations: string[];
  /** the ones with a server in stock, per billing period (none anywhere = "Sold out") */
  available: Record<Months, string[]>;
}

/** Everything the new-instance form needs. */
export interface OrderOptions {
  currency: string;
  /** base domain for the free subdomain, e.g. "yourbrand.com" */
  baseDomain: string;
  sizes: Size[];
  regions: Region[];
  plans: PlanChoice[];
  /** payments are the test checkout: no money moves */
  testPayments?: boolean;
}

export interface CreateInstanceInput {
  appId: string;
  name: string;
  size: SizeId;
  region: string; // Region.code
  tier: TierId;
  months: Months;
  /** promo code typed on the order form */
  coupon?: string;
  /** the customer's time zone, e.g. "Asia/Kolkata"; the server runs on it */
  timeZone?: string;
}

export interface Instance {
  id: string;
  name: string;
  appId: string;
  appName: string;
  size: SizeId;
  tier: TierId;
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
  /** long-running work in progress (setup, update, restore, backup, resize...); poll jobsApi.get */
  activeJob?: { id: string; kind: JobKind };
  /** set when the user cancelled: the server stops on this date (end of the paid period), then data is kept 30 days */
  cancelAt?: string;
  /** why we paused it (status "suspended") */
  suspendedReason?: "payment" | "abuse";
}

export type JobKind = "provision" | "update" | "restore" | "backup" | "resize" | "stop" | "start" | "restart";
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
  /** replaces the usual explanation, e.g. while setup waits */
  note?: string;
}

export interface InstanceMetrics {
  cpuPercent: number;
  cpuCores: number;
  memoryUsedGb: number;
  memoryTotalGb: number;
  diskUsedGb: number;
  diskTotalGb: number;
  /** share of the health checks that were answered, per hour over the last 24 h (0 to 100), oldest first */
  answered24h: number[];
  /** median response time of the health check, ms */
  responseMs: number;
}

/** When automatic backups run (in the account's time zone) and how long they are kept. */
export interface BackupSchedule {
  /** off = no automatic backup (a manual one still works) */
  enabled: boolean;
  /** hour of day, 0-23 */
  hour: number;
  /** days of backups kept, 1-30; one backup a day */
  keepDays: number;
  /** false until staff have set up the storage (Admin > Backups) */
  storageReady: boolean;
}

export interface Backup {
  id: string;
  /** ISO */
  at: string;
  sizeMb: number;
  kind: "automatic" | "manual" | "before-update" | "before-restore";
  /** app version the backup was taken from */
  appVersion: string;
  /** only "done" backups can be restored; "failed" ones say why */
  status: "running" | "done" | "failed";
  /** plain words, for a failed one */
  error?: string;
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
