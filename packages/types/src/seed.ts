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
