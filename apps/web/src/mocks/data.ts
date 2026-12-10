// Fake data for Phase U. Only api/ may import this file.
// Times are built relative to `now` (passed in at request time, never at module load or render).
import type { Account, ActivityEvent, BillingSummary, CatalogApp, Instance, UsagePoint, UsageSummary } from "@/types";

const min = 60_000;
const hour = 60 * min;

function lastNight(now: number, hourOfDay = 3) {
  const d = new Date(now);
  d.setHours(hourOfDay, 0, 0, 0);
  if (d.getTime() > now) d.setDate(d.getDate() - 1);
  return d.toISOString();
}

export function mockInstances(now: number): Instance[] {
  const germany = { code: "de-fsn", name: "Germany" };
  return [
    {
      id: "ins_analytics",
      name: "analytics",
      appId: "umami",
      appName: "Umami",
      size: "small",
      region: germany,
      domain: "analytics.yourbrand.com",
      status: "running",
      health: "down",
      downSince: new Date(now - 12 * min).toISOString(),
      lastBackupAt: lastNight(now),
      monthlyPrice: 700,
    },
    {
      id: "ins_status",
      name: "status-page",
      appId: "uptime-kuma",
      appName: "Uptime Kuma",
      size: "small",
      region: germany,
      domain: "status.example.com",
      status: "running",
      health: "healthy",
      updateAvailable: { from: "1.23.13", to: "2.0.0" },
      lastBackupAt: lastNight(now),
      monthlyPrice: 700,
    },
    {
      id: "ins_blog",
      name: "my-blog",
      appId: "ghost",
      appName: "Ghost",
      size: "medium",
      region: germany,
      domain: "my-blog.yourbrand.com",
      status: "running",
      health: "healthy",
      lastBackupAt: lastNight(now),
      monthlyPrice: 1300,
    },
  ];
}

const CPU = [22, 25, 18, 30, 42, 38, 55, 48, 35, 28, 33, 26, 18];
const MEM = [38, 39, 41, 41, 40, 43, 46, 44, 42, 41, 40, 40, 41];

function series(now: number, cpu: number[], mem: number[], dayOffset: number): UsagePoint[] {
  const step = (24 * hour) / (cpu.length - 1);
  const start = now - 24 * hour - dayOffset * 24 * hour;
  return cpu.map((c, i) => ({ at: new Date(start + i * step).toISOString(), cpu: c, memory: mem[i] }));
}

export function mockUsage(now: number): UsageSummary {
  return {
    today: series(now, CPU, MEM, 0),
    yesterday: series(
      now,
      CPU.map((v) => Math.round(v * 0.45 + 6)),
      MEM.map((v) => Math.round(v * 0.9)),
      1,
    ),
    storage: [
      { instanceId: "ins_blog", name: "my-blog", usedGb: 22 },
      { instanceId: "ins_status", name: "status-page", usedGb: 14 },
      { instanceId: "ins_analytics", name: "analytics", usedGb: 26 },
    ],
    storageTotalGb: 160,
    uptime30d: 99.9,
    downtimeMinutes30d: 43,
    backupsKept: 63,
    backupRetentionDays: 21,
  };
}

export function mockEmptyUsage(now: number): UsageSummary {
  const flat = new Array(13).fill(0);
  return {
    today: series(now, flat, flat, 0),
    yesterday: series(now, flat, flat, 1),
    storage: [],
    storageTotalGb: 0,
    uptime30d: 100,
    downtimeMinutes30d: 0,
    backupsKept: 0,
    backupRetentionDays: 21,
  };
}

export function mockBilling(now: number, empty: boolean): BillingSummary {
  const next = new Date(now);
  next.setMonth(next.getMonth() + 1, 1);
  const ymd = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-01`;
  return { currency: "USD", monthlyTotal: empty ? 0 : 2700, nextInvoiceAt: ymd };
}

export const mockAccount: Account = { id: "usr_1", name: "Lovedeep", email: "you@example.com" };

export const mockCatalog: CatalogApp[] = [
  {
    id: "ghost",
    name: "Ghost",
    category: "Publishing",
    tagline: "Blog, newsletter and paid members in one place.",
    description:
      "Ghost is a publishing platform for writers and small teams. Write posts, send them as newsletters and charge for memberships, all from one admin.",
    features: ["Posts, pages and newsletters", "Paid memberships through your own Stripe", "Themes and custom domains", "Mail settings in Environment"],
    version: "6.0",
    glyph: "pen",
    color: "paper",
    website: "https://ghost.org",
    license: { name: "MIT", commercialHosting: "yes", url: "https://github.com/TryGhost/Ghost/blob/main/LICENSE" },
    minSize: "small",
    fromPrice: 700,
    currency: "USD",
  },
  {
    id: "uptime-kuma",
    name: "Uptime Kuma",
    category: "Monitoring",
    tagline: "Alerts you the moment a site goes down.",
    description:
      "Uptime Kuma checks your sites and services every minute and alerts you by email, Slack, Telegram and more. Comes with public status pages.",
    features: ["HTTP, TCP, ping and DNS checks", "Status pages on your own domain", "90+ notification channels", "Response time history"],
    version: "1.23.13",
    glyph: "pulse",
    color: "rind",
    website: "https://uptime.kuma.pet",
    license: { name: "MIT", commercialHosting: "yes", url: "https://github.com/louislam/uptime-kuma/blob/master/LICENSE" },
    minSize: "small",
    fromPrice: 700,
    currency: "USD",
  },
  {
    id: "umami",
    name: "Umami",
    category: "Analytics",
    tagline: "Simple, privacy-friendly visitor stats.",
    description:
      "Umami counts visits, pages, referrers and devices without cookies, so you can skip the consent banner. One script tag per site.",
    features: ["No cookies, GDPR friendly", "Unlimited sites", "Custom events and funnels", "Share a public dashboard"],
    version: "2.13",
    glyph: "chart",
    color: "blueberry",
    website: "https://umami.is",
    license: { name: "MIT", commercialHosting: "yes", url: "https://github.com/umami-software/umami/blob/master/LICENSE" },
    minSize: "small",
    fromPrice: 700,
    currency: "USD",
  },
  {
    id: "n8n",
    name: "n8n",
    category: "Automation",
    tagline: "Connect your tools and automate busywork.",
    description:
      "n8n links your apps and APIs into workflows you build visually.",
    features: ["400+ integrations", "Visual workflow editor", "Code steps in JavaScript or Python", "Webhooks and schedules"],
    version: "1.70",
    glyph: "flow",
    color: "dragonfruit",
    website: "https://n8n.io",
    license: { name: "Sustainable Use", commercialHosting: "pending", url: "https://docs.n8n.io/sustainable-use-license/" },
    minSize: "medium",
    fromPrice: 1200,
    currency: "USD",
  },
];

export function mockActivity(now: number): ActivityEvent[] {
  const day = 24 * hour;
  const at = (ms: number) => new Date(now - ms).toISOString();
  return [
    { id: "ev_6", at: at(12 * min), tone: "bad", title: "analytics stopped responding", detail: "Health check failing. Restart usually fixes this.", instanceId: "ins_analytics" },
    { id: "ev_5", at: at(5 * hour), tone: "warn", title: "Update ready for status-page", detail: "Uptime Kuma 1.23.13 to 2.0.0", instanceId: "ins_status" },
    { id: "ev_4", at: lastNight(now), tone: "ok", title: "Nightly backups finished", detail: "3 instances, 312 MB in total" },
    { id: "ev_3", at: at(day + 6 * hour), tone: "info", title: "my-blog restarted", detail: "Restarted by you after changing mail settings", instanceId: "ins_blog" },
    { id: "ev_2", at: at(3 * day), tone: "ok", title: "Invoice paid", detail: "$27.00, card ending 4242" },
    { id: "ev_1", at: at(6 * day), tone: "info", title: "my-blog is live", detail: "Ghost 6.0 on Medium in Germany", instanceId: "ins_blog" },
  ];
}
