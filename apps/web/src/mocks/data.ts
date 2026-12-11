// Fake data for Phase U. Only api/ may import this file.
// Times are built relative to `now` (passed in at request time, never at module load or render).
import type { Account, ActivityEvent, CatalogApp, UsagePoint, UsageSummary } from "@vps/types";

const min = 60_000;
const hour = 60 * min;

function lastNight(now: number, hourOfDay = 3) {
  const d = new Date(now);
  d.setHours(hourOfDay, 0, 0, 0);
  if (d.getTime() > now) d.setDate(d.getDate() - 1);
  return d.toISOString();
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


export const mockAccount: Account = { id: "usr_1", name: "Lovedeep", email: "you@example.com", role: "admin" };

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
    id: "gitea",
    name: "Gitea",
    category: "Developer tools",
    tagline: "Your own Git hosting, issues and CI.",
    description: "Gitea is a light Git server with pull requests, issues, packages and Actions-compatible CI. Runs comfortably on the smallest size.",
    features: ["Repositories, pull requests and reviews", "Issues, projects and wikis", "Actions-compatible CI runners", "Mirror from GitHub or GitLab"],
    version: "1.22",
    glyph: "git",
    color: "watermelon",
    website: "https://about.gitea.com",
    license: { name: "MIT", commercialHosting: "yes", url: "https://github.com/go-gitea/gitea/blob/main/LICENSE" },
    minSize: "small",
    fromPrice: 700,
    currency: "USD",
  },
  {
    id: "vaultwarden",
    name: "Vaultwarden",
    category: "Security",
    tagline: "Password manager for you and your team.",
    description: "Vaultwarden works with the official Bitwarden apps and browser extensions. Share vaults with family or a small team.",
    features: ["Works with Bitwarden apps", "Shared organisations and collections", "Two-factor login", "Encrypted attachments"],
    version: "1.32",
    glyph: "lock",
    color: "yellow",
    website: "https://github.com/dani-garcia/vaultwarden",
    license: { name: "AGPL-3.0", commercialHosting: "yes", url: "https://github.com/dani-garcia/vaultwarden/blob/main/LICENSE.txt" },
    minSize: "small",
    fromPrice: 700,
    currency: "USD",
  },
  {
    id: "nextcloud",
    name: "Nextcloud",
    category: "Files",
    tagline: "Files, calendar and contacts you control.",
    description: "Nextcloud syncs files across devices and adds calendars, contacts and office documents. Needs at least the Medium size.",
    features: ["Desktop and phone sync", "Calendar and contacts", "Share links with passwords", "Office documents in the browser"],
    version: "30.0",
    glyph: "cloud",
    color: "blueberry",
    website: "https://nextcloud.com",
    license: { name: "AGPL-3.0", commercialHosting: "yes", url: "https://github.com/nextcloud/server/blob/master/COPYING" },
    minSize: "medium",
    fromPrice: 1300,
    currency: "USD",
  },
  {
    id: "listmonk",
    name: "Listmonk",
    category: "Email",
    tagline: "Newsletters and mailing lists at any size.",
    description: "Listmonk sends newsletters and transactional mail through your own SMTP provider. Fast, with templates and analytics.",
    features: ["Lists, segments and double opt-in", "Templates with live preview", "Campaign analytics", "Bring your own SMTP"],
    version: "4.1",
    glyph: "mail",
    color: "rind",
    website: "https://listmonk.app",
    license: { name: "AGPL-3.0", commercialHosting: "yes", url: "https://github.com/knadh/listmonk/blob/master/LICENSE" },
    minSize: "small",
    fromPrice: 700,
    currency: "USD",
  },
  {
    id: "metabase",
    name: "Metabase",
    category: "Data",
    tagline: "Dashboards and questions on your database.",
    description: "Metabase connects to your databases and lets anyone ask questions and build dashboards without writing SQL.",
    features: ["Point-and-click questions", "Dashboards with filters", "Scheduled email reports", "Postgres, MySQL and more"],
    version: "0.51",
    glyph: "database",
    color: "dragonfruit",
    website: "https://www.metabase.com",
    license: { name: "AGPL-3.0", commercialHosting: "yes", url: "https://github.com/metabase/metabase/blob/master/LICENSE.txt" },
    minSize: "medium",
    fromPrice: 1300,
    currency: "USD",
  },
  {
    id: "plausible",
    name: "Plausible",
    category: "Analytics",
    tagline: "Lightweight, cookie-free web analytics.",
    description: "Plausible Community Edition gives you a one-page dashboard of visitors, sources and goals. We are checking the trademark terms before offering it.",
    features: ["One-page dashboard", "Goals and funnels", "Email and Slack reports", "No cookies"],
    version: "2.1",
    glyph: "chart",
    color: "yellow",
    website: "https://plausible.io",
    license: { name: "AGPL-3.0", commercialHosting: "pending", url: "https://github.com/plausible/analytics/blob/master/LICENSE.md" },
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
    fromPrice: 1300,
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
