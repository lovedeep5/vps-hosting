// Staff admin area.
import type { Health, InstanceStatus, Region, Size, SizeId, StepState } from "./instances.ts";
import type { CatalogApp } from "./catalog.ts";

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
}

/** One tier in one region runs on this provider server type. */
export interface TierMapping {
  region: string; // Region.code
  providerId: string;
  /** provider's name for the server type, e.g. "CX22" */
  sku: string;
  /** what the provider charges us per month, minor units */
  cost: number;
}

/** Our own server size. Customer price = highest mapped cost x (1 + markup for that provider), rounded up to a whole unit. */
export interface PricingTier extends Omit<Size, "price" | "currency"> {
  enabled: boolean;
  /** percent per provider id, e.g. { hetzner: 33 } */
  markup: Record<string, number>;
  mappings: TierMapping[];
}

export interface PriceChange {
  id: string;
  /** ISO */
  at: string;
  by: string;
  tier: SizeId;
  /** minor units */
  from: number;
  to: number;
  note?: string;
}

export interface PricingConfig {
  currency: string;
  tiers: PricingTier[];
  trialDays: number;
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
