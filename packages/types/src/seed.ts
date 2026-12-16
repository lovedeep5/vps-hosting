import type { CatalogApp } from "./catalog.ts";
// The starting catalog (docs/specs/phase-2-orders.md). The API writes it into an empty database once; after that
// admin edits are what count. The web's mock mode uses it directly. Money is in US cents.
import type { Offer, PlanPricing, PricingConfig } from "./admin.ts";
import type { Region, Size, SizeId, TierId } from "./instances.ts";

const SIZES: Size[] = [
  { id: "1gb", name: "1 GB", cpu: 1, memoryGb: 1, diskGb: 25 },
  { id: "2gb", name: "2 GB", cpu: 1, memoryGb: 2, diskGb: 40 },
  { id: "4gb", name: "4 GB", cpu: 1, memoryGb: 4, diskGb: 40 },
  { id: "8gb", name: "8 GB", cpu: 2, memoryGb: 8, diskGb: 80 },
  { id: "16gb", name: "16 GB", cpu: 4, memoryGb: 16, diskGb: 160 },
];

const REGIONS: Region[] = [
  { code: "us", name: "United States" },
  { code: "eu", name: "Europe" },
  { code: "sg", name: "Singapore" },
  { code: "au", name: "Australia", city: "Sydney" },
  { code: "in", name: "India", city: "Bengaluru" },
];

/** [tier, plan, monthly, 3 months, 6 months, yearly, minimum profit] in dollars */
const PRICES: [TierId, SizeId, number, number, number, number, number][] = [
  ["standard", "1gb", 9, 26, 49, 90, 0.5],
  ["standard", "2gb", 12, 34, 65, 120, 1],
  ["standard", "4gb", 15, 43, 81, 150, 3],
  ["standard", "8gb", 29, 83, 157, 290, 3],
  ["standard", "16gb", 55, 157, 297, 550, 3],
  ["premium", "1gb", 12, 34, 65, 120, 2],
  ["premium", "2gb", 19, 54, 103, 190, 2],
  ["premium", "4gb", 36, 103, 194, 360, 3],
  ["premium", "8gb", 69, 197, 373, 690, 3],
];

type Server = Pick<Offer, "provider" | "sku" | "cpu" | "memoryGb" | "diskGb" | "cost">;
const server = (provider: Offer["provider"], sku: string, cpu: number, memoryGb: number, diskGb: number, cost: number): Server => ({ provider, sku, cpu, memoryGb, diskGb, cost });

// InterServer disks above 1 slice are unverified. Hetzner costs are EUR at an assumed 1.17 plus 0.50 EUR for IPv4.
const IS = [server("interserver", "1 slice", 1, 2, 40, 300), server("interserver", "2 slices", 1, 4, 80, 600), server("interserver", "4 slices", 2, 8, 160, 1200), server("interserver", "8 slices", 4, 16, 320, 2400)];
const HZ = [server("hetzner", "CX23", 2, 4, 40, 760), server("hetzner", "CX33", 4, 8, 80, 1110), server("hetzner", "CX43", 8, 16, 160, 1990)];
const DO = [server("digitalocean", "s-1vcpu-1gb", 1, 1, 25, 600), server("digitalocean", "s-1vcpu-2gb", 1, 2, 50, 1200), server("digitalocean", "s-2vcpu-4gb", 2, 4, 80, 2400), server("digitalocean", "s-4vcpu-8gb", 4, 8, 160, 4800)];

const STANDARD_US: Record<SizeId, Server> = { "1gb": IS[0], "2gb": IS[0], "4gb": IS[1], "8gb": IS[2], "16gb": IS[3] };
const STANDARD_EU: Record<SizeId, Server> = { "1gb": DO[0], "2gb": HZ[0], "4gb": HZ[0], "8gb": HZ[1], "16gb": HZ[2] };
const PREMIUM: Partial<Record<SizeId, Server>> = { "1gb": DO[0], "2gb": DO[1], "4gb": DO[2], "8gb": DO[3] };

function offers(): Offer[] {
  const out: Offer[] = [];
  const add = (tier: TierId, size: SizeId, region: string, s: Server) =>
    out.push({ ...s, id: `${tier}-${size}-${region}-${s.provider}`, tier, size, region, arch: "x86", priority: 0, enabled: true, inStock: true });
  for (const [tier, size] of PRICES) {
    if (tier === "standard") {
      add(tier, size, "us", STANDARD_US[size]);
      add(tier, size, "eu", STANDARD_EU[size]);
    } else for (const r of REGIONS) add(tier, size, r.code, PREMIUM[size]!);
  }
  return out;
}

export function seedCatalog(): PricingConfig {
  const plans: PlanPricing[] = PRICES.map(([tier, size, m1, m3, m6, m12, min]) => ({
    tier,
    size,
    onSale: true,
    minProfit: Math.round(min * 100),
    prices: { 1: m1 * 100, 3: m3 * 100, 6: m6 * 100, 12: m12 * 100 },
  }));
  return { currency: "USD", fees: { percent: 5, fixed: 30, storage: 30 }, sizes: structuredClone(SIZES), regions: structuredClone(REGIONS), plans, offers: offers(), history: [] };
}

/** Every app we know about. Which ones can be ordered depends on their published templates. */
export const startingApps: Omit<CatalogApp, "available">[] = [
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
    minSize: "1gb",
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
    minSize: "1gb",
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
    minSize: "1gb",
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
    minSize: "1gb",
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
    minSize: "1gb",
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
    minSize: "4gb",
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
    minSize: "1gb",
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
    minSize: "4gb",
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
    minSize: "1gb",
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
    minSize: "2gb",
    fromPrice: 1300,
    currency: "USD",
  },
];
