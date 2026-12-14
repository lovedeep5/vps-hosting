// The price rules, shared so the API (which picks the server) and the web (which previews profit) cannot disagree.
import type { Fees, Offer, PlanPricing, PricingConfig } from "./admin.ts";
import type { Months, OrderOptions, Size } from "./instances.ts";

export const PERIODS: readonly Months[] = [1, 3, 6, 12];

/** What our usual discount gives for a longer period: 3 months about 5% off, 6 about 10%, a year 2 months free. */
export function suggestPrice(monthly: number, months: Months): number {
  if (months === 1) return monthly;
  const total = months === 12 ? monthly * 10 : monthly * months * (months === 3 ? 0.95 : 0.9);
  return Math.round(total / 100) * 100;
}

/** Profit per month in minor units: price less the server, the payment fee and backup storage. */
export function profitPerMonth(price: number, months: Months, cost: number, fees: Fees): number {
  const fee = (price * fees.percent) / 100 + fees.fixed;
  return Math.round((price - fee) / months - cost - fees.storage);
}

export const meets = (o: Offer, s: Size) => o.cpu >= s.cpu && o.memoryGb >= s.memoryGb && o.diskGb >= s.diskGb;

/**
 * The server to buy: the cheapest one that is switched on, in stock, big enough and leaves the plan's minimum
 * profit for this billing period. Null = sold out. Arm servers wait until apps declare Arm images.
 */
export function pickOffer(config: PricingConfig, plan: PlanPricing, region: string, months: Months): Offer | null {
  const size = config.sizes.find((s) => s.id === plan.size);
  if (!size) return null;
  const usable = config.offers.filter(
    (o) =>
      o.tier === plan.tier &&
      o.size === plan.size &&
      o.region === region &&
      o.enabled &&
      o.inStock &&
      o.arch === "x86" &&
      meets(o, size) &&
      profitPerMonth(plan.prices[months], months, o.cost, config.fees) >= plan.minProfit,
  );
  return usable.sort((a, b) => a.cost - b.cost || a.priority - b.priority)[0] ?? null;
}

/** What customers may see of the pricing: plans on sale, their prices and where they are in stock. */
export function orderOptions(config: PricingConfig, baseDomain: string): OrderOptions {
  const plans = config.plans
    .filter((p) => p.onSale)
    .map((p) => {
      const offered = config.regions.filter((r) => config.offers.some((o) => o.tier === p.tier && o.size === p.size && o.region === r.code && o.enabled));
      return {
        tier: p.tier,
        size: p.size,
        prices: { ...p.prices },
        locations: offered.map((r) => r.code),
        available: Object.fromEntries(
          PERIODS.map((m) => [m, offered.filter((r) => pickOffer(config, p, r.code, m)).map((r) => r.code)]),
        ) as Record<Months, string[]>,
      };
    })
    .filter((p) => p.locations.length > 0);
  return {
    currency: config.currency,
    baseDomain,
    sizes: config.sizes,
    regions: config.regions.filter((r) => plans.some((p) => p.locations.includes(r.code))),
    plans,
  };
}
