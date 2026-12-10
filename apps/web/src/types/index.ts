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

export interface Region {
  code: string; // e.g. "de-fsn"
  name: string; // e.g. "Germany"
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
}
