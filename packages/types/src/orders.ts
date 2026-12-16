// Ordering: coupons, welcome credit, quotes and the test checkout.
import type { Instance, Months, SizeId, TierId } from "./instances.ts";

/** What a coupon takes off. Percent is 1-100, fixed is minor units. */
export type CouponKind = "percent" | "fixed";
/** "first" = the first payment only, "count" = the first `count` payments, "every" = every renewal too. */
export type CouponApplies = "first" | "count" | "every";

export interface Coupon {
  id: string;
  /** upper case, what the customer types */
  code: string;
  kind: CouponKind;
  value: number;
  applies: CouponApplies;
  /** payments covered, when applies is "count" */
  count?: number;
  /** empty or missing = no limit on that */
  tiers?: TierId[];
  sizes?: SizeId[];
  periods?: Months[];
  /** ISO */
  startsAt?: string;
  endsAt?: string;
  maxUses?: number;
  oncePerCustomer: boolean;
  newCustomersOnly: boolean;
  /** may be used together with the welcome credit */
  allowStacking: boolean;
  enabled: boolean;
  /** how often it was used and what it took off in total, minor units */
  uses: number;
  discountGiven: number;
}

export type CouponInput = Omit<Coupon, "id" | "uses" | "discountGiven">;

/** Platform-wide welcome credit settings (Admin > Credit). */
export interface CreditSettings {
  enabled: boolean;
  /** minor units */
  amount: number;
  /** how long after signup it lasts */
  days: number;
  /** plans smaller than this get no credit */
  minMemoryGb: number;
}

/** A credit the signed-in person can still use. */
export interface CreditInfo {
  amount: number;
  /** ISO */
  expiresAt: string;
  kind: "welcome" | "granted";
  minMemoryGb: number;
}

/** What the order form asks for the total of. */
export interface QuoteRequest {
  appId: string;
  size: SizeId;
  tier: TierId;
  months: Months;
  coupon?: string;
}

export interface Quote {
  /** the plan price for the whole period, minor units */
  price: number;
  couponDiscount: number;
  creditUsed: number;
  /** what the card is charged; never below zero */
  total: number;
  coupon?: { code: string; label: string };
  /** why a typed coupon did not apply */
  couponError?: string;
  /** why the welcome credit is not used (too small a plan, already used...) */
  creditNote?: string;
}

/** `checkout`: go and pay at `url`. `done`: paid already (card on file or nothing to pay). */
export type CreateInstanceResult = { next: "checkout"; url: string; sessionId: string } | { next: "done"; instance: Instance };

/** What the test checkout page shows. */
export interface CheckoutSession {
  id: string;
  status: "open" | "paid" | "cancelled";
  appName: string;
  name: string;
  tier: TierId;
  size: SizeId;
  region: string;
  months: Months;
  quote: Quote;
  /** shown in red after a declined card */
  error?: string;
  /** set once paid */
  instanceId?: string;
}

export type TestCard = "works" | "declined" | "fails_at_renewal";

/** Fake payments only: make time and failures happen for your own team. */
export type TestControl = "renew" | "fail_charge" | "skip_week" | "expire_credit" | "fail_server";

export interface TestCardInput {
  card: TestCard;
  /** the same id twice looks like the same physical card ("once per card" test) */
  cardId?: string;
}
