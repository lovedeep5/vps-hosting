// Staff admin area.
import type { Health, InstanceStatus, Months, Region, Size, SizeId, StepState, TierId } from "./instances.ts";
import type { CatalogApp } from "./catalog.ts";

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  country: string;
  /** ISO */
  createdAt: string;
  lastSeenAt: string;
  status: "active" | "suspended" | "past_due";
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
  instanceId?: string;
  instanceName?: string;
  ownerId?: string;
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
  /** number of the published template version */
  published: number | null;
  /** how many template versions exist */
  versions: number;
}

/** A server we can buy to fill a plan in one location. The cheapest usable one is chosen. */
export interface Offer {
  id: string;
  tier: TierId;
  size: SizeId;
  region: string; // Region.code
  provider: "digitalocean" | "hetzner" | "interserver" | "lightsail";
  /** provider's name for the server type, e.g. "CX23" */
  sku: string;
  cpu: number;
  memoryGb: number;
  diskGb: number;
  arch: "x86" | "arm";
  /** what the provider charges us per month, minor units */
  cost: number;
  /** tie-break between equal costs, lower first */
  priority: number;
  enabled: boolean;
  inStock: boolean;
}

/** One plan in one tier: what it sells for and the least it may earn. */
export interface PlanPricing {
  tier: TierId;
  size: SizeId;
  onSale: boolean;
  /** least profit per month, minor units: below it we warn, and do not buy the server */
  minProfit: number;
  /** total for the whole period, minor units */
  prices: Record<Months, number>;
}

/** Assumed costs on top of the server, used to work out profit. */
export interface Fees {
  /** payment fee, percent of the charge */
  percent: number;
  /** payment fee per charge, minor units */
  fixed: number;
  /** backup storage per instance per month, minor units */
  storage: number;
}

export interface PriceChange {
  id: string;
  /** ISO */
  at: string;
  by: string;
  tier: TierId;
  size: SizeId;
  months: Months;
  /** minor units */
  from: number;
  to: number;
}

export interface PricingConfig {
  currency: string;
  fees: Fees;
  sizes: Size[];
  regions: Region[];
  plans: PlanPricing[];
  offers: Offer[];
  /** newest first */
  history: PriceChange[];
}

export interface ProviderRegion extends Region {
  enabled: boolean;
}

export interface Provider {
  id: string; // "hetzner"
  name: string;
  /** live = takes new orders; planned = not integrated yet (PLAN.md phase 8); paused = no new servers */
  status: "live" | "planned" | "paused";
  api: "ok" | "degraded" | "down" | "n/a";
  /** ISO of the last API check */
  checkedAt?: string;
  servers: number;
  /** account limit from the provider */
  serverLimit: number;
  regions: ProviderRegion[];
  serverTypes: { sku: string; cpu: number; memoryGb: number; diskGb: number; cost: number }[];
}

export interface AuditEntry {
  id: string;
  /** ISO */
  at: string;
  actor: { kind: "staff" | "user" | "system"; name: string; email?: string };
  /** dotted verb, e.g. "user.suspend", "pricing.update" */
  action: string;
  target: { type: "user" | "instance" | "job" | "app" | "pricing" | "provider" | "account"; id: string; label: string };
  detail?: string;
  ip?: string;
}

export interface AdminInvoice {
  id: string;
  number: string;
  issuedAt: string;
  amount: number;
  status: "paid" | "open" | "failed";
}

export interface AdminUserDetail {
  user: AdminUser;
  instances: AdminInstance[];
  invoices: AdminInvoice[];
  audit: AuditEntry[];
  sessions: { device: string; location: string; lastActiveAt: string }[];
}

export interface AdminInstanceDetail {
  instance: AdminInstance;
  owner: AdminUser;
  provider: { id: string; name: string; sku: string; cost: number };
  jobs: AdminJob[];
  audit: AuditEntry[];
  backups: { at: string; sizeMb: number; kind: string }[];
}

export interface AdminJobDetail {
  job: AdminJob;
  steps: { label: string; state: StepState; ms?: number }[];
  attempts: { n: number; at: string; durationMs?: number; error?: string }[];
  payload: Record<string, unknown>;
  log: string[];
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

export interface ServerSettings {
  /** most servers we will run at once; null = no limit */
  limit: number | null;
  /** no new servers; orders wait */
  paused: boolean;
}

export interface ServerOverview extends ServerSettings {
  /** orders waiting because of the limit or the pause */
  waiting: number;
  servers: {
    id: string;
    instanceName: string;
    provider: string;
    providerId?: string;
    ip: string;
    /** its public name, once it has one */
    hostname?: string;
    status: "creating" | "active";
    error?: string;
    createdAt: string;
    agent: {
      /** waiting: no check-in yet */
      state: "waiting" | "online" | "offline";
      lastSeenAt?: string;
      memoryTotalMb?: number;
      memoryAvailableMb?: number;
      diskTotalGb?: number;
      diskFreeGb?: number;
    };
  }[];
}

/** Where backups are stored. The secret key is write-only. */
export interface BackupStorage {
  configured: boolean;
  /** empty = AWS */
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  /** shown as "set"; never sent back */
  secretKeySet: boolean;
  folder: string;
}

export interface BackupStorageInput {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  /** leave out to keep the one saved */
  secretKey?: string;
  folder: string;
}

export interface BackupStorageTest {
  ok: boolean;
  /** what happened, in plain words */
  message: string;
}

/** One line of Admin > Backups: recent backups across instances, failures first. */
export interface AdminBackup {
  id: string;
  instanceId: string;
  instanceName: string;
  /** ISO */
  at: string;
  status: "running" | "done" | "failed";
  kind: "automatic" | "manual" | "before-restore";
  sizeMb: number;
  error?: string;
}

export interface AdminBackups {
  storage: BackupStorage;
  recent: AdminBackup[];
  totalMb: number;
}
