// Ordering with the test checkout: quotes, welcome credit, coupons, declined cards, duplicate events and who may do what.
// Needs Postgres and Redis, like console.test.ts.
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { after, before, test } from "node:test";
import { checkoutSessions, connect, coupons, credits, customers, eq, instances, invoices, organizations, runMigrations, settings, sqlTag, subscriptions, users } from "@vps/db";
import { computeQuote, couponDiscount } from "@vps/types/pricing";
import type { BillingDetails, Coupon, CouponInput, CheckoutSession, CreateInstanceResult, CreditInfo, Instance, Quote } from "@vps/types";
import { seedApps } from "../src/apps.ts";
import { seedDatabase } from "../src/catalog.ts";
import { buildServer } from "../src/server.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://vps:vps@localhost:55432/vps";
const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:56379";
const WEB = "http://localhost:3000";
const run = `${process.pid}${Date.now()}`;
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const { sql, db } = connect(DATABASE_URL, 2);
const app = buildServer({
  databaseUrl: DATABASE_URL,
  redisUrl: REDIS_URL,
  logger: false,
  webOrigins: [WEB],
  auth: { jwtKey: publicKey.export({ type: "spki", format: "pem" }).toString(), authorizedParties: [WEB] },
});

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
interface Who {
  user: string;
  org: string;
  role?: "admin" | "member";
  staff?: boolean;
}
function token(w: Who) {
  const now = Math.floor(Date.now() / 1000);
  const payload = { sub: w.user, sid: "sess", iss: "https://clerk.test", azp: WEB, iat: now - 5, nbf: now - 5, exp: now + 60, v: 2, o: { id: w.org, rol: w.role ?? "admin", slg: "t" }, metadata: { staff: !!w.staff } };
  const body = `${b64({ alg: "RS256", typ: "JWT", kid: "ins_test", cat: "cl_B7d4PD111AAA" })}.${b64(payload)}`;
  return `${body}.${sign("RSA-SHA256", Buffer.from(body), privateKey).toString("base64url")}`;
}
async function call<T = unknown>(w: Who, method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: unknown) {
  const res = await app.inject({ method, url, headers: { authorization: `Bearer ${token(w)}`, ...(payload ? { "content-type": "application/json" } : {}) }, payload: payload ? JSON.stringify(payload) : undefined });
  return { status: res.statusCode, body: (res.body ? JSON.parse(res.body) : null) as T };
}

let n = 0;
const fresh = (label: string, role: "admin" | "member" = "admin"): Who => ({ user: `user_${label}_${run}_${n}`, org: `org_${label}_${run}_${n++}`, role });
const name = () => `o${run.slice(-8)}${(n++).toString(36)}`;
const order = (over: Partial<{ appId: string; size: string; region: string; tier: string; months: number; coupon: string; name: string }> = {}) => ({
  appId: "uptime-kuma", size: "2gb", region: "us", tier: "standard", months: 1, name: name(), ...over,
});
const STAFF: Who = { user: `user_staff_${run}`, org: `org_staff_${run}`, staff: true };
const made: string[] = [];

async function pay(w: Who, sessionId: string, card = "works", extra: Record<string, unknown> = {}) {
  return call<{ ok?: boolean; instanceId?: string; error?: string }>(w, "POST", `/test-pay/sessions/${sessionId}/pay`, { card, ...extra });
}
async function checkout(w: Who, body = order()) {
  const r = await call<CreateInstanceResult & { error?: string }>(w, "POST", "/instances", body);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.next, "checkout");
  return (r.body as Extract<CreateInstanceResult, { next: "checkout" }>).sessionId;
}
/** Orders and pays, whether or not a checkout page is needed. Returns the payment status. */
async function buy(w: Who, body = order()) {
  const r = await call<CreateInstanceResult & { error?: string }>(w, "POST", "/instances", body);
  if (r.body.next === "done") return 200;
  if (r.body.next === "checkout") return (await pay(w, r.body.sessionId)).status;
  return r.status;
}
async function coupon(over: Partial<CouponInput> = {}) {
  const code = `T${run.slice(-6)}${(n++).toString(36)}`.toUpperCase();
  made.push(code);
  const input: CouponInput = { code, kind: "percent", value: 20, applies: "first", oncePerCustomer: false, newCustomersOnly: false, allowStacking: false, enabled: true, ...over };
  const r = await call<Coupon[] | { error: string }>(STAFF, "POST", "/admin/coupons", input);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return code;
}

before(async () => {
  await runMigrations(DATABASE_URL);
  await seedDatabase(db);
  await seedApps(db);
  await app.ready();
});

after(async () => {
  await sql`delete from coupon_redemptions where org_id like ${`org_%_${run}%`}`;
  await sql`delete from invoices where org_id like ${`org_%_${run}%`}`;
  await sql`delete from subscriptions where org_id like ${`org_%_${run}%`}`;
  await sql`delete from instance_jobs where instance_id in (select id from instances where org_id like ${`org_%_${run}%`})`;
  await sql`delete from instances where org_id like ${`org_%_${run}%`}`;
  await sql`delete from checkout_sessions where org_id like ${`org_%_${run}%`}`;
  await sql`delete from payment_events where org_id like ${`org_%_${run}%`}`;
  await sql`delete from customers where org_id like ${`org_%_${run}%`}`;
  await sql`delete from credits where user_id like ${`user_%_${run}%`}`;
  for (const code of made) await db.delete(coupons).where(eq(coupons.code, code));
  await sql`delete from users where id like ${`user_%_${run}%`}`;
  await sql`delete from organizations where id like ${`org_%_${run}%`}`;
  await app.close();
  await sql.end();
});

test("the total: bigger of coupon and credit, both only when stacking, never below zero", () => {
  const c = (over: Partial<Coupon>) => ({ id: "c", code: "X", kind: "percent", value: 20, applies: "first", oncePerCustomer: false, newCustomersOnly: false, allowStacking: false, enabled: true, uses: 0, discountGiven: 0, ...over }) as Coupon;
  assert.equal(couponDiscount({ kind: "percent", value: 20 }, 1200), 240);
  assert.equal(couponDiscount({ kind: "fixed", value: 5000 }, 1200), 1200); // never more than the price
  assert.equal(computeQuote({ price: 1900, credit: { amount: 500 } }).total, 1400);
  // 20% of 19 = 3.80 < 5 credit: credit wins
  const smaller = computeQuote({ price: 1900, coupon: c({}), credit: { amount: 500 } });
  assert.deepEqual([smaller.couponDiscount, smaller.creditUsed, smaller.total], [0, 500, 1400]);
  // 50% of 19 = 9.50 > 5: coupon wins
  const bigger = computeQuote({ price: 1900, coupon: c({ value: 50 }), credit: { amount: 500 } });
  assert.deepEqual([bigger.couponDiscount, bigger.creditUsed, bigger.total], [950, 0, 950]);
  const both = computeQuote({ price: 1900, coupon: c({ value: 50, allowStacking: true }), credit: { amount: 500 } });
  assert.deepEqual([both.couponDiscount, both.creditUsed, both.total], [950, 500, 450]);
  assert.equal(computeQuote({ price: 1000, coupon: c({ value: 100, allowStacking: true }), credit: { amount: 500 } }).total, 0);
});

test("welcome credit: $5 off 2 GB and up, nothing off 1 GB, shown with its expiry", async () => {
  const w = fresh("cr");
  const mine = await call<CreditInfo>(w, "GET", "/me/credit");
  assert.equal(mine.body.amount, 500);
  assert.equal(mine.body.kind, "welcome");
  assert.equal(mine.body.minMemoryGb, 2);
  const days = (Date.parse(mine.body.expiresAt) - Date.now()) / 86_400_000;
  assert.ok(days > 2.9 && days <= 3, `expires in ${days} days`);

  const two = await call<Quote>(w, "POST", "/order/quote", order({ size: "2gb" }));
  assert.deepEqual([two.body.price, two.body.creditUsed, two.body.total], [1200, 500, 700]);
  const one = await call<Quote>(w, "POST", "/order/quote", order({ size: "1gb" }));
  assert.deepEqual([one.body.price, one.body.creditUsed, one.body.total], [900, 0, 900]);
  assert.match(one.body.creditNote ?? "", /2 GB and up/);
});

test("welcome credit that has expired is not offered", async () => {
  const w = fresh("old");
  await call(w, "GET", "/billing/summary"); // creates the user row
  await db.update(users).set({ createdAt: new Date(Date.now() - 5 * 86_400_000) }).where(eq(users.id, w.user));
  assert.equal((await call(w, "GET", "/me/credit")).body, null);
  assert.equal((await call<Quote>(w, "POST", "/order/quote", order())).body.creditUsed, 0);
});

test("a declined card creates nothing and uses no credit or coupon; then a working card does", async () => {
  const w = fresh("dec");
  const code = await coupon({ value: 50, allowStacking: true });
  const s = await checkout(w, order({ size: "4gb", coupon: code }));
  const sess = await call<CheckoutSession>(w, "GET", `/test-pay/sessions/${s}`);
  assert.equal(sess.body.quote.price, 1500);
  assert.equal(sess.body.quote.total, 1500 - 750 - 500);

  const bad = await pay(w, s, "declined");
  assert.equal(bad.status, 402);
  assert.deepEqual((await call<Instance[]>(w, "GET", "/instances")).body, []);
  assert.equal((await call<CreditInfo>(w, "GET", "/me/credit")).body.amount, 500, "credit still there");
  assert.equal((await call<Coupon[]>(STAFF, "GET", "/admin/coupons")).body.find((c) => c.code === code)?.uses, 0);

  const ok = await pay(w, s, "works");
  assert.equal(ok.status, 200);
  const list = await call<Instance[]>(w, "GET", "/instances");
  assert.equal(list.body.length, 1);
  assert.equal(list.body[0].status, "ordered");
  assert.equal(list.body[0].tier, "standard");
  assert.equal(list.body[0].monthlyPrice, 1500);
  assert.equal((await call(w, "GET", "/me/credit")).body, null, "credit used up");
  const used = (await call<Coupon[]>(STAFF, "GET", "/admin/coupons")).body.find((c) => c.code === code)!;
  assert.deepEqual([used.uses, used.discountGiven], [1, 750]);

  const bill = await call<BillingDetails>(w, "GET", "/billing");
  assert.equal(bill.body.invoices.length, 1);
  assert.equal(bill.body.invoices[0].amount, 250);
  assert.equal(bill.body.invoices[0].discount, 1250);
  assert.equal(bill.body.paymentMethod?.last4, "4242");
  assert.equal(bill.body.lines[0].periodPrice, 1500);
  const summary = await call<{ monthlyTotal: number }>(w, "GET", "/billing/summary");
  assert.equal(summary.body.monthlyTotal, 1500);
});

test("the same payment event twice makes one instance, one invoice", async () => {
  const w = fresh("dup");
  const s = await checkout(w, order({ size: "1gb" }));
  const first = await pay(w, s, "works", { eventId: `evt_same_${run}` });
  const second = await pay(w, s, "works", { eventId: `evt_same_${run}` });
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(second.body.instanceId, first.body.instanceId);
  assert.equal((await call<Instance[]>(w, "GET", "/instances")).body.length, 1);
  assert.equal((await call<BillingDetails>(w, "GET", "/billing")).body.invoices.length, 1);
  // a different event for a checkout that is already paid does not order again either
  assert.equal((await pay(w, s)).body.instanceId, first.body.instanceId);
  assert.equal((await call<Instance[]>(w, "GET", "/instances")).body.length, 1);
});

test("a paid order shows its setup steps at once, only to its own team", async () => {
  const w = fresh("job");
  await pay(w, await checkout(w, order({ appId: "uptime-kuma" })));
  const i = (await call<Instance[]>(w, "GET", "/instances")).body[0];
  assert.equal(i.status, "ordered");
  assert.equal(i.activeJob?.kind, "provision");
  const job = await call<{ status: string; instanceId: string; steps: { label: string; state: string }[] }>(w, "GET", `/jobs/${i.activeJob!.id}`);
  assert.equal(job.body.status, "running");
  assert.equal(job.body.instanceId, i.id);
  assert.equal(job.body.steps[0].state, "done");
  assert.equal(job.body.steps[3].label, "Deploying Uptime Kuma");
  assert.equal((await call(fresh("jobother"), "GET", `/jobs/${i.activeJob!.id}`)).status, 404);
});

test("with a card on file the next order is placed without a checkout, at full price", async () => {
  const w = fresh("file");
  await pay(w, await checkout(w, order({ size: "2gb" })));
  const r = await call<CreateInstanceResult>(w, "POST", "/instances", order({ size: "2gb" }));
  assert.equal(r.status, 200);
  assert.equal(r.body.next, "done");
  const bill = await call<BillingDetails>(w, "GET", "/billing");
  assert.deepEqual(bill.body.invoices.map((i) => i.amount).sort((p, q) => p - q), [700, 1200]);
});

test("the welcome credit is used once per card, not twice by two people", async () => {
  const a = fresh("cardA"), b = fresh("cardB");
  const cardId = `same_${run}`;
  assert.equal((await pay(a, await checkout(a), "works", { cardId })).status, 200);
  const sb = await checkout(b);
  const blocked = await pay(b, sb, "works", { cardId });
  assert.equal(blocked.status, 402);
  assert.match(blocked.body.error ?? "", /already been used for a welcome credit/);
  assert.equal((await call<Instance[]>(b, "GET", "/instances")).body.length, 0);
  assert.equal((await call<CreditInfo>(b, "GET", "/me/credit")).body.amount, 500);
  // a different card works and uses the credit
  assert.equal((await pay(b, sb, "works", { cardId: `other_${run}` })).status, 200);
  assert.equal((await call(b, "GET", "/me/credit")).body, null);
});

test("coupon limits: tier, plan, period, dates, total uses, once per customer, new customers only, off", async () => {
  const w = fresh("lim");
  const q = (code: string, over = {}) => call<Quote>(w, "POST", "/order/quote", order({ coupon: code, size: "4gb", ...over }));

  assert.equal((await q("NOPE")).body.couponError, "That code does not exist.");
  const tier = await coupon({ tiers: ["premium"] });
  assert.match((await q(tier)).body.couponError ?? "", /tier/);
  assert.equal((await q(tier, { tier: "premium", region: "in" })).body.coupon?.code, tier);
  const plan = await coupon({ sizes: ["8gb"] });
  assert.match((await q(plan)).body.couponError ?? "", /plan/);
  const period = await coupon({ periods: [12] });
  assert.match((await q(period)).body.couponError ?? "", /period/);
  assert.equal((await q(period, { months: 12 })).body.coupon?.code, period);
  assert.match((await q(await coupon({ endsAt: new Date(Date.now() - 1000).toISOString() }))).body.couponError ?? "", /expired/);
  assert.match((await q(await coupon({ startsAt: new Date(Date.now() + 86_400_000).toISOString() }))).body.couponError ?? "", /not active yet/);
  assert.match((await q(await coupon({ enabled: false }))).body.couponError ?? "", /not active/);

  // total uses and once per customer
  const one = await coupon({ maxUses: 1, oncePerCustomer: true, value: 60 });
  const x = fresh("limx"), y = fresh("limy");
  assert.equal(await buy(x, order({ size: "4gb", coupon: one })), 200);
  assert.match((await call<Quote>(y, "POST", "/order/quote", order({ coupon: one, size: "4gb" }))).body.couponError ?? "", /used up/);
  assert.match((await call<Quote>(x, "POST", "/order/quote", order({ coupon: one, size: "4gb" }))).body.couponError ?? "", /used up/);
  const once = await coupon({ oncePerCustomer: true, value: 60 });
  assert.equal(await buy(x, order({ size: "4gb", coupon: once })), 200);
  assert.match((await call<Quote>(x, "POST", "/order/quote", order({ coupon: once, size: "4gb" }))).body.couponError ?? "", /already used/);

  // new customers only: x has paid before, w has not
  const fresh_ = await coupon({ newCustomersOnly: true, value: 60 });
  assert.match((await call<Quote>(x, "POST", "/order/quote", order({ coupon: fresh_, size: "4gb" }))).body.couponError ?? "", /new customers/);
  assert.equal((await q(fresh_)).body.coupon?.code, fresh_);
});

test("a coupon used up while someone is on the payment page cannot be spent twice", async () => {
  const code = await coupon({ maxUses: 1, value: 60 });
  const a = fresh("racea"), b = fresh("raceb");
  const sa = await checkout(a, order({ size: "4gb", coupon: code }));
  const sb = await checkout(b, order({ size: "4gb", coupon: code }));
  assert.equal((await pay(a, sa)).status, 200);
  const late = await pay(b, sb);
  assert.equal(late.status, 402);
  assert.match(late.body.error ?? "", /used up/);
  assert.equal((await call<Instance[]>(b, "GET", "/instances")).body.length, 0);
});

test("names are unique across the platform; sold-out and unknown choices are refused", async () => {
  const a = fresh("nm1"), b = fresh("nm2");
  const nm = name();
  await pay(a, await checkout(a, order({ name: nm })));
  const taken = await call(b, "POST", "/instances", order({ name: nm }));
  assert.equal(taken.status, 409);
  assert.equal((await call(b, "POST", "/instances", order({ name: "Bad Name!" }))).status, 400);
  assert.equal((await call(b, "POST", "/instances", order({ appId: "n8n" }))).status, 400); // licence pending
  assert.equal((await call(b, "POST", "/instances", order({ appId: "nextcloud", size: "2gb" }))).status, 400); // needs 4 GB
  assert.equal((await call(b, "POST", "/instances", order({ tier: "standard", region: "sg" }))).status, 409); // not sold there
  assert.equal((await call(b, "POST", "/instances", order({ months: 2 }))).status, 400);
  // deleting frees the name
  const mine = (await call<Instance[]>(a, "GET", "/instances")).body[0];
  assert.equal((await call(a, "DELETE", `/instances/${mine.id}`)).status, 200);
  assert.equal((await call<CreateInstanceResult>(b, "POST", "/instances", order({ name: nm }))).status, 200);
});

test("members cannot order or open billing; one team never sees another's instances", async () => {
  const a = fresh("iso1");
  await pay(a, await checkout(a));
  const mine = (await call<Instance[]>(a, "GET", "/instances")).body[0];

  const member: Who = { user: `user_mem_${run}_${n}`, org: a.org, role: "member" };
  assert.equal((await call(member, "GET", "/instances")).body && (await call<Instance[]>(member, "GET", "/instances")).body.length, 1); // members see
  assert.equal((await call(member, "POST", "/instances", order())).status, 403);
  assert.equal((await call(member, "GET", "/billing")).status, 403);
  assert.equal((await call(member, "POST", `/instances/${mine.id}/cancel`)).status, 403);
  assert.equal((await call(member, "GET", "/billing/summary")).status, 200);

  const other = fresh("iso2");
  assert.deepEqual((await call(other, "GET", "/instances")).body, []);
  assert.equal((await call(other, "GET", `/instances/${mine.id}`)).status, 404);
  assert.equal((await call(other, "DELETE", `/instances/${mine.id}`)).status, 404);
  assert.equal((await call(other, "POST", `/instances/${mine.id}/cancel`)).status, 404);
  assert.equal((await call(other, "GET", `/test-pay/sessions/anything`)).status, 404);
  const c = fresh("iso3");
  const s = await checkout(c);
  assert.equal((await call(other, "GET", `/test-pay/sessions/${s}`)).status, 404);
  assert.equal((await pay(other, s)).status, 404);
});

test("cancel keeps the server to the end of the paid period; resume undoes it", async () => {
  const w = fresh("can");
  await pay(w, await checkout(w, order({ months: 3 })));
  const i = (await call<Instance[]>(w, "GET", "/instances")).body[0];
  const bill = await call<BillingDetails>(w, "GET", "/billing");
  const renews = bill.body.lines[0].renewsAt;
  const months = (Date.parse(renews) - Date.now()) / 86_400_000;
  assert.ok(months > 88 && months < 93, `renews in ${months} days`);

  const cancelled = await call<Instance>(w, "POST", `/instances/${i.id}/cancel`);
  assert.equal(cancelled.body.cancelAt?.slice(0, 10), renews);
  assert.equal(cancelled.body.status, "ordered");
  assert.equal((await call<BillingDetails>(w, "GET", "/billing")).body.lines[0].cancelAt, renews);
  const back = await call<Instance>(w, "POST", `/instances/${i.id}/resume`);
  assert.equal(back.body.cancelAt, undefined);
});

test("staff manage coupons and credit; customers cannot", async () => {
  const w = fresh("adm");
  assert.equal((await call(w, "GET", "/admin/coupons")).status, 403);
  assert.equal((await call(w, "PUT", "/admin/credit", { enabled: true, amount: 100, days: 1, minMemoryGb: 1 })).status, 403);
  assert.equal((await call(w, "POST", "/admin/credit/grant", { email: "x@y.z", amount: 100, days: 1 })).status, 403);

  const bad = await call(STAFF, "POST", "/admin/coupons", { code: "x", kind: "percent", value: 500 });
  assert.equal(bad.status, 400);
  const code = await coupon();
  assert.equal((await call(STAFF, "POST", "/admin/coupons", { code, kind: "percent", value: 10, applies: "first", oncePerCustomer: false, newCustomersOnly: false, allowStacking: false, enabled: true })).status, 409);

  const before_ = (await call<{ enabled: boolean; amount: number; days: number; minMemoryGb: number }>(STAFF, "GET", "/admin/credit")).body;
  try {
    assert.equal((await call(STAFF, "PUT", "/admin/credit", { enabled: false, amount: 500, days: 3, minMemoryGb: 2 })).status, 200);
    const off = fresh("nocr");
    assert.equal((await call(off, "GET", "/me/credit")).body, null);
    // a granted credit works on any plan, even 1 GB
    await db.update(users).set({ email: `${off.user}@example.test` }).where(eq(users.id, off.user));
    const g = await call(STAFF, "POST", "/admin/credit/grant", { email: `${off.user}@example.test`.toUpperCase(), amount: 300, days: 2 });
    assert.equal(g.status, 200);
    assert.equal((await call<CreditInfo>(off, "GET", "/me/credit")).body.kind, "granted");
    assert.equal((await call<Quote>(off, "POST", "/order/quote", order({ size: "1gb" }))).body.creditUsed, 300);
    assert.equal((await call(STAFF, "POST", "/admin/credit/grant", { email: "nobody@example.test", amount: 100, days: 1 })).status, 404);
  } finally {
    await call(STAFF, "PUT", "/admin/credit", before_);
  }
});
