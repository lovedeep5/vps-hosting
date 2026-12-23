// Mock data for the admin area. Seeded PRNG so lists stay the same on every load. Only api/ may import this.
import type {
  AdminBackups,
  BackupStorage,
  BackupStorageInput,
  BackupStorageTest,
  ServerOverview,
  ServerSettings,
  AdminApp,
  AdminInstance,
  AdminInstanceDetail,
  AdminInvoice,
  AdminJob,
  AdminJobDetail,
  AdminJobKind,
  AdminStats,
  AdminUser,
  AdminUserDetail,
  AuditEntry,
  PriceChange,
  PricingConfig,
  Provider,
  Region,
  StepState,
} from "@vps/types";
import { orderOptions, PERIODS } from "@vps/types/pricing";
import { seedCatalog } from "@vps/types/seed";
import { SIZE_ORDER } from "@/lib/format";
import { mockAccount, mockCatalog } from "./data";
import { BASE_DOMAIN, REGIONS, SIZES } from "./db";

const min = 60_000;
const hour = 60 * min;
const day = 24 * hour;

function rng(seed: number) {
  let s = seed;
  return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
}

const FIRST = [
  "Aarav",
  "Priya",
  "Lena",
  "Marco",
  "Sofia",
  "Kenji",
  "Amara",
  "Noah",
  "Ishaan",
  "Chloe",
  "Mateo",
  "Zara",
  "Felix",
  "Ananya",
  "Oliver",
  "Mei",
  "Lucas",
  "Nia",
  "Arjun",
  "Elena",
  "Tom",
  "Sara",
  "Ravi",
  "Hana",
];
const LAST = [
  "Sharma",
  "Patel",
  "Müller",
  "Rossi",
  "García",
  "Tanaka",
  "Okafor",
  "Smith",
  "Iyer",
  "Martin",
  "Silva",
  "Khan",
  "Becker",
  "Rao",
  "Brown",
  "Chen",
  "Costa",
  "Mensah",
  "Nair",
  "Novak",
];
const COUNTRIES = ["India", "Germany", "United States", "United Kingdom", "Brazil", "Japan", "Nigeria", "Spain", "Canada", "Singapore", "Netherlands"];
const APPS = mockCatalog.filter((a) => a.license.commercialHosting === "yes");
const ERRORS: Record<AdminJobKind, string> = {
  provision: "Provider API: server limit reached in Helsinki",
  update: "Health check failed after update; rolled back to previous version",
  backup: "Upload to backup storage timed out after 300s",
  restore: "Backup archive checksum mismatch",
  dns: "Cloudflare API: record already exists",
  delete: "Provider API: server still locked",
  "billing-sync": "Stripe webhook signature invalid",
};

interface AdminDb {
  users: AdminUser[];
  instances: AdminInstance[];
  jobs: AdminJob[];
  apps: AdminApp[];
  pricing: PricingConfig;
  providers: Provider[];
  audit: AuditEntry[];
  seq: number;
}
let adb: AdminDb | null = null;

function seed(now: number): AdminDb {
  const r = rng(42);
  const pick = <T>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const iso = (ms: number) => new Date(ms).toISOString();

  const users: AdminUser[] = [];
  const instances: AdminInstance[] = [];
  for (let n = 0; n < 48; n++) {
    const first = pick(FIRST);
    const last = pick(LAST);
    // squared roll skews signups toward recent weeks (a growing product)
    const created = now - Math.floor(r() ** 2 * 300 + 1) * day;
    const status: AdminUser["status"] = n % 17 === 5 ? "suspended" : n % 13 === 3 ? "past_due" : "active";
    const id = `usr_${1000 + n}`;
    const email =
      `${first}.${last}`
        .toLowerCase()
        .normalize("NFD")
        .replace(/[^a-z.]/g, "") + `${n}@example.com`;
    const count = status === "suspended" ? 1 : Math.floor(r() * 3.4);
    let mrr = 0;
    for (let k = 0; k < count; k++) {
      const app = pick(APPS);
      const size = pick(SIZES.slice(SIZE_ORDER.indexOf(app.minSize), 4));
      const price = seedCatalog().plans.find((p) => p.tier === "standard" && p.size === size.id)!.prices[1];
      const region = pick(["us", "eu"]);
      const healthRoll = r();
      const iStatus: AdminInstance["status"] =
        status === "suspended" ? "suspended" : healthRoll < 0.04 ? "failed" : healthRoll < 0.07 ? "provisioning" : "running";
      mrr += price;
      instances.push({
        id: `ins_a${n}_${k}`,
        name: k === 0 ? app.id : `${app.id}-${k + 1}`,
        appId: app.id,
        appName: app.name,
        appVersion: app.version,
        size: size.id,
        region,
        status: iStatus,
        health: iStatus !== "running" ? "unknown" : healthRoll > 0.95 ? "down" : "healthy",
        ownerId: id,
        ownerEmail: email,
        serverId: `srv-${48000000 + Math.floor(r() * 999999)}`,
        ipv4: `198.51.100.${Math.floor(r() * 250) + 2}`,
        agentVersion: r() < 0.85 ? "0.9.4" : "0.9.2",
        agentSeenAt: iso(now - (iStatus === "running" ? Math.floor(r() * 50) * 1000 : 3 * hour)),
        createdAt: iso(created + k * day),
        monthlyPrice: price,
      });
    }
    users.push({
      id,
      name: `${first} ${last}`,
      email,
      country: pick(COUNTRIES),
      createdAt: iso(created),
      lastSeenAt: iso(now - Math.floor(r() ** 3 * Math.min(14 * day, now - created))),
      status,
      instances: count,
      mrr,
    });
  }
  users.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const kinds: AdminJobKind[] = ["backup", "backup", "backup", "update", "provision", "dns", "restore", "billing-sync", "delete"];
  const jobs: AdminJob[] = Array.from({ length: 60 }, (_, n) => {
    const kind = pick(kinds);
    const inst = pick(instances);
    const roll = r();
    const status: AdminJob["status"] = n < 2 ? "running" : n < 4 ? "queued" : roll < 0.08 ? "failed" : "done";
    const attempts = status === "failed" ? 3 : status === "queued" ? 0 : roll < 0.2 ? 2 : 1;
    return {
      id: `job_a${9000 - n}`,
      kind,
      status,
      instanceId: kind === "billing-sync" ? undefined : inst.id,
      instanceName: kind === "billing-sync" ? undefined : inst.name,
      ownerId: inst.ownerId,
      ownerEmail: inst.ownerEmail,
      attempts,
      maxAttempts: 3,
      createdAt: iso(now - n * 23 * min - Math.floor(r() * 10 * min)),
      durationMs: status === "done" || status === "failed" ? Math.floor(2000 + r() * (kind === "provision" ? 280000 : 60000)) : undefined,
      error: status === "failed" ? ERRORS[kind] : undefined,
    };
  });

  const apps: AdminApp[] = mockCatalog.map((a) => ({
    ...a,
    enabled: a.license.commercialHosting === "yes" && a.id !== "metabase",
    installs: instances.filter((i) => i.appId === a.id).length,
    published: null,
    versions: 0,
  }));

  const providers = seedProviders(now, instances.length);
  const pricing = seedPricing(now);
  const audit = seedAudit(now, r, users, instances);
  return { users, instances, jobs, apps, pricing, providers, audit, seq: 1 };
}

// ---- providers and pricing --------------------------------------------------------

function seedProviders(now: number, servers: number): Provider[] {
  const iso = new Date(now - 40_000).toISOString();
  const off = (list: Region[]) => list.map((x) => ({ ...x, enabled: false }));
  const regions = (...codes: string[]) => REGIONS.filter((r) => codes.includes(r.code)).map((r) => ({ ...r, enabled: true }));
  return [
    {
      id: "hetzner",
      name: "Hetzner",
      status: "live",
      api: "ok",
      checkedAt: iso,
      servers,
      serverLimit: 100,
      regions: regions("eu"),
      serverTypes: [
        { sku: "CX23", cpu: 2, memoryGb: 4, diskGb: 40, cost: 760 },
        { sku: "CX33", cpu: 4, memoryGb: 8, diskGb: 80, cost: 1110 },
        { sku: "CX43", cpu: 8, memoryGb: 16, diskGb: 160, cost: 1990 },
      ],
    },
    {
      id: "digitalocean",
      name: "DigitalOcean",
      status: "live",
      api: "ok",
      checkedAt: iso,
      servers: 0,
      serverLimit: 25,
      regions: regions("us", "eu", "sg", "au", "in"),
      serverTypes: [
        { sku: "s-1vcpu-1gb", cpu: 1, memoryGb: 1, diskGb: 25, cost: 600 },
        { sku: "s-1vcpu-2gb", cpu: 1, memoryGb: 2, diskGb: 50, cost: 1200 },
        { sku: "s-2vcpu-4gb", cpu: 2, memoryGb: 4, diskGb: 80, cost: 2400 },
        { sku: "s-4vcpu-8gb", cpu: 4, memoryGb: 8, diskGb: 160, cost: 4800 },
      ],
    },
    {
      id: "interserver",
      name: "InterServer",
      status: "live",
      api: "ok",
      checkedAt: iso,
      servers: 0,
      serverLimit: 20,
      regions: regions("us"),
      serverTypes: [
        { sku: "1 slice", cpu: 1, memoryGb: 2, diskGb: 40, cost: 300 },
        { sku: "2 slices", cpu: 1, memoryGb: 4, diskGb: 80, cost: 600 },
        { sku: "4 slices", cpu: 2, memoryGb: 8, diskGb: 160, cost: 1200 },
        { sku: "8 slices", cpu: 4, memoryGb: 16, diskGb: 320, cost: 2400 },
      ],
    },
    {
      id: "lightsail",
      name: "AWS Lightsail",
      status: "planned",
      api: "n/a",
      servers: 0,
      serverLimit: 0,
      regions: off([
        { code: "ls-aps1", name: "India", city: "Mumbai" },
        { code: "ls-euc1", name: "Germany", city: "Frankfurt" },
        { code: "ls-use1", name: "US East", city: "Virginia" },
      ]),
      serverTypes: [
        { sku: "small_3_0", cpu: 2, memoryGb: 2, diskGb: 60, cost: 1200 },
        { sku: "medium_3_0", cpu: 2, memoryGb: 4, diskGb: 80, cost: 2400 },
      ],
    },
  ];
}

function seedPricing(now: number): PricingConfig {
  const at = (days: number) => new Date(now - days * day).toISOString();
  const history: PriceChange[] = [
    { id: "pc_2", at: at(41), by: mockAccount.name, tier: "standard", size: "4gb", months: 1, from: 1400, to: 1500 },
    { id: "pc_1", at: at(160), by: mockAccount.name, tier: "premium", size: "2gb", months: 12, from: 18000, to: 19000 },
  ];
  return { ...seedCatalog(), history };
}

/** What customers can order now: offers from a paused provider or a closed region are left out. */
export function saleOptions(now: number) {
  const d = getAdminDb(now);
  const open = (provider: string, region: string) => {
    const p = d.providers.find((x) => x.id === provider);
    return p?.status === "live" && p.regions.some((r) => r.code === region && r.enabled);
  };
  return orderOptions({ ...d.pricing, offers: d.pricing.offers.map((o) => ({ ...o, enabled: o.enabled && open(o.provider, o.region) })) }, BASE_DOMAIN);
}

// ---- audit log --------------------------------------------------------------------

function seedAudit(now: number, r: () => number, users: AdminUser[], instances: AdminInstance[]): AuditEntry[] {
  const pick = <T>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const staff = { kind: "staff" as const, name: mockAccount.name, email: mockAccount.email };
  const system = { kind: "system" as const, name: "System" };
  const ip = () => `${Math.floor(r() * 200) + 20}.${Math.floor(r() * 250)}.${Math.floor(r() * 250)}.${Math.floor(r() * 250)}`;
  const out: AuditEntry[] = [];
  for (let n = 0; n < 90; n++) {
    const i = pick(instances);
    const u = users.find((x) => x.id === i.ownerId)!;
    const by = { kind: "user" as const, name: u.name, email: u.email };
    const inst = { type: "instance" as const, id: i.id, label: i.name };
    const at = new Date(now - n * 3.7 * hour - Math.floor(r() * hour)).toISOString();
    const roll = r();
    const e: Omit<AuditEntry, "id" | "at"> =
      roll < 0.16
        ? { actor: by, action: "instance.backup", target: inst, detail: "Manual backup", ip: ip() }
        : roll < 0.28
          ? { actor: by, action: "instance.update", target: inst, detail: `${i.appName} to ${i.appVersion}`, ip: ip() }
          : roll < 0.38
            ? { actor: by, action: "env.update", target: inst, detail: "2 variables changed, app restarted", ip: ip() }
            : roll < 0.46
              ? { actor: by, action: "domain.add", target: inst, detail: `shop.example.com`, ip: ip() }
              : roll < 0.54
                ? { actor: by, action: "instance.restore", target: inst, detail: "Backup from 3 days ago", ip: ip() }
                : roll < 0.62
                  ? {
                      actor: by,
                      action: "session.sign_in",
                      target: { type: "account", id: u.id, label: u.email },
                      detail: "Email and password, two-step",
                      ip: ip(),
                    }
                  : roll < 0.7
                    ? { actor: system, action: "backup.nightly", target: inst, detail: "Automatic backup finished" }
                    : roll < 0.76
                      ? {
                          actor: system,
                          action: "billing.payment_failed",
                          target: { type: "account", id: u.id, label: u.email },
                          detail: "Card declined; retry in 3 days",
                        }
                      : roll < 0.82
                        ? { actor: by, action: "instance.create", target: inst, detail: `${i.appName}, ${i.size}, ${i.region}`, ip: ip() }
                        : roll < 0.87
                          ? {
                              actor: staff,
                              action: "job.retry",
                              target: { type: "job", id: `job_a${8900 + n}`, label: `provision ${i.name}` },
                              ip: "49.36.12.7",
                            }
                          : roll < 0.92
                            ? {
                                actor: staff,
                                action: "user.view_as",
                                target: { type: "user", id: u.id, label: u.email },
                                detail: "Support ticket #4821, read-only",
                                ip: "49.36.12.7",
                              }
                            : roll < 0.96
                              ? { actor: system, action: "instance.suspend", target: inst, detail: "Payment overdue 7 days" }
                              : {
                                  actor: staff,
                                  action: "app.disable",
                                  target: { type: "app", id: "metabase", label: "Metabase" },
                                  detail: "Template needs a fix for 0.51",
                                  ip: "49.36.12.7",
                                };
    out.push({ id: `au_${1000 - n}`, at, ...e });
  }
  return out;
}

function log(d: AdminDb, now: number, e: Omit<AuditEntry, "id" | "at" | "actor"> & { actor?: AuditEntry["actor"] }) {
  d.audit.unshift({
    id: `au_n${d.seq++}`,
    at: new Date(now).toISOString(),
    actor: e.actor ?? { kind: "staff", name: mockAccount.name, email: mockAccount.email },
    ip: "49.36.12.7",
    ...e,
  } as AuditEntry);
}

export function getAdminDb(now: number) {
  adb ??= seed(now);
  return adb;
}

/** `empty` = a platform on launch day: no users, instances or jobs yet. */
export function stats(now: number, empty = false): AdminStats {
  const d = empty ? { users: [] as AdminUser[], instances: [] as AdminInstance[], jobs: [] as AdminJob[] } : getAdminDb(now);
  const mrr = d.users.reduce((s, u) => s + u.mrr, 0);
  const curve = [0.31, 0.36, 0.42, 0.47, 0.52, 0.58, 0.63, 0.7, 0.76, 0.83, 0.92, 1];
  const month = (back: number) => {
    const x = new Date(now);
    x.setMonth(x.getMonth() - back, 1);
    return x.toLocaleDateString("en-GB", { month: "short" });
  };
  const count = (key: (i: AdminInstance) => string, label: (k: string) => string) =>
    Object.entries(d.instances.reduce<Record<string, number>>((m, i) => ((m[key(i)] = (m[key(i)] ?? 0) + 1), m), {}))
      .map(([k, c]) => ({ name: label(k), count: c }))
      .sort((a, b) => b.count - a.count);
  const failed = d.jobs.filter((j) => j.status === "failed").length;
  return {
    mrr,
    mrrChange: empty ? 0 : 8.7,
    activeInstances: d.instances.filter((i) => i.status === "running").length,
    users: d.users.length,
    signups30d: d.users.filter((u) => Date.parse(u.createdAt) > now - 30 * day).length,
    trialConversion: empty ? 0 : 64,
    churn30d: empty ? 0 : 2.1,
    jobFailureRate7d: d.jobs.length ? Math.round((failed / d.jobs.length) * 1000) / 10 : 0,
    mrrHistory: curve.map((f, n) => ({
      month: month(11 - n),
      mrr: Math.round((mrr * f) / 100) * 100,
    })),
    signupsWeekly: Array.from(
      { length: 12 },
      (_, w) =>
        d.users.filter((u) => {
          const age = now - Date.parse(u.createdAt);
          return age >= (11 - w) * 7 * day && age < (12 - w) * 7 * day;
        }).length,
    ),
    byApp: count(
      (i) => i.appName,
      (k) => k,
    ),
    byRegion: count(
      (i) => i.region,
      (k) => REGIONS.find((r) => r.code === k)?.name ?? k,
    ),
  };
}

export function setUserStatus(now: number, id: string, suspended: boolean): AdminUser[] {
  const d = getAdminDb(now);
  const u = d.users.find((x) => x.id === id);
  if (!u) throw new Error("User not found.");
  u.status = suspended ? "suspended" : "active";
  for (const i of d.instances) if (i.ownerId === id) i.status = suspended ? "suspended" : "running";
  log(d, now, { action: suspended ? "user.suspend" : "user.unsuspend", target: { type: "user", id: u.id, label: u.email } });
  return d.users;
}

export function retryJob(now: number, id: string): AdminJob[] {
  const d = getAdminDb(now);
  const j = d.jobs.find((x) => x.id === id);
  if (!j || j.status !== "failed") throw new Error("Only failed jobs can be retried.");
  d.jobs = [
    {
      ...j,
      id: `${j.id}_r`,
      status: "queued",
      attempts: 0,
      error: undefined,
      durationMs: undefined,
      createdAt: new Date(now).toISOString(),
    },
    ...d.jobs,
  ];
  j.error = `${j.error} (retried)`;
  log(d, now, { action: "job.retry", target: { type: "job", id: j.id, label: `${j.kind} ${j.instanceName ?? ""}`.trim() } });
  return d.jobs;
}

export function cancelJob(now: number, id: string): AdminJob[] {
  const d = getAdminDb(now);
  const j = d.jobs.find((x) => x.id === id);
  if (!j || j.status !== "queued") throw new Error("Only queued jobs can be cancelled.");
  d.jobs = d.jobs.filter((x) => x.id !== id);
  log(d, now, { action: "job.cancel", target: { type: "job", id: j.id, label: `${j.kind} ${j.instanceName ?? ""}`.trim() } });
  return d.jobs;
}

export function savePricing(now: number, p: PricingConfig): PricingConfig {
  const d = getAdminDb(now);
  if (p.plans.some((x) => Object.values(x.prices).some((v) => !Number.isInteger(v) || v < 100))) throw new Error("Every price must be at least 1.");
  if (!p.plans.some((x) => x.onSale)) throw new Error("Keep at least one plan on sale.");
  const changes: PriceChange[] = [];
  for (const plan of p.plans) {
    const was = d.pricing.plans.find((x) => x.tier === plan.tier && x.size === plan.size)!;
    for (const months of PERIODS)
      if (was.prices[months] !== plan.prices[months])
        changes.push({ id: `pc_n${d.seq++}`, at: new Date(now).toISOString(), by: mockAccount.name, tier: plan.tier, size: plan.size, months, from: was.prices[months], to: plan.prices[months] });
  }
  d.pricing = { ...structuredClone(p), history: [...changes, ...d.pricing.history] };
  log(d, now, {
    action: "pricing.update",
    target: { type: "pricing", id: "pricing", label: "Pricing" },
    detail: changes.length ? changes.map((c) => `${c.tier} ${c.size} ${c.from / 100} to ${c.to / 100}`).join(", ") : "Servers or settings changed",
  });
  return d.pricing;
}

export function setRegionEnabled(now: number, providerId: string, code: string, enabled: boolean): Provider[] {
  const d = getAdminDb(now);
  const p = d.providers.find((x) => x.id === providerId);
  const rg = p?.regions.find((x) => x.code === code);
  if (!p || !rg) throw new Error("Region not found.");
  if (p.status === "planned") throw new Error(`${p.name} is not integrated yet.`);
  if (!enabled && saleOptions(now).regions.length === 1 && rg.enabled) throw new Error("Keep at least one region open for new orders.");
  rg.enabled = enabled;
  log(d, now, {
    action: enabled ? "region.open" : "region.close",
    target: { type: "provider", id: p.id, label: `${p.name} ${rg.name}` },
    detail: "New orders only; running servers stay",
  });
  return d.providers;
}

export function setProviderPaused(now: number, providerId: string, paused: boolean): Provider[] {
  const d = getAdminDb(now);
  const p = d.providers.find((x) => x.id === providerId);
  if (!p || p.status === "planned") throw new Error("Only an integrated provider can be paused.");
  if (paused && d.providers.filter((x) => x.status === "live").length === 1)
    throw new Error("This is the only live provider. Pausing it stops all new orders; close regions instead.");
  p.status = paused ? "paused" : "live";
  log(d, now, { action: paused ? "provider.pause" : "provider.resume", target: { type: "provider", id: p.id, label: p.name } });
  return d.providers;
}

// ---- detail views ------------------------------------------------------------------

function invoicesFor(u: AdminUser, now: number): AdminInvoice[] {
  if (!u.mrr) return [];
  const months = Math.min(6, Math.max(1, Math.floor((now - Date.parse(u.createdAt)) / (30 * day))));
  return Array.from({ length: months }, (_, n) => {
    const dt = new Date(now);
    dt.setMonth(dt.getMonth() - n, 1);
    const status: AdminInvoice["status"] = n === 0 && u.status === "past_due" ? "failed" : n === 0 && u.status === "suspended" ? "failed" : "paid";
    return {
      id: `in_${u.id}_${n}`,
      number: `INV-${u.id.slice(4)}-${String(months - n).padStart(2, "0")}`,
      issuedAt: dt.toISOString().slice(0, 10),
      amount: u.mrr,
      status,
    };
  });
}

export function userDetail(now: number, id: string): AdminUserDetail {
  const d = getAdminDb(now);
  const user = d.users.find((x) => x.id === id);
  if (!user) throw new NotFoundError("That user does not exist.");
  const instances = d.instances.filter((i) => i.ownerId === id);
  const ids = new Set([id, ...instances.map((i) => i.id)]);
  return {
    user,
    instances,
    invoices: invoicesFor(user, now),
    audit: d.audit.filter((a) => ids.has(a.target.id) || a.actor.email === user.email).slice(0, 30),
    sessions: [
      { device: "macOS, Safari", location: `${user.country}`, lastActiveAt: user.lastSeenAt },
      { device: "iPhone, Safari", location: `${user.country}`, lastActiveAt: new Date(Date.parse(user.lastSeenAt) - 2 * day).toISOString() },
    ],
  };
}

export function instanceDetail(now: number, id: string): AdminInstanceDetail {
  const d = getAdminDb(now);
  const instance = d.instances.find((x) => x.id === id);
  if (!instance) throw new NotFoundError("That instance does not exist.");
  const owner = d.users.find((u) => u.id === instance.ownerId)!;
  const m = d.pricing.offers.find((o) => o.tier === "standard" && o.size === instance.size && o.region === instance.region);
  const prov = d.providers.find((p) => p.id === (m?.provider ?? "hetzner"))!;
  const night = (n: number) => {
    const x = new Date(now);
    x.setHours(3, 0, 0, 0);
    if (x.getTime() > now) x.setDate(x.getDate() - 1);
    x.setDate(x.getDate() - n);
    return x.toISOString();
  };
  return {
    instance,
    owner,
    provider: { id: prov.id, name: prov.name, sku: m?.sku ?? "?", cost: m?.cost ?? 0 },
    jobs: d.jobs.filter((j) => j.instanceId === id),
    audit: d.audit.filter((a) => a.target.id === id).slice(0, 30),
    backups:
      instance.status === "running" || instance.status === "suspended"
        ? Array.from({ length: 7 }, (_, n) => ({ at: night(n), sizeMb: 180 - n * 3, kind: "automatic" }))
        : [],
  };
}

const STEPS: Record<AdminJobKind, string[]> = {
  provision: ["Create server", "Wait for cloud-init", "Agent registers", "Create DNS record", "Deploy template", "Issue certificate", "Health check"],
  update: ["Back up", "Pull image", "Recreate containers", "Health check"],
  backup: ["Dump database", "Archive volumes", "Upload to storage", "Prune old backups"],
  restore: ["Safety backup", "Download archive", "Verify checksum", "Restore volumes", "Health check"],
  dns: ["Create record", "Wait for propagation"],
  delete: ["Final backup", "Delete server", "Remove DNS record"],
  "billing-sync": ["Fetch Stripe events", "Apply to subscriptions"],
};

export function jobDetail(now: number, id: string): AdminJobDetail {
  const d = getAdminDb(now);
  const job = d.jobs.find((x) => x.id === id);
  if (!job) throw new NotFoundError("That job does not exist.");
  const labels = STEPS[job.kind];
  // the step each kind's mock error belongs to (see ERRORS)
  const FAIL_STEP: Record<AdminJobKind, number> = { provision: 0, update: 3, backup: 2, restore: 2, dns: 0, delete: 1, "billing-sync": 1 };
  const failAt = job.status === "failed" ? FAIL_STEP[job.kind] : -1;
  const runAt = job.status === "running" ? Math.floor(labels.length / 2) : -1;
  const steps = labels.map((label, n) => {
    let state: StepState = "done";
    if (job.status === "queued") state = "pending";
    else if (failAt >= 0) state = n < failAt ? "done" : n === failAt ? "failed" : "pending";
    else if (runAt >= 0) state = n < runAt ? "done" : n === runAt ? "running" : "pending";
    return { label, state, ms: state === "done" ? 800 + ((n * 7919) % 9000) : undefined };
  });
  const t0 = Date.parse(job.createdAt);
  const attempts = Array.from({ length: job.attempts }, (_, n) => ({
    n: n + 1,
    at: new Date(t0 + n * 2 ** n * 30_000).toISOString(),
    durationMs: job.durationMs,
    error: job.status === "failed" || n < job.attempts - 1 ? (job.error?.replace(" (retried)", "") ?? ERRORS[job.kind]) : undefined,
  }));
  const payload: Record<string, unknown> = {
    jobId: job.id,
    kind: job.kind,
    instanceId: job.instanceId ?? null,
    ownerId: job.ownerId ?? null,
    idempotencyKey: `${job.kind}:${job.instanceId ?? "account"}:${t0}`,
    maxAttempts: job.maxAttempts,
    backoff: { type: "exponential", delayMs: 30000 },
  };
  const ts = (ms: number) => new Date(ms).toLocaleTimeString("en-GB", { hour12: false });
  const log = steps.flatMap((st, n) =>
    st.state === "pending"
      ? []
      : [
          `${ts(t0 + n * 4000)} ${st.state === "failed" ? "ERROR" : "INFO "} ${st.label}${st.state === "failed" ? `: ${job.error?.replace(" (retried)", "")}` : st.state === "running" ? " ..." : " ok"}`,
        ],
  );
  return { job, steps, attempts, payload, log };
}

export function setInstanceSuspended(now: number, id: string, suspended: boolean): AdminInstanceDetail {
  const d = getAdminDb(now);
  const i = d.instances.find((x) => x.id === id);
  if (!i) throw new NotFoundError("That instance does not exist.");
  i.status = suspended ? "suspended" : "running";
  i.health = suspended ? "unknown" : "healthy";
  log(d, now, { action: suspended ? "instance.suspend" : "instance.unsuspend", target: { type: "instance", id: i.id, label: i.name } });
  return instanceDetail(now, id);
}

export function rebootServer(now: number, id: string): AdminInstanceDetail {
  const d = getAdminDb(now);
  const i = d.instances.find((x) => x.id === id);
  if (!i) throw new NotFoundError("That instance does not exist.");
  i.agentSeenAt = new Date(now).toISOString();
  log(d, now, { action: "server.reboot", target: { type: "instance", id: i.id, label: i.name }, detail: `${i.serverId} via provider API` });
  return instanceDetail(now, id);
}

export function logViewAs(now: number, id: string) {
  const d = getAdminDb(now);
  const u = d.users.find((x) => x.id === id);
  if (!u) throw new NotFoundError("That user does not exist.");
  log(d, now, { action: "user.view_as", target: { type: "user", id: u.id, label: u.email }, detail: "Read-only session started" });
}

export class NotFoundError extends Error {
  status = 404;
}

let serverSettings: ServerSettings = { limit: null, paused: false };

export function servers(now: number, empty = false): ServerOverview {
  const list = empty
    ? []
    : getAdminDb(now)
        .instances.slice(0, 3)
        .map((i, n) => ({
          id: `srv_${n}`,
          instanceName: i.name,
          provider: "digitalocean",
          providerId: String(512340000 + n),
          ip: i.ipv4,
          hostname: `${i.name}.${BASE_DOMAIN}`,
          status: "active" as const,
          createdAt: i.createdAt,
          // one of each, so the panel shows all three
          agent:
            n === 2
              ? { state: "waiting" as const }
              : { state: n === 1 ? ("offline" as const) : ("online" as const), lastSeenAt: new Date(now - (n === 1 ? 26 * 60_000 : 8_000)).toISOString(), memoryTotalMb: 961, memoryAvailableMb: n === 1 ? 240 : 570, diskTotalGb: 24, diskFreeGb: n === 1 ? 4 : 19 },
        }));
  return { ...serverSettings, waiting: serverSettings.paused && !empty ? 1 : 0, servers: list };
}

export function saveServerSettings(now: number, next: ServerSettings) {
  serverSettings = { ...next };
  return servers(now);
}

// ---- backup storage ---------------------------------------------------------------------
let storage: BackupStorage = { configured: true, endpoint: "https://0a1b2c3d4e.r2.cloudflarestorage.com", region: "auto", bucket: "vps-backups", accessKeyId: "AKIA•••••••••", secretKeySet: true, folder: "vps-backups" };

export function backupStorage(): BackupStorage {
  return storage;
}

export function saveBackupStorage(input: BackupStorageInput): BackupStorage {
  if (!input.bucket.trim()) throw new Error("The bucket name is not valid (3 to 63 lowercase letters, digits, dots or dashes).");
  if (!input.accessKeyId.trim()) throw new Error("The access key id is needed.");
  if (!input.secretKey && !storage.secretKeySet) throw new Error("The secret key is needed.");
  storage = { configured: true, endpoint: input.endpoint.trim(), region: input.region.trim() || "auto", bucket: input.bucket.trim(), accessKeyId: input.accessKeyId.trim(), secretKeySet: true, folder: input.folder.trim() || "vps-backups" };
  return storage;
}

export function testBackupStorage(input: BackupStorageInput): BackupStorageTest {
  if (input.secretKey === "wrong") return { ok: false, message: "The storage refused the keys while writing a test file (403). Check the keys and that they may write to this bucket." };
  return { ok: true, message: "Connected. A test file was written, read and deleted." };
}

export function adminBackups(now: number, empty = false): AdminBackups {
  const d = getAdminDb(now);
  const names = d.instances.slice(0, 4).map((i) => ({ id: i.id, name: i.name }));
  const recent = empty
    ? []
    : names.map((n, k) => ({
        id: `bk_${k}`,
        instanceId: n.id,
        instanceName: n.name,
        at: new Date(now - (k * 3 + 1) * hour).toISOString(),
        status: k === 1 ? ("failed" as const) : ("done" as const),
        kind: k === 2 ? ("manual" as const) : ("automatic" as const),
        sizeMb: k === 1 ? 0 : 96 + k * 40,
        error: k === 1 ? "The storage refused the keys while writing (403)." : undefined,
      }));
  recent.sort((a, b) => Number(b.status === "failed") - Number(a.status === "failed"));
  return { storage: empty ? { ...storage, configured: false, bucket: "", accessKeyId: "", secretKeySet: false, endpoint: "" } : storage, recent, totalMb: recent.reduce((n, r) => n + r.sizeMb, 0) };
}
