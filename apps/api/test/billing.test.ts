// What happens after the order: renewal, failed payment, pause, cancel, and orders we could not deliver.
// Needs Postgres and Redis, like orders.test.ts.
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { after, before, test } from "node:test";
import { connect, coupons, eq, instances, runBilling, runMigrations, servers, users } from "@vps/db";
import { addMonths } from "@vps/types/pricing";
import type { BillingDetails, Coupon, CouponInput, CreateInstanceResult, CreditInfo, Instance, Job } from "@vps/types";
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
const name = () => `b${run.slice(-8)}${(n++).toString(36)}`;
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
  const mine = `org_%_${run}%`;
  await sql`delete from coupon_redemptions where org_id like ${mine}`;
  await sql`delete from invoices where org_id like ${mine}`;
  await sql`delete from subscriptions where org_id like ${mine}`;
  await sql`delete from instance_jobs where instance_id in (select id from instances where org_id like ${mine})`;
  await sql`delete from outbox where payload->>'instanceId' in (select id from instances where org_id like ${mine})`;
  await sql`delete from servers where instance_id in (select id from instances where org_id like ${mine})`;
  await sql`delete from instances where org_id like ${mine}`;
  await sql`delete from checkout_sessions where org_id like ${mine}`;
  await sql`delete from payment_events where org_id like ${mine}`;
  await sql`delete from customers where org_id like ${mine}`;
  await sql`delete from credits where user_id like ${`user_%_${run}%`}`;
  for (const code of made) await db.delete(coupons).where(eq(coupons.code, code));
  await sql`delete from users where id like ${`user_%_${run}%`}`;
  await sql`delete from organizations where id like ${mine}`;
  await app.close();
  await sql.end();
});

/** Orders, pays, and pretends the server is up (no worker runs here). */
async function running(w: Who, body = order()) {
  const r = await call<CreateInstanceResult>(w, "POST", "/instances", body);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let id: string;
  if (r.body.next === "checkout") {
    const paid = await pay(w, r.body.sessionId);
    assert.equal(paid.status, 200, JSON.stringify(paid.body));
    id = paid.body.instanceId!;
  } else id = r.body.instance.id;
  await db.update(instances).set({ status: "running" }).where(eq(instances.id, id));
  return id;
}
const billing = async (w: Who) => (await call<BillingDetails>(w, "GET", "/billing")).body;
const get = async (w: Who, id: string) => (await call<Instance>(w, "GET", `/instances/${id}`)).body;
const control = (w: Who, action: string) => call<{ ok?: boolean; error?: string }>(w, "POST", "/test-pay/controls", { action });
const card = (w: Who, kind = "works") => call<{ error?: string }>(w, "POST", "/test-pay/card", { card: kind });
const DAY = 86_400_000;
const later = (w: Who, days: number) => runBilling(db, Date.now() + days * DAY, w.org);
const power = async (id: string) => (await db.select().from(instances).where(eq(instances.id, id)))[0].power;
const rowOf = async (id: string) => (await db.select().from(instances).where(eq(instances.id, id)))[0];

test("a due subscription renews once, at the price agreed, for one more period", async () => {
  const w = fresh("ren");
  await running(w, order({ size: "2gb", months: 3 }));
  const first = (await billing(w)).lines[0];
  await later(w, 80);
  assert.equal((await billing(w)).invoices.length, 1, "not due yet");
  await later(w, 95);
  await later(w, 95);
  const after_ = await billing(w);
  assert.equal(after_.invoices.length, 2, "renewed once, however often it runs");
  assert.deepEqual(after_.invoices.map((i) => i.amount).sort((a, b) => a - b), [2900, 3400]); // the first had the $5 credit
  assert.equal(after_.lines[0].renewsAt, new Date(addMonths(Date.parse(first.renewsAt), 3)).toISOString().slice(0, 10));
});

test("coupons for several or all payments are taken off renewals without counting as new uses", async () => {
  const two = await coupon({ applies: "count", count: 2, value: 50 });
  const w = fresh("cpn");
  await running(w, order({ size: "4gb", coupon: two }));
  assert.equal((await control(w, "renew")).status, 200);
  await control(w, "renew");
  const paid = (await billing(w)).invoices.map((i) => i.amount).sort((a, b) => a - b);
  assert.deepEqual(paid, [750, 750, 1500]);
  const used = (await call<Coupon[]>(STAFF, "GET", "/admin/coupons")).body.find((c) => c.code === two)!;
  assert.deepEqual([used.uses, used.discountGiven], [1, 1500]);
});

test("a failed renewal goes past due, pauses after a week, and a working card brings it back", async () => {
  const w = fresh("due");
  const id = await running(w, order({ size: "2gb" }));
  assert.equal((await control(w, "fail_charge")).status, 200);
  await control(w, "renew");
  let bill = await billing(w);
  assert.equal(bill.state, "past_due");
  assert.equal(bill.pastDue?.amount, 1200);
  assert.match(bill.pastDue?.reason ?? "", /declined/);
  assert.equal((await get(w, id)).status, "running", "still up during the retries");

  assert.equal((await card(w, "declined")).status, 402);
  assert.equal((await billing(w)).state, "past_due");

  await control(w, "skip_week");
  bill = await billing(w);
  assert.equal(bill.state, "suspended");
  const paused = await get(w, id);
  assert.deepEqual([paused.status, paused.suspendedReason], ["suspended", "payment"]);
  assert.equal(await power(id), "off", "the server is told to stop the app");

  assert.equal((await card(w)).status, 200);
  bill = await billing(w);
  assert.equal(bill.state, "ok");
  assert.equal(bill.invoices.filter((i) => i.status === "paid").length, 2);
  assert.equal((await get(w, id)).status, "running");
  assert.equal(await power(id), "on", "and to start it again");
  const days = (Date.parse(bill.lines[0].renewsAt) - Date.now()) / DAY;
  assert.ok(days > 27, "a fresh period starts when it is paid after a pause");
});

test("an automatic retry collects when the card works again", async () => {
  const w = fresh("retry");
  await running(w);
  await control(w, "fail_charge");
  await control(w, "renew");
  await later(w, 1.1);
  assert.equal((await billing(w)).state, "past_due");
  await sql`update customers set card_fails_at_renewal = false where org_id = ${w.org}`;
  await later(w, 2); // the second retry is on day 3
  assert.equal((await billing(w)).state, "past_due");
  await later(w, 3.1);
  assert.equal((await billing(w)).state, "ok");
});

test("cancelling keeps it to the end of the paid period, then stops it, and deletes the data 30 days later", async () => {
  const w = fresh("end");
  const nm = name();
  const id = await running(w, order({ name: nm }));
  await call(w, "POST", `/instances/${id}/cancel`);
  await later(w, 20);
  assert.equal((await get(w, id)).status, "running");
  await later(w, 32);
  assert.equal((await get(w, id)).status, "stopped");
  assert.equal((await billing(w)).invoices.length, 1, "not charged again");
  assert.deepEqual((await billing(w)).lines, []);
  assert.equal((await call(w, "POST", `/instances/${id}/resume`)).status, 409);
  await later(w, 55);
  assert.equal((await get(w, id)).status, "stopped", "data still kept");
  await later(w, 63);
  assert.equal((await rowOf(id)).status, "deleted");
  assert.equal((await call(w, "POST", "/instances", order({ name: nm }))).status, 200, "the name is free again");
});

test("cancelling while a payment is failing stops it at once and drops the unpaid invoice", async () => {
  const w = fresh("cdue");
  const id = await running(w);
  await control(w, "fail_charge");
  await control(w, "renew");
  await call(w, "POST", `/instances/${id}/cancel`);
  assert.equal((await get(w, id)).status, "stopped");
  const bill = await billing(w);
  assert.equal(bill.state, "ok");
  assert.equal(bill.invoices.length, 1);
});

test("an order we could not deliver can move to another location", async () => {
  const w = fresh("move");
  const id = await running(w, order({ size: "2gb" }));
  assert.equal((await call(w, "POST", `/instances/${id}/retry`, { region: "eu" })).status, 409, "only a failed one");
  assert.equal((await call(w, "POST", `/instances/${id}/refund`)).status, 409);
  await db.update(instances).set({ status: "failed" }).where(eq(instances.id, id));
  assert.equal((await call(w, "POST", `/instances/${id}/retry`, { region: "mars" })).status, 409);
  assert.equal((await call(w, "DELETE", `/instances/${id}`)).status, 409, "deleting would keep the money");
  assert.equal((await call(w, "POST", `/instances/${id}/cancel`)).status, 409);
  await later(w, 40);
  assert.equal((await billing(w)).invoices.length, 1, "not renewed while it was never delivered");
  const moved = await call<Instance>(w, "POST", `/instances/${id}/retry`, { region: "eu" });
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  assert.deepEqual([moved.body.region.code, moved.body.status, moved.body.activeJob?.kind], ["eu", "ordered", "provision"]);
});

test("a refund gives the money, the credit and the coupon use back", async () => {
  const code = await coupon({ value: 10, allowStacking: true, maxUses: 1 });
  const w = fresh("refund");
  const id = await running(w, order({ size: "4gb", coupon: code }));
  assert.equal((await call(w, "GET", "/me/credit")).body, null);
  await db.update(instances).set({ status: "failed" }).where(eq(instances.id, id));
  assert.equal((await call(w, "POST", `/instances/${id}/refund`)).status, 200);
  assert.equal((await call<CreditInfo>(w, "GET", "/me/credit")).body.amount, 500);
  assert.equal((await call<Coupon[]>(STAFF, "GET", "/admin/coupons")).body.find((c) => c.code === code)?.uses, 0);
  const bill = await billing(w);
  assert.equal(bill.invoices[0].status, "refunded");
  assert.deepEqual(bill.lines, []);
  assert.equal((await call(w, "GET", `/instances/${id}`)).status, 404);
});

test("test controls and the card are for team admins, and only touch their own team", async () => {
  const a = fresh("ctl"), b = fresh("ctlb");
  await running(a);
  await running(b);
  const member: Who = { user: `user_ctlm_${run}`, org: a.org, role: "member" };
  assert.equal((await control(member, "renew")).status, 403);
  assert.equal((await card(member)).status, 403);
  await control(a, "renew");
  assert.equal((await billing(b)).invoices.length, 1);
  assert.equal((await control(a, "nonsense")).status, 400);
  assert.equal((await control(fresh("nocard"), "fail_charge")).status, 409);
  await db.update(users).set({ createdAt: new Date() }).where(eq(users.id, a.user));
  const c = fresh("exp");
  assert.ok((await call<CreditInfo>(c, "GET", "/me/credit")).body);
  await control(c, "expire_credit");
  assert.equal((await call(c, "GET", "/me/credit")).body, null);
});

/** Orders an instance that is up, with its setup finished. */
async function up(w: Who, body = order()) {
  const id = await running(w, body);
  await sql`update instance_jobs set status = 'done' where instance_id = ${id}`;
  return id;
}
const lastJob = async (id: string) => (await sql<{ id: string; kind: string; status: string }[]>`select id, kind, status from instance_jobs where instance_id = ${id} order by started_at desc limit 1`)[0];

test("stop, start and restart with no real server finish at once", async () => {
  const w = fresh("sim");
  const id = await up(w);
  const stop = await call<Job>(w, "POST", `/instances/${id}/stop`);
  assert.deepEqual([stop.status, stop.body.kind, stop.body.status], [200, "stop", "done"]);
  assert.deepEqual([(await get(w, id)).status, await power(id)], ["stopped", "off"]);
  assert.equal((await call(w, "POST", `/instances/${id}/stop`)).status, 409, "already stopped");
  assert.equal((await call(w, "POST", `/instances/${id}/restart`)).status, 409, "a stopped one cannot be restarted");
  assert.equal((await call<Job>(w, "POST", `/instances/${id}/start`)).body.status, "done");
  assert.deepEqual([(await get(w, id)).status, await power(id)], ["running", "on"]);
  assert.equal((await call(w, "POST", `/instances/${id}/restart`)).status, 200);
});

test("with a real server the switch is flipped and the job waits for the server", async () => {
  const w = fresh("real");
  const id = await up(w);
  await db.insert(servers).values({ id: `srv_${run}_${id}`, instanceId: id, provider: "digitalocean", name: `vh-${id}`, status: "active" });

  assert.equal((await call(fresh("other"), "POST", `/instances/${id}/stop`)).status, 404, "another team's instance");
  const stop = await call<Job>(w, "POST", `/instances/${id}/stop`);
  assert.deepEqual([stop.status, stop.body.status, stop.body.steps.map((s) => s.state)], [200, "running", ["running"]]);
  assert.deepEqual([(await get(w, id)).status, await power(id), (await get(w, id)).activeJob?.kind], ["running", "off", "stop"]);
  assert.equal((await call(w, "POST", `/instances/${id}/restart`)).status, 409, "one thing at a time");

  // the worker finished it
  await sql`update instance_jobs set status = 'done' where id = ${stop.body.id}`;
  await db.update(instances).set({ status: "stopped" }).where(eq(instances.id, id));
  const start = await call<Job>(w, "POST", `/instances/${id}/start`);
  assert.deepEqual([start.body.status, start.body.steps.length, await power(id)], ["running", 2, "on"]);
  await sql`update instance_jobs set status = 'done' where id = ${start.body.id}`;
  await db.update(instances).set({ status: "running" }).where(eq(instances.id, id));

  const restart = await call<Instance>(w, "POST", `/instances/${id}/restart`);
  assert.equal(restart.body.activeJob?.kind, "restart");
  assert.equal((await rowOf(id)).restartCount, 1);
  assert.equal((await lastJob(id)).kind, "restart");
});

test("a stopped instance cannot be started once its paid period is over", async () => {
  const w = fresh("over");
  const id = await up(w);
  await call(w, "POST", `/instances/${id}/stop`);
  await sql`update subscriptions set status = 'ended' where instance_id = ${id}`;
  const r = await call<{ error: string }>(w, "POST", `/instances/${id}/start`);
  assert.deepEqual([r.status, /paid period is over/.test(r.body.error)], [409, true]);
});

test("a new location cannot be picked while the failed attempt's server is still being removed", async () => {
  const w = fresh("leftover");
  const id = await running(w, order({ size: "2gb" }));
  await db.update(instances).set({ status: "failed" }).where(eq(instances.id, id));
  await db.insert(servers).values({ id: `srv_${run}_${id}`, instanceId: id, provider: "digitalocean", name: `vh-${id}`, status: "active" });
  assert.equal((await call(w, "POST", `/instances/${id}/retry`, { region: "eu" })).status, 409);
  await db.update(servers).set({ status: "deleted" }).where(eq(servers.instanceId, id));
  assert.equal((await call(w, "POST", `/instances/${id}/retry`, { region: "eu" })).status, 200);
});
