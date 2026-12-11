import type { PricingTier, Provider, TierMapping } from "@vps/types";

/** A mapping counts when its provider is live and its region is open for orders. */
export function mappingOpen(m: TierMapping, providers: Provider[]) {
  const p = providers.find((x) => x.id === m.providerId);
  return p?.status === "live" && p.regions.some((rg) => rg.code === m.region && rg.enabled);
}

/** Price we would charge for one mapping: cost x (1 + markup), rounded up to a whole unit (minor units in, minor units out). */
export function mappingPrice(t: PricingTier, m: TierMapping) {
  return Math.ceil((m.cost * (1 + (t.markup[m.providerId] ?? 0) / 100)) / 100) * 100;
}

/**
 * Customer price for a tier (PLAN.md: provider price x markup, rounded up). One price everywhere, taken from the most
 * expensive open region so every region keeps at least the markup. 0 = no open region, so not orderable.
 */
export function tierPrice(t: PricingTier, providers: Provider[]): number {
  const prices = t.mappings.filter((m) => mappingOpen(m, providers)).map((m) => mappingPrice(t, m));
  return prices.length ? Math.max(...prices) : 0;
}

/** Lowest gross margin across open regions, percent of price (before payment fees, storage, bandwidth). */
export function tierMargin(t: PricingTier, providers: Provider[]): number | null {
  const price = tierPrice(t, providers);
  const costs = t.mappings.filter((m) => mappingOpen(m, providers)).map((m) => m.cost);
  if (!price || !costs.length) return null;
  return Math.round(((price - Math.max(...costs)) / price) * 1000) / 10;
}
