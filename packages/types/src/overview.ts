// Console overview: usage, storage, billing summary, account, activity feed.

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
