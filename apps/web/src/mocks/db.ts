// In-memory mock database for Phase U. Seeded on first use and kept for the browser session, so
// actions stick (create an instance, back up, update, add a domain...). Only api/ may import this.
// Long-running work is modelled as jobs whose steps advance with time; `tick()` applies the effects.
import type {
  AppNotification,
  Backup,
  BackupSchedule,
  BillingDetails,
  BillingState,
  CreateInstanceInput,
  Domain,
  EnvVar,
  Instance,
  InstanceMetrics,
  Job,
  JobKind,
  LogLine,
  OrderOptions,
  Region,
  Size,
  SizeId,
} from "@vps/types";
import { seedCatalog } from "@vps/types/seed";
import { SIZE, SIZE_ORDER } from "@/lib/format";
import { mockCatalog } from "./data";

const sec = 1000;
const min = 60 * sec;
const hour = 60 * min;
const day = 24 * hour;

const catalog = seedCatalog();
export const SIZES: Size[] = catalog.sizes;
export const REGIONS: Region[] = catalog.regions;
export const BASE_DOMAIN = "yourbrand.com";

// ---- job definitions -------------------------------------------------------

/** Step labels and how long each takes in the mock (ms). */
function jobPlan(kind: JobKind, appName: string, extra?: string): [string, number][] {
  switch (kind) {
    case "provision":
      return [
        ["Payment confirmed", 1500],
        ["Creating your server", 6000],
        ["Installing Docker and the agent", 5000],
        [`Deploying ${appName}`, 6000],
        ["Issuing SSL certificate", 3000],
        ["Health check", 2500],
      ];
    case "update":
      return [
        ["Backing up", 4000],
        [`Pulling ${appName} ${extra ?? ""}`.trim(), 4000],
        ["Restarting", 3000],
        ["Health check", 2500],
      ];
    case "restore":
      return [
        ["Backing up the current state", 3000],
        ["Stopping the app", 2000],
        [`Restoring ${extra ?? "backup"}`, 4000],
        ["Starting the app", 2500],
        ["Health check", 2500],
      ];
    case "backup":
      return [
        ["Preparing", 2500],
        ["Copying your data", 2500],
        ["Removing old backups", 2000],
      ];
    case "resize":
      return [
        ["Backing up", 3000],
        [`Creating a ${extra ?? "new"} server`, 5000],
        ["Copying your data", 5000],
        ["Switching traffic", 2000],
        ["Health check", 2000],
        ["Removing the old server", 1500],
      ];
    case "stop":
      return [
        ["Stopping the app", 2000],
        ["Powering off the server", 1500],
      ];
    case "start":
      return [
        ["Powering on the server", 3000],
        ["Starting the app", 2500],
        ["Health check", 1500],
      ];
    case "restart":
      return [
        ["Restarting the app", 2500],
        ["Health check", 1500],
      ];
  }
}

interface JobRecord {
  job: Job;
  plan: [string, number][];
  startedMs: number;
  applied: boolean;
  /** what to do when the job finishes */
  meta?: { backupId?: string; toVersion?: string; toSize?: SizeId; price?: number };
}

// ---- state ------------------------------------------------------------------

interface Db {
  seq: number;
  instances: Instance[];
  backups: Record<string, Backup[]>;
  env: Record<string, EnvVar[]>;
  domains: Record<string, Domain[]>;
  jobs: Record<string, JobRecord>;
  billing: Omit<BillingDetails, "state" | "pastDue">;
  schedules: Record<string, BackupSchedule>;
  notifications: AppNotification[];
}

let db: Db | null = null;

const iso = (ms: number) => new Date(ms).toISOString();
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function lastNight(now: number, daysAgo = 0) {
  const d = new Date(now);
  d.setHours(3, 0, 0, 0);
  if (d.getTime() > now) d.setDate(d.getDate() - 1);
  d.setDate(d.getDate() - daysAgo);
  return d.getTime();
}

function nextFirst(now: number) {
  const d = new Date(now);
  d.setMonth(d.getMonth() + 1, 1);
  return ymd(d);
}

function nightly(now: number, version: string, baseMb: number, extra: Backup[] = []): Backup[] {
  const list: Backup[] = Array.from({ length: 7 }, (_, i) => ({
    id: `bk_${Math.round(lastNight(now, i) / 1000)}_${baseMb}`,
    at: iso(lastNight(now, i)),
    sizeMb: baseMb - i * 2,
    kind: "automatic",
    status: "done" as const,
    appVersion: version,
  }));
  return [...list, ...extra].sort((a, b) => b.at.localeCompare(a.at));
}

function seed(now: number): Db {
  const europe = REGIONS.find((r) => r.code === "eu")!;
  const instances: Instance[] = [
    {
      id: "ins_analytics",
      name: "analytics",
      appId: "umami",
      appName: "Umami",
      appVersion: "2.13",
      size: "2gb",
      tier: "standard",
      region: europe,
      domain: "analytics.yourbrand.com",
      ipv4: "203.0.113.31",
      status: "running",
      health: "down",
      downSince: iso(now - 12 * min),
      lastBackupAt: iso(lastNight(now)),
      monthlyPrice: 1200,
      createdAt: iso(now - 64 * day),
    },
    {
      id: "ins_status",
      name: "status-page",
      appId: "uptime-kuma",
      appName: "Uptime Kuma",
      appVersion: "1.23.13",
      size: "2gb",
      tier: "standard",
      region: europe,
      domain: "status.example.com",
      ipv4: "203.0.113.18",
      status: "running",
      health: "healthy",
      updateAvailable: { from: "1.23.13", to: "2.0.0" },
      lastBackupAt: iso(lastNight(now)),
      monthlyPrice: 1200,
      createdAt: iso(now - 121 * day),
    },
    {
      id: "ins_blog",
      name: "my-blog",
      appId: "ghost",
      appName: "Ghost",
      appVersion: "6.0",
      size: "4gb",
      tier: "standard",
      region: europe,
      domain: "my-blog.yourbrand.com",
      ipv4: "203.0.113.24",
      status: "running",
      health: "healthy",
      lastBackupAt: iso(lastNight(now)),
      monthlyPrice: 1500,
      createdAt: iso(now - 152 * day),
    },
  ];

  const backups: Db["backups"] = {
    ins_analytics: nightly(now, "2.13", 96),
    ins_status: nightly(now, "1.23.13", 54),
    ins_blog: nightly(now, "6.0", 240, [
      { id: "bk_blog_manual", at: iso(now - 3 * day - 5 * hour), sizeMb: 236, kind: "manual", status: "done", appVersion: "6.0" },
      { id: "bk_blog_preupd", at: iso(now - 9 * day - 2 * hour), sizeMb: 231, kind: "before-update", status: "done", appVersion: "5.116" },
    ]),
  };

  const env: Db["env"] = {
    ins_blog: [
      { key: "url", value: "https://my-blog.yourbrand.com", secret: false, managed: true, description: "Public address. Changes when you connect a domain." },
      { key: "database__connection__password", value: "managed-secret", secret: true, managed: true, description: "Database password. Rotated by us." },
      { key: "mail__transport", value: "SMTP", secret: false, managed: false },
      { key: "mail__options__host", value: "smtp.example.com", secret: false, managed: false, description: "Your mail provider's SMTP host." },
      { key: "mail__options__auth__user", value: "postmaster@example.com", secret: false, managed: false },
      { key: "mail__options__auth__pass", value: "hunter2-but-longer", secret: true, managed: false },
    ],
    ins_status: [
      { key: "UPTIME_KUMA_PORT", value: "3001", secret: false, managed: true },
      { key: "TZ", value: "Europe/Berlin", secret: false, managed: false, description: "Time zone for charts and notifications." },
    ],
    ins_analytics: [
      { key: "DATABASE_URL", value: "postgresql://umami@db/umami", secret: true, managed: true },
      { key: "APP_SECRET", value: "generated-on-install", secret: true, managed: true, description: "Generated when the instance was created." },
      { key: "DISABLE_TELEMETRY", value: "1", secret: false, managed: false },
      { key: "TRACKER_SCRIPT_NAME", value: "stats.js", secret: false, managed: false, description: "Rename the script so ad blockers miss it." },
    ],
  };

  const domains: Db["domains"] = {
    ins_blog: [
      { name: "my-blog.yourbrand.com", kind: "default", status: "active", addedAt: iso(now - 152 * day) },
      { name: "blog.example.com", kind: "custom", status: "pending", dns: { type: "A", host: "blog", value: "203.0.113.24" }, addedAt: iso(now - 20 * min) },
    ],
    ins_status: [
      { name: "status-page.yourbrand.com", kind: "default", status: "active", addedAt: iso(now - 121 * day) },
      { name: "status.example.com", kind: "custom", status: "active", dns: { type: "A", host: "status", value: "203.0.113.18" }, addedAt: iso(now - 118 * day) },
    ],
    ins_analytics: [{ name: "analytics.yourbrand.com", kind: "default", status: "active", addedAt: iso(now - 64 * day) }],
  };

  const months = (n: number) => {
    const d = new Date(now);
    d.setMonth(d.getMonth() - n, 1);
    return ymd(d);
  };
  const billing: Db["billing"] = {
    currency: "USD",
    paymentMethod: { brand: "Visa", last4: "4242", expMonth: 8, expYear: 2028 },
    lines: [],
    invoices: [
      { id: "in_6", number: "INV-0006", issuedAt: months(0), amount: 2700, status: "paid", pdfUrl: "#" },
      { id: "in_5", number: "INV-0005", issuedAt: months(1), amount: 2700, status: "paid", pdfUrl: "#" },
      { id: "in_4", number: "INV-0004", issuedAt: months(2), amount: 2700, status: "paid", pdfUrl: "#" },
      { id: "in_3", number: "INV-0003", issuedAt: months(3), amount: 2000, status: "failed" },
      { id: "in_3b", number: "INV-0003-R", issuedAt: months(3), amount: 2000, status: "paid", pdfUrl: "#" },
      { id: "in_2", number: "INV-0002", issuedAt: months(4), amount: 2000, status: "paid", pdfUrl: "#" },
      { id: "in_1", number: "INV-0001", issuedAt: months(5), amount: 1300, status: "paid", pdfUrl: "#" },
    ],
  };

  const notifications: AppNotification[] = [
    { id: "nt_1", at: iso(now - 12 * min), tone: "bad", title: "analytics is down", detail: "The health check has failed for 12 minutes.", href: "/dashboard/instances/ins_analytics", read: false },
    { id: "nt_2", at: iso(now - 5 * hour), tone: "warn", title: "Update ready for status-page", detail: "Uptime Kuma 2.0.0. We back up before installing.", href: "/dashboard/instances/ins_status", read: false },
    { id: "nt_3", at: iso(lastNight(now)), tone: "ok", title: "Nightly backups finished", detail: "3 instances backed up.", href: "/dashboard/instances", read: true },
    { id: "nt_4", at: iso(now - 20 * min), tone: "info", title: "Waiting for DNS on blog.example.com", detail: "Add the A record, then check again.", href: "/dashboard/instances/ins_blog#domains", read: true },
    { id: "nt_5", at: iso(now - 10 * day), tone: "ok", title: "Invoice INV-0006 paid", detail: "$27.00 charged to Visa 4242.", href: "/dashboard/billing", read: true },
  ];

  return { seq: 100, instances, backups, env, domains, jobs: {}, billing, schedules: {}, notifications };
}

// ---- time-based progress ------------------------------------------------------

function progress(r: JobRecord, now: number) {
  let t = now - r.startedMs;
  let done = true;
  r.job.steps = r.plan.map(([label, ms]) => {
    if (t >= ms) {
      t -= ms;
      return { label, state: "done" as const };
    }
    const state = done ? ("running" as const) : ("pending" as const);
    done = false;
    t = -1;
    return { label, state };
  });
  if (done) {
    r.job.status = "done";
    r.job.finishedAt ??= iso(now);
  }
  return done;
}

/** Advance every running job to `now` and apply finished ones exactly once. */
function tick(d: Db, now: number) {
  for (const r of Object.values(d.jobs)) {
    if (r.applied) continue;
    const finished = progress(r, now);
    const inst = d.instances.find((i) => i.id === r.job.instanceId);
    if (!inst) continue;
    if (r.job.kind === "provision" && !finished) {
      const i = r.job.steps.findIndex((s) => s.state === "running");
      inst.status = i <= 1 ? "provisioning" : "deploying";
    }
    if (!finished) continue;
    r.applied = true;
    inst.activeJob = undefined;
    switch (r.job.kind) {
      case "provision":
        inst.status = "running";
        inst.health = "healthy";
        break;
      case "update":
        inst.status = "running";
        inst.appVersion = r.meta?.toVersion ?? inst.appVersion;
        inst.updateAvailable = undefined;
        break;
      case "restore":
        inst.status = "running";
        inst.health = "healthy";
        inst.downSince = undefined;
        break;
      case "resize": {
        inst.status = "running";
        inst.health = "healthy";
        inst.size = r.meta?.toSize ?? inst.size;
        inst.monthlyPrice = r.meta?.price ?? inst.monthlyPrice;
        inst.ipv4 = `203.0.113.${40 + (d.seq++ % 200)}`;
        break;
      }
      case "stop":
        inst.status = "stopped";
        inst.health = "unknown";
        inst.downSince = undefined;
        break;
      case "start":
        inst.status = "running";
        inst.health = "healthy";
        inst.downSince = undefined;
        break;
      case "backup": {
        const b: Backup = { id: r.meta?.backupId ?? `bk_${d.seq++}`, at: iso(now), sizeMb: (d.backups[inst.id]?.[0]?.sizeMb ?? 20) + 1, kind: "manual", status: "done", appVersion: inst.appVersion };
        // one backup a day: the new one replaces the day's older ones
        const today = iso(now).slice(0, 10);
        d.backups[inst.id] = [b, ...(d.backups[inst.id] ?? []).filter((x) => x.at.slice(0, 10) !== today)];
        inst.lastBackupAt = b.at;
        break;
      }
    }
  }
}

export function getDb(now: number): Db {
  db ??= seed(now);
  tick(db, now);
  return db;
}

export class NotFound extends Error {
  status = 404;
}

export function findInstance(d: Db, id: string) {
  const i = d.instances.find((x) => x.id === id);
  if (!i) throw new NotFound("That instance does not exist.");
  return i;
}

function startJob(d: Db, now: number, inst: Instance, kind: JobKind, extra?: string, meta?: JobRecord["meta"]): Job {
  if (inst.activeJob) throw new Error("Something is already running on this instance. Try again when it finishes.");
  const id = `job_${d.seq++}`;
  const plan = jobPlan(kind, inst.appName, extra);
  const job: Job = { id, kind, instanceId: inst.id, status: "running", startedAt: iso(now), steps: [] };
  const r: JobRecord = { job, plan, startedMs: now, applied: false, meta };
  progress(r, now);
  d.jobs[id] = r;
  inst.activeJob = { id, kind };
  return job;
}

export function getJob(d: Db, id: string): Job {
  const r = d.jobs[id];
  if (!r) throw new NotFound("That job does not exist.");
  return r.job;
}

// ---- mutations ---------------------------------------------------------------

export function createInstance(d: Db, now: number, input: CreateInstanceInput, options: OrderOptions): Instance {
  const app = mockCatalog.find((a) => a.id === input.appId);
  if (!app) throw new Error("That app cannot be installed.");
  const name = input.name.trim().toLowerCase();
  if (!/^[a-z][a-z0-9-]{1,30}[a-z0-9]$/.test(name)) throw new Error("Use 3-32 lowercase letters, numbers and dashes.");
  if (d.instances.some((i) => i.name === name)) throw new Error(`You already have an instance called ${name}.`);
  const plan = options.plans.find((p) => p.tier === input.tier && p.size === input.size);
  const region = options.regions.find((r) => r.code === input.region);
  if (!plan || !region || !plan.available[input.months].includes(region.code)) throw new Error("That plan is sold out there. Pick another.");
  const id = `ins_${d.seq++}`;
  const domain = `${name}.${options.baseDomain}`;
  const inst: Instance = {
    id,
    name,
    appId: app.id,
    appName: app.name,
    appVersion: app.version,
    size: input.size,
    tier: input.tier,
    region,
    domain,
    ipv4: `203.0.113.${40 + (d.seq % 200)}`,
    status: "ordered",
    health: "unknown",
    monthlyPrice: Math.round(plan.prices[input.months] / input.months),
    createdAt: iso(now),
  };
  d.instances.push(inst);
  d.backups[id] = [];
  d.env[id] = [{ key: "APP_URL", value: `https://${domain}`, secret: false, managed: true, description: "Public address." }];
  d.domains[id] = [{ name: domain, kind: "default", status: "active", addedAt: iso(now) }];
  startJob(d, now, inst, "provision");
  inst.status = "provisioning";
  return inst;
}

/** Setup could not create a server: the job stops and the order waits for a new location or a refund. */
export function failProvision(d: Db, id: string) {
  const i = findInstance(d, id);
  if (i.activeJob) delete d.jobs[i.activeJob.id];
  i.activeJob = undefined;
  i.status = "failed";
}

export function retryInstance(d: Db, now: number, id: string, region: string, options: OrderOptions): Instance {
  const i = findInstance(d, id);
  const to = options.regions.find((r) => r.code === region);
  if (i.status !== "failed") throw new Error("This instance is not waiting for a new location.");
  if (!to) throw new Error("That location has no server for your plan right now.");
  i.region = to;
  startJob(d, now, i, "provision");
  i.status = "provisioning";
  return i;
}

export function refundInstance(d: Db, id: string) {
  if (findInstance(d, id).status !== "failed") throw new Error("Only an order we could not deliver can be refunded.");
  d.instances = d.instances.filter((x) => x.id !== id);
}

export function deleteInstance(d: Db, id: string) {
  const i = findInstance(d, id);
  if (i.activeJob) throw new Error("Wait for the current task to finish, then delete.");
  d.instances = d.instances.filter((x) => x.id !== id);
}

export function restartInstance(d: Db, id: string): Instance {
  const i = findInstance(d, id);
  i.health = "healthy";
  i.downSince = undefined;
  return i;
}

export function startUpdate(d: Db, now: number, id: string): Job {
  const i = findInstance(d, id);
  if (!i.updateAvailable) throw new Error("This instance is already up to date.");
  const to = i.updateAvailable.to;
  const job = startJob(d, now, i, "update", to, { toVersion: to });
  d.backups[id] = [{ id: `bk_${d.seq++}`, at: iso(now), sizeMb: (d.backups[id]?.[0]?.sizeMb ?? 20) + 1, kind: "before-update", status: "done", appVersion: i.appVersion }, ...(d.backups[id] ?? [])];
  i.status = "updating";
  return job;
}

export function startBackup(d: Db, now: number, id: string): Job {
  return startJob(d, now, findInstance(d, id), "backup");
}

export function startRestore(d: Db, now: number, id: string, backupId: string): Job {
  const i = findInstance(d, id);
  const b = d.backups[id]?.find((x) => x.id === backupId);
  if (!b) throw new NotFound("That backup does not exist.");
  const label = `backup from ${new Date(b.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`;
  const job = startJob(d, now, i, "restore", label);
  d.backups[id] = [{ id: `bk_${d.seq++}`, at: iso(now), sizeMb: d.backups[id][0]?.sizeMb ?? b.sizeMb, kind: "before-restore", status: "done", appVersion: i.appVersion }, ...d.backups[id]];
  i.status = "updating";
  return job;
}

export function saveEnv(d: Db, id: string, vars: EnvVar[]): EnvVar[] {
  findInstance(d, id);
  const managed = (d.env[id] ?? []).filter((v) => v.managed);
  const seen = new Set<string>();
  const user = vars
    .filter((v) => !v.managed)
    .map((v) => ({ ...v, key: v.key.trim() }))
    .filter((v) => v.key);
  for (const v of user) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(v.key)) throw new Error(`"${v.key}" is not a valid name. Use letters, numbers and underscores.`);
    if (seen.has(v.key) || managed.some((m) => m.key === v.key)) throw new Error(`${v.key} is set twice.`);
    seen.add(v.key);
  }
  d.env[id] = [...managed, ...user];
  return d.env[id];
}

export function addDomain(d: Db, now: number, id: string, name: string): Domain[] {
  const inst = findInstance(d, id);
  const host = name.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (!/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(host)) throw new Error("Enter a domain like blog.example.com.");
  const list = d.domains[id] ?? [];
  if (list.some((x) => x.name === host)) throw new Error("That domain is already connected.");
  const parts = host.split(".");
  const sub = parts.length > 2 ? parts.slice(0, -2).join(".") : "@";
  list.push({ name: host, kind: "custom", status: "pending", dns: { type: "A", host: sub, value: inst.ipv4 }, addedAt: iso(now) });
  d.domains[id] = list;
  return list;
}

/** Mock DNS: a pending domain verifies once it has been added for 8 seconds. */
export function verifyDomain(d: Db, now: number, id: string, name: string): Domain[] {
  const list = d.domains[id] ?? [];
  const dom = list.find((x) => x.name === name);
  if (!dom) throw new NotFound("That domain is not connected.");
  if (dom.status !== "active") dom.status = now - Date.parse(dom.addedAt) > 8 * sec ? "active" : "pending";
  return list;
}

export function removeDomain(d: Db, id: string, name: string): Domain[] {
  d.domains[id] = (d.domains[id] ?? []).filter((x) => x.kind === "default" || x.name !== name);
  return d.domains[id];
}

export function stopInstance(d: Db, now: number, id: string): Job {
  const i = findInstance(d, id);
  if (i.status !== "running") throw new Error("Only a running instance can be stopped.");
  return startJob(d, now, i, "stop");
}

export function startInstance(d: Db, now: number, id: string): Job {
  const i = findInstance(d, id);
  if (i.status !== "stopped") throw new Error("This instance is not stopped.");
  return startJob(d, now, i, "start");
}

/** Moves the app to another plan of the same tier. `options` carries current prices and stock. */
export function startResize(d: Db, now: number, id: string, to: SizeId, options: OrderOptions): Job {
  const i = findInstance(d, id);
  if (i.status !== "running") throw new Error("Start the instance before resizing it.");
  if (i.size === to) throw new Error("The instance is already this size.");
  const app = mockCatalog.find((a) => a.id === i.appId);
  if (app && SIZE_ORDER.indexOf(to) < SIZE_ORDER.indexOf(app.minSize)) throw new Error(`${i.appName} needs at least the ${SIZE[app.minSize]} plan.`);
  const plan = options.plans.find((p) => p.tier === i.tier && p.size === to);
  if (!plan || !plan.available[1].includes(i.region.code)) throw new Error("That plan is sold out there.");
  const job = startJob(d, now, i, "resize", SIZE[to], { toSize: to, price: plan.prices[1] });
  d.backups[id] = [{ id: `bk_${d.seq++}`, at: iso(now), sizeMb: (d.backups[id]?.[0]?.sizeMb ?? 20) + 1, kind: "manual", status: "done", appVersion: i.appVersion }, ...(d.backups[id] ?? [])];
  i.status = "updating";
  return job;
}

/** Cancel at the end of the paid period. Nothing is charged after that. */
export function cancelInstance(d: Db, now: number, id: string): Instance {
  const i = findInstance(d, id);
  if (i.cancelAt) throw new Error("This instance is already cancelled.");
  i.cancelAt = `${nextFirst(now)}T00:00:00.000Z`;
  return i;
}

export function resumeInstance(d: Db, id: string): Instance {
  const i = findInstance(d, id);
  i.cancelAt = undefined;
  return i;
}

export function backupSchedule(d: Db, id: string): BackupSchedule {
  findInstance(d, id);
  return d.schedules[id] ?? { enabled: true, hour: 3, keepDays: 7, storageReady: true };
}

export function saveBackupSchedule(d: Db, id: string, s: BackupSchedule): BackupSchedule {
  findInstance(d, id);
  if (!Number.isInteger(s.hour) || s.hour < 0 || s.hour > 23) throw new Error("Pick an hour between 00 and 23.");
  if (!Number.isInteger(s.keepDays) || s.keepDays < 1 || s.keepDays > 30) throw new Error("Keep between 1 and 30 days.");
  d.schedules[id] = { enabled: s.enabled, hour: s.hour, keepDays: s.keepDays, storageReady: true };
  return d.schedules[id];
}

export function markNotificationsRead(d: Db, ids?: string[]): AppNotification[] {
  for (const n of d.notifications) if (!ids || ids.includes(n.id)) n.read = true;
  return d.notifications;
}

// ---- derived reads ---------------------------------------------------------------

function hash(s: string) {
  let h = 7;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

const SHAPE = [3, 2, 2, 1, 1, 1, 2, 4, 7, 9, 10, 11, 12, 11, 10, 10, 9, 9, 8, 8, 7, 6, 5, 4];

export function metrics(d: Db, id: string): InstanceMetrics {
  const i = findInstance(d, id);
  const size = SIZES.find((s) => s.id === i.size)!;
  const h = hash(id);
  const busy = i.status === "running" && i.health !== "down";
  return {
    cpuPercent: busy ? 8 + (h % 30) : 0,
    cpuCores: size.cpu,
    memoryUsedGb: busy ? Math.round(size.memoryGb * (0.3 + (h % 30) / 100) * 10) / 10 : 0,
    memoryTotalGb: size.memoryGb,
    diskUsedGb: i.status === "provisioning" ? 2 : 6 + (h % 20),
    diskTotalGb: size.diskGb,
    // a down app missed its checks over the last hours
    answered24h: SHAPE.map((_, n) => (i.health === "down" && n >= 21 ? 0 : i.status === "running" ? 100 - ((h >> n) % 5 === 0 ? (h >> n) % 7 : 0) : 0)),
    responseMs: 40 + (h % 120),
  };
}

const LOGS: Record<string, string[]> = {
  ghost: ["Ghost boot finished in 4.2s", "Listening on 0.0.0.0:2368", "GET / 200 38ms", "GET /rss/ 200 12ms", "Mail is not configured", "GET /ghost/api/admin/posts 200 64ms", "Sent newsletter to 412 members", "GET /assets/built/screen.css 200 3ms"],
  "uptime-kuma": ["Server is running on port 3001", "Monitor #3 (example.com) is UP 120ms", "Monitor #5 (api.example.com) is UP 88ms", "Sending notification via Telegram", "Monitor #7 (shop.example.com) took 2.1s", "Database vacuum finished"],
  umami: ["ready on port 3000", "POST /api/send 200 6ms", "POST /api/send 200 5ms", "GET /script.js 200 1ms", "Prisma: connection pool timeout", "Could not connect to database"],
};

export function logs(d: Db, now: number, id: string): LogLine[] {
  const i = findInstance(d, id);
  const lines = LOGS[i.appId] ?? ["Container started", "GET / 200 20ms", "Health check passed"];
  const out: LogLine[] = [];
  for (let n = 0; n < 60; n++) {
    const msg = lines[(n * 7 + hash(id)) % lines.length];
    const level: LogLine["level"] = /could not|failed/i.test(msg) ? "error" : /not|took|timeout/i.test(msg) ? "warn" : "info";
    out.push({ at: iso(now - (60 - n) * 47 * sec), level, message: msg });
  }
  if (i.health === "down") out.push({ at: iso(now - 20 * sec), level: "error", message: "Health check failed: connection refused on :3000" });
  if (i.status === "provisioning" || i.status === "deploying") return [{ at: iso(now), level: "info", message: "Waiting for the app to start..." }];
  return out;
}

export function billingDetails(d: Db, now: number, state: BillingState = "ok"): BillingDetails {
  const renews = nextFirst(now);
  const total = d.instances.reduce((s, i) => s + i.monthlyPrice, 0);
  const failedAt = iso(now - (state === "suspended" ? 9 : 2) * day);
  const pastDue =
    state === "ok"
      ? undefined
      : {
          invoiceId: "in_7",
          number: "INV-0007",
          amount: total,
          failedAt,
          reason: "Your bank declined the charge (insufficient funds).",
          suspendAt: iso(Date.parse(failedAt) + 7 * day),
        };
  return {
    ...d.billing,
    testPayments: true,
    state,
    pastDue,
    invoices: pastDue ? [{ id: "in_7", number: "INV-0007", issuedAt: failedAt.slice(0, 10), amount: total, status: "failed" }, ...d.billing.invoices] : d.billing.invoices,
    lines: d.instances.map((i) => ({
      instanceId: i.id,
      name: i.name,
      appName: i.appName,
      size: i.size,
      price: i.monthlyPrice,
      renewsAt: renews,
      cancelAt: i.cancelAt,
    })),
  };
}

export { nextFirst };
