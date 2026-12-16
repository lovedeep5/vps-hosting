// Mock ordering: quotes, welcome credit, coupons and the test checkout. Same rules as the API
// (shared from @vps/types/pricing), kept in memory for the browser session. Only api/ imports this.
import { computeQuote, couponProblem } from "@vps/types/pricing";
import type {
  CheckoutSession,
  Coupon,
  CouponInput,
  CreateInstanceInput,
  CreateInstanceResult,
  CreditInfo,
  CreditSettings,
  OrderOptions,
  Quote,
  QuoteRequest,
  TestCardInput,
} from "@vps/types";
import { mockCatalog } from "./data";
import * as db from "./db";
import { customerApps, orderable } from "./templates";

const DAY = 86_400_000;

interface MockCredit {
  id: string;
  kind: "welcome" | "granted";
  amount: number;
  expiresAt: number;
  used: boolean;
}
interface MockSession {
  id: string;
  input: CreateInstanceInput;
  quote: Quote;
  couponId: string | null;
  creditId: string | null;
  status: CheckoutSession["status"];
  error?: string;
  instanceId?: string;
}
interface Sales {
  coupons: Coupon[];
  settings: CreditSettings;
  credits: MockCredit[];
  /** fingerprints of cards that already paid with a welcome credit */
  welcomeCards: Set<string>;
  teamUses: Record<string, number>;
  card: { brand: string; last4: string; fingerprint: string } | null;
  paidBefore: boolean;
  cardFails: boolean;
  failServer: boolean;
  sessions: Record<string, MockSession>;
  seq: number;
}

let state: Sales | null = null;

function sales(now: number): Sales {
  if (state) return state;
  const base = { oncePerCustomer: false, newCustomersOnly: false, allowStacking: false, enabled: true, uses: 0, discountGiven: 0 };
  state = {
    coupons: [
      { ...base, id: "cpn_1", code: "LAUNCH50", kind: "percent", value: 50, applies: "first", maxUses: 100, uses: 12, discountGiven: 14400 },
      { ...base, id: "cpn_2", code: "FRIENDS10", kind: "percent", value: 10, applies: "every", allowStacking: true, uses: 31, discountGiven: 52300 },
      { ...base, id: "cpn_3", code: "SPRING", kind: "fixed", value: 1000, applies: "count", count: 3, tiers: ["standard"], newCustomersOnly: true, endsAt: new Date(now - 10 * DAY).toISOString(), uses: 8, discountGiven: 8000 },
    ],
    settings: { enabled: true, amount: 500, days: 3, minMemoryGb: 2 },
    // signed up five hours ago, so the welcome credit has a little under three days left
    credits: [{ id: "crd_1", kind: "welcome", amount: 500, expiresAt: now - 5 * 3_600_000 + 3 * DAY, used: false }],
    welcomeCards: new Set(),
    teamUses: {},
    card: null,
    paidBefore: false,
    cardFails: false,
    failServer: false,
    sessions: {},
    seq: 1,
  };
  return state;
}

const mem = (options: OrderOptions, id: string) => options.sizes.find((s) => s.id === id)?.memoryGb ?? 0;

function usable(s: Sales, now: number) {
  return s.credits.filter((c) => !c.used && c.expiresAt > now).sort((a, b) => a.expiresAt - b.expiresAt)[0];
}

export function myCredit(now: number): CreditInfo | null {
  const s = sales(now);
  const c = usable(s, now);
  return c ? { amount: c.amount, expiresAt: new Date(c.expiresAt).toISOString(), kind: c.kind, minMemoryGb: c.kind === "welcome" ? s.settings.minMemoryGb : 1 } : null;
}

export function quote(now: number, req: QuoteRequest, options: OrderOptions): { quote: Quote; couponId: string | null; creditId: string | null } {
  const s = sales(now);
  const plan = options.plans.find((p) => p.tier === req.tier && p.size === req.size);
  if (!plan) throw new Error("That plan is not on sale.");
  let coupon: Coupon | null = null;
  let couponError: string | undefined;
  const code = (req.coupon ?? "").trim().toUpperCase();
  if (code) {
    const c = s.coupons.find((x) => x.code === code);
    if (!c) couponError = "That code does not exist.";
    else {
      couponError = couponProblem(c, { now, tier: req.tier, size: req.size, months: req.months, usedByTeam: s.teamUses[c.id] ?? 0, hasPaidBefore: s.paidBefore }) ?? undefined;
      if (!couponError) coupon = c;
    }
  }
  const credit = usable(s, now);
  let creditNote: string | undefined;
  let use: { amount: number } | null = credit ?? null;
  const min = credit ? (credit.kind === "welcome" ? s.settings.minMemoryGb : 1) : 0;
  if (credit && mem(options, req.size) < min) {
    use = null;
    creditNote = `Welcome credit is for plans of ${min} GB and up.`;
  }
  const q = computeQuote({ price: plan.prices[req.months], coupon, couponError, credit: use, creditNote });
  return { quote: q, couponId: q.couponDiscount > 0 && coupon ? coupon.id : null, creditId: q.creditUsed > 0 && credit ? credit.id : null };
}

/** Starts an order: pays at once when a card is on file or nothing is due, else opens a test checkout. */
export function placeOrder(now: number, input: CreateInstanceInput, options: OrderOptions): CreateInstanceResult {
  const s = sales(now);
  const name = input.name.trim().toLowerCase();
  const app = mockCatalog.find((a) => a.id === input.appId) ?? customerApps(now).find((a) => a.id === input.appId);
  if (!app || !orderable(now, app.id)) throw new Error("That app is not available.");
  if (!/^[a-z][a-z0-9-]{1,30}[a-z0-9]$/.test(name)) throw new Error("Use 3-32 lowercase letters, numbers and dashes.");
  if (db.getDb(now).instances.some((i) => i.name === name)) throw new Error(`The name ${name} is taken. Pick another.`);
  const plan = options.plans.find((p) => p.tier === input.tier && p.size === input.size);
  if (!plan || !plan.available[input.months].includes(input.region)) throw new Error("That plan is sold out there. Pick another location or period.");
  const q = quote(now, input, options);
  const id = `cs_mock_${s.seq++}`;
  s.sessions[id] = { id, input: { ...input, name }, quote: q.quote, couponId: q.couponId, creditId: q.creditId, status: "open" };
  if (s.card || q.quote.total === 0) {
    const instance = complete(now, s, s.sessions[id], s.card ?? null, options);
    return { next: "done", instance };
  }
  return { next: "checkout", url: `/dashboard/checkout/${id}`, sessionId: id };
}

function complete(now: number, s: Sales, sess: MockSession, card: Sales["card"], options: OrderOptions) {
  if (sess.creditId) {
    const c = s.credits.find((x) => x.id === sess.creditId)!;
    if (c.kind === "welcome" && card && s.welcomeCards.has(card.fingerprint)) {
      throw new Error("This card has already been used for a welcome credit. Use a different card.");
    }
  }
  const instance = db.createInstance(db.getDb(now), now, sess.input, options);
  if (sess.creditId) {
    const c = s.credits.find((x) => x.id === sess.creditId)!;
    c.used = true;
    if (c.kind === "welcome" && card) s.welcomeCards.add(card.fingerprint);
  }
  const cp = s.coupons.find((x) => x.id === sess.couponId);
  if (cp && sess.quote.couponDiscount > 0) {
    cp.uses += 1;
    cp.discountGiven += sess.quote.couponDiscount;
    s.teamUses[cp.id] = (s.teamUses[cp.id] ?? 0) + 1;
  }
  if (card) {
    s.card = card;
    s.cardFails = card.last4 === "0341";
  }
  if (s.failServer) {
    s.failServer = false;
    db.failProvision(db.getDb(now), instance.id);
  }
  s.paidBefore = true;
  sess.status = "paid";
  sess.instanceId = instance.id;
  sess.error = undefined;
  return instance;
}

function view(sess: MockSession): CheckoutSession {
  const app = mockCatalog.find((a) => a.id === sess.input.appId);
  return {
    id: sess.id,
    status: sess.status,
    appName: app?.name ?? sess.input.appId,
    name: sess.input.name,
    tier: sess.input.tier,
    size: sess.input.size,
    region: sess.input.region,
    months: sess.input.months,
    quote: sess.quote,
    error: sess.error,
    instanceId: sess.instanceId,
  };
}

function find(now: number, id: string) {
  const sess = sales(now).sessions[id];
  if (!sess) throw new db.NotFound("That checkout does not exist.");
  return sess;
}

export const session = (now: number, id: string): CheckoutSession => view(find(now, id));

export function pay(now: number, id: string, input: TestCardInput, options: OrderOptions): { instanceId: string } {
  const s = sales(now);
  const sess = find(now, id);
  if (sess.status === "paid") return { instanceId: sess.instanceId! };
  if (sess.status === "cancelled") throw new Error("This checkout was cancelled.");
  if (input.card === "declined") {
    sess.error = "Your card was declined.";
    throw new Error(sess.error);
  }
  const fingerprint = input.cardId?.trim() ? `fp_${input.cardId.trim()}` : `fp_${s.seq++}_${now}`;
  try {
    const instance = complete(now, s, sess, input.card === "works" ? { brand: "Visa", last4: "4242", fingerprint } : { brand: "Visa", last4: "0341", fingerprint }, options);
    return { instanceId: instance.id };
  } catch (e) {
    sess.error = e instanceof Error ? e.message : "The payment did not go through.";
    throw e;
  }
}

export function cancelCheckout(now: number, id: string) {
  const sess = find(now, id);
  if (sess.status === "open") sess.status = "cancelled";
}

// ---- card and test controls ----------------------------------------------------------------

export function saveCard(now: number, input: TestCardInput) {
  if (input.card === "declined") throw new Error("Your card was declined.");
  const s = sales(now);
  s.card = { brand: "Visa", last4: input.card === "works" ? "4242" : "0341", fingerprint: input.cardId?.trim() ? `fp_${input.cardId.trim()}` : `fp_${s.seq++}_${now}` };
  s.cardFails = input.card === "fails_at_renewal";
}
export const failNextCharge = (now: number) => void (sales(now).cardFails = true);
export const chargeFails = (now: number) => sales(now).cardFails;
export const failNextServer = (now: number) => void (sales(now).failServer = true);
export function expireCredit(now: number) {
  for (const c of sales(now).credits) if (!c.used) c.expiresAt = now;
}

// ---- staff: coupons and credit -------------------------------------------------------------

export const listCoupons = (now: number): Coupon[] => sales(now).coupons;

function check(c: CouponInput) {
  if (!/^[A-Za-z0-9_-]{3,32}$/.test(c.code.trim())) throw new Error("The code is 3 to 32 letters, numbers, dashes or underscores.");
  if (c.kind === "percent" ? !(c.value >= 1 && c.value <= 100) : !(c.value >= 1)) throw new Error(c.kind === "percent" ? "A percent is 1 to 100." : "The amount must be more than zero.");
  if (c.applies === "count" && !(c.count && c.count >= 1)) throw new Error("Say how many payments it covers.");
  if (c.startsAt && c.endsAt && Date.parse(c.startsAt) >= Date.parse(c.endsAt)) throw new Error("The end date must be after the start date.");
}

export function saveCoupon(now: number, id: string | null, input: CouponInput): Coupon[] {
  const s = sales(now);
  check(input);
  const code = input.code.trim().toUpperCase();
  if (s.coupons.some((c) => c.code === code && c.id !== id)) throw new Error("That code already exists.");
  const clean = { ...input, code, count: input.applies === "count" ? input.count : undefined };
  if (id) {
    const c = s.coupons.find((x) => x.id === id);
    if (!c) throw new Error("That coupon does not exist.");
    Object.assign(c, clean);
  } else {
    s.coupons.unshift({ ...clean, id: `cpn_${s.seq++}_new`, uses: 0, discountGiven: 0 });
  }
  return s.coupons;
}

export const creditSettings = (now: number): CreditSettings => sales(now).settings;

export function saveCreditSettings(now: number, c: CreditSettings): CreditSettings {
  if (!(c.amount >= 0) || !(c.days >= 1) || !(c.minMemoryGb >= 1)) throw new Error("Check the credit settings.");
  sales(now).settings = { ...c };
  return sales(now).settings;
}

export function grantCredit(now: number, email: string, amount: number, days: number) {
  const s = sales(now);
  if (!email.includes("@") || !(amount > 0) || !(days >= 1)) throw new Error("Give an email, an amount and a number of days.");
  if (/nobody/i.test(email)) throw new Error("No customer has that email.");
  s.credits.push({ id: `crd_${s.seq++}`, kind: "granted", amount, expiresAt: now + days * DAY, used: false });
}
