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
  /** long-running work in progress (setup, update, restore, backup, resize...); poll jobsApi.get */
  activeJob?: { id: string; kind: JobKind };
  /** set when the user cancelled: the server stops on this date (end of the paid period or trial), then data is kept 30 days */
  cancelAt?: string;
  /** why we paused it (status "suspended") */
  suspendedReason?: "payment" | "abuse";
}

export type JobKind = "provision" | "update" | "restore" | "backup" | "resize" | "stop" | "start";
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

/** When automatic backups run (in the account's time zone) and how long they are kept. */
export interface BackupSchedule {
  /** hour of day, 0-23 */
  hour: number;
  keepDays: 7 | 14 | 30;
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
