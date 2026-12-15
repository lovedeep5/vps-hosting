// The price rules, shared so the API (which picks the server) and the web (which previews profit) cannot disagree.
import type { Fees, Offer, PlanPricing, PricingConfig } from "./admin.ts";
import type { Months, OrderOptions, Size, SizeId, TierId } from "./instances.ts";
import type { Coupon, Quote } from "./orders.ts";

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

// ---- coupons, welcome credit and the total of an order ----------------------------------------------

/** What a coupon would take off `price` (never more than the price). */
export function couponDiscount(c: Pick<Coupon, "kind" | "value">, price: number): number {
  const off = c.kind === "percent" ? Math.floor((price * Math.min(c.value, 100)) / 100) : c.value;
  return Math.max(0, Math.min(off, price));
}

/** Where a coupon is being tried: the plan and who is asking. */
export interface CouponContext {
  now: number;
  tier: TierId;
  size: SizeId;
  months: Months;
  /** times this team already used the code */
  usedByTeam: number;
  /** the team has paid before */
  hasPaidBefore: boolean;
}

/** Why a coupon cannot be used here, in words for the customer; null = fine. */
export function couponProblem(c: Coupon, ctx: CouponContext): string | null {
  if (!c.enabled) return "That code is not active.";
  if (c.startsAt && ctx.now < Date.parse(c.startsAt)) return "That code is not active yet.";
  if (c.endsAt && ctx.now > Date.parse(c.endsAt)) return "That code has expired.";
  if (c.maxUses != null && c.uses >= c.maxUses) return "That code has been used up.";
  if (c.oncePerCustomer && ctx.usedByTeam > 0) return "You have already used that code.";
  if (c.newCustomersOnly && ctx.hasPaidBefore) return "That code is for new customers.";
  if (c.tiers?.length && !c.tiers.includes(ctx.tier)) return "That code does not apply to this tier.";
  if (c.sizes?.length && !c.sizes.includes(ctx.size)) return "That code does not apply to this plan.";
  if (c.periods?.length && !c.periods.includes(ctx.months)) return "That code does not apply to this billing period.";
  return null;
}

/** Short words for what a coupon gives, e.g. "20% off" or "$5.00 off". */
export function couponLabel(c: Pick<Coupon, "kind" | "value" | "applies" | "count">): string {
  const what = c.kind === "percent" ? `${c.value}% off` : `$${(c.value / 100).toFixed(2)} off`;
  const when = c.applies === "first" ? "the first payment" : c.applies === "every" ? "every payment" : `the first ${c.count ?? 1} payments`;
  return `${what} ${when}`;
}

export interface QuoteInputs {
  price: number;
  /** the coupon, already checked with couponProblem */
  coupon?: Coupon | null;
  couponError?: string;
  /** the credit, only if the plan is big enough and it has not expired */
  credit?: { amount: number } | null;
  creditNote?: string;
}

/**
 * The total: with both a coupon and credit, the customer gets whichever takes more off, unless the coupon allows
 * stacking. Never below zero.
 */
export function computeQuote(i: QuoteInputs): Quote {
  const off = i.coupon ? couponDiscount(i.coupon, i.price) : 0;
  const credit = i.credit ? Math.min(i.credit.amount, i.price) : 0;
  let couponUsed = off;
  let creditUsed = credit;
  let creditNote = i.creditNote;
  if (i.coupon && credit && !i.coupon.allowStacking) {
    if (off >= credit) {
      creditUsed = 0;
      creditNote = "Welcome credit is not combined with this code; the code gives you more.";
    } else {
      couponUsed = 0;
    }
  }
  creditUsed = Math.min(creditUsed, i.price - couponUsed);
  const q: Quote = { price: i.price, couponDiscount: couponUsed, creditUsed, total: i.price - couponUsed - creditUsed };
  if (i.coupon && couponUsed > 0) q.coupon = { code: i.coupon.code, label: couponLabel(i.coupon) };
  else if (i.coupon && credit) q.couponError = "Your welcome credit gives you more than that code, so it is used instead.";
  if (i.couponError) q.couponError = i.couponError;
  if (creditNote) q.creditNote = creditNote;
  return q;
}

/** `ms` plus whole months in UTC; the 31st becomes the last day of a shorter month. */
export function addMonths(ms: number, months: number): number {
  const d = new Date(ms);
  const first = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1);
  const last = new Date(Date.UTC(new Date(first).getUTCFullYear(), new Date(first).getUTCMonth() + 1, 0)).getUTCDate();
  return Date.UTC(new Date(first).getUTCFullYear(), new Date(first).getUTCMonth(), Math.min(d.getUTCDate(), last), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds());
}
