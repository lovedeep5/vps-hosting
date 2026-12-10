// Mock data for the admin area. Seeded PRNG so lists stay the same on every load. Only api/ may import this.
import type { AdminApp, AdminInstance, AdminJob, AdminJobKind, AdminStats, AdminUser, PricingConfig } from "@/types";
import { mockCatalog } from "./data";
import { REGIONS, SIZES } from "./db";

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
  provision: "Provider API: server limit reached in fi-hel",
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
    const status: AdminUser["status"] = n % 17 === 5 ? "suspended" : n % 13 === 3 ? "past_due" : created > now - 7 * day ? "trial" : "active";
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
      const size = app.minSize === "medium" ? pick(SIZES.slice(1)) : pick(SIZES);
      const healthRoll = r();
      const iStatus: AdminInstance["status"] =
        status === "suspended" ? "suspended" : healthRoll < 0.04 ? "failed" : healthRoll < 0.07 ? "provisioning" : "running";
      mrr += status === "trial" ? 0 : size.price;
      instances.push({
        id: `ins_a${n}_${k}`,
        name: k === 0 ? app.id : `${app.id}-${k + 1}`,
        appId: app.id,
        appName: app.name,
        appVersion: app.version,
        size: size.id,
        region: pick(REGIONS).code,
        status: iStatus,
        health: iStatus !== "running" ? "unknown" : healthRoll > 0.95 ? "down" : "healthy",
        ownerId: id,
        ownerEmail: email,
        serverId: `hz-${48000000 + Math.floor(r() * 999999)}`,
        ipv4: `198.51.100.${Math.floor(r() * 250) + 2}`,
        agentVersion: r() < 0.85 ? "0.9.4" : "0.9.2",
        agentSeenAt: iso(now - (iStatus === "running" ? Math.floor(r() * 50) * 1000 : 3 * hour)),
        createdAt: iso(created + k * day),
        monthlyPrice: size.price,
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
      instanceName: kind === "billing-sync" ? undefined : inst.name,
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
  }));

  const pricing: PricingConfig = {
    currency: "USD",
    sizes: SIZES.map((s) => ({ ...s, enabled: true })),
    regions: REGIONS.map((r) => ({ ...r, enabled: true })),
    trialDays: 7,
  };
  return { users, instances, jobs, apps, pricing };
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
  return d.jobs;
}

export function cancelJob(now: number, id: string): AdminJob[] {
  const d = getAdminDb(now);
  const j = d.jobs.find((x) => x.id === id);
  if (!j || j.status !== "queued") throw new Error("Only queued jobs can be cancelled.");
  d.jobs = d.jobs.filter((x) => x.id !== id);
  return d.jobs;
}

export function setAppEnabled(now: number, id: string, enabled: boolean): AdminApp[] {
  const d = getAdminDb(now);
  const a = d.apps.find((x) => x.id === id);
  if (!a) throw new Error("App not found.");
  if (enabled && a.license.commercialHosting !== "yes") throw new Error(`${a.name} cannot be enabled until its license allows hosting.`);
  a.enabled = enabled;
  return d.apps;
}

export function savePricing(now: number, p: PricingConfig): PricingConfig {
  if (p.sizes.some((s) => !Number.isInteger(s.price) || s.price < 100)) throw new Error("Every price must be at least $1.");
  if (!p.sizes.some((s) => s.enabled)) throw new Error("Keep at least one size on sale.");
  if (!p.regions.some((r) => r.enabled)) throw new Error("Keep at least one region open.");
  if (p.trialDays < 0 || p.trialDays > 30) throw new Error("Trial must be 0 to 30 days.");
  getAdminDb(now).pricing = structuredClone(p);
  return getAdminDb(now).pricing;
}
