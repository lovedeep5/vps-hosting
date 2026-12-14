// The price rules (no database) and the catalog endpoints (needs Postgres and Redis, like console.test.ts).
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { after, before, test } from "node:test";
import { connect, eq, organizations, priceHistory, runMigrations, users } from "@vps/db";
import { orderOptions, PERIODS, pickOffer, profitPerMonth, suggestPrice } from "@vps/types/pricing";
import { seedCatalog } from "@vps/types/seed";
import type { OrderOptions, PricingConfig } from "@vps/types";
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

const USER = `user_cat_${run}`, ORG = `org_cat_${run}`;
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function token(staff: boolean) {
  const now = Math.floor(Date.now() / 1000);
  const payload = { sub: USER, sid: "sess", iss: "https://clerk.test", azp: WEB, iat: now - 5, nbf: now - 5, exp: now + 60, v: 2, o: { id: ORG, rol: "admin", slg: "t" }, metadata: { staff } };
  const body = `${b64({ alg: "RS256", typ: "JWT", kid: "ins_test", cat: "cl_B7d4PD111AAA" })}.${b64(payload)}`;
  return `${body}.${sign("RSA-SHA256", Buffer.from(body), privateKey).toString("base64url")}`;
}
const call = (method: "GET" | "PUT", url: string, staff: boolean, payload?: unknown) =>
  app.inject({ method, url, headers: { authorization: `Bearer ${token(staff)}`, ...(payload ? { "content-type": "application/json" } : {}) }, payload: payload ? JSON.stringify(payload) : undefined });

let before_: PricingConfig | undefined;

before(async () => {
  await runMigrations(DATABASE_URL);
  await seedDatabase(db);
  await app.ready();
});

after(async () => {
  if (before_) await call("PUT", "/admin/pricing", true, before_); // put the local catalog back
  await db.delete(priceHistory).where(eq(priceHistory.byUserId, USER));
  await db.delete(users).where(eq(users.id, USER));
  await db.delete(organizations).where(eq(organizations.id, ORG));
  await app.close();
  await sql.end();
});

test("the starting prices follow the agreed rule", () => {
  for (const p of seedCatalog().plans) for (const m of PERIODS) assert.equal(p.prices[m], suggestPrice(p.prices[1], m), `${p.tier} ${p.size} ${m}`);
});

test("every plan can be bought everywhere it is offered, at every period, without dropping below minimum profit", () => {
  const o = orderOptions(seedCatalog(), "example.com");
  assert.equal(o.plans.length, 9);
  for (const p of o.plans) for (const m of PERIODS) assert.deepEqual(p.available[m], p.locations, `${p.tier} ${p.size} ${m}`);
});

test("buys the cheapest usable server, and reports sold out when there is none", () => {
  const c = seedCatalog();
  const plan = c.plans.find((p) => p.tier === "standard" && p.size === "4gb")!;
  assert.equal(pickOffer(c, plan, "eu", 1)?.provider, "hetzner");
  // a cheaper one is preferred, a dearer one is refused when it would eat the minimum profit
  const hz = c.offers.find((x) => x.id === "standard-4gb-eu-hetzner")!;
  c.offers.push({ ...hz, id: "dear", provider: "digitalocean", cost: 2400 }, { ...hz, id: "cheap", provider: "lightsail", cost: 500 });
  assert.equal(pickOffer(c, plan, "eu", 1)?.id, "cheap");
  for (const o of c.offers) if (o.id === "cheap" || o.id === hz.id) o.inStock = false;
  assert.equal(pickOffer(c, plan, "eu", 1), null);
  const seen = orderOptions(c, "example.com").plans.find((p) => p.tier === "standard" && p.size === "4gb")!;
  assert.deepEqual(seen.available[1], ["us"]);
  assert.deepEqual(seen.locations, ["us", "eu"]);
  // too small a server is never picked
  c.offers.push({ ...hz, id: "small", inStock: true, memoryGb: 2, cost: 100 });
  assert.equal(pickOffer(c, plan, "eu", 1), null);
  assert.equal(profitPerMonth(1500, 1, 760, c.fees), 605);
});

test("staff only: others get 403", async () => {
  assert.equal((await call("GET", "/admin/pricing", false)).statusCode, 403);
  assert.equal((await call("PUT", "/admin/pricing", false, seedCatalog())).statusCode, 403);
  assert.equal((await app.inject({ method: "GET", url: "/order/options" })).statusCode, 401);
});

test("the order form never sees providers or costs", async () => {
  const r = await call("GET", "/order/options", false);
  assert.equal(r.statusCode, 200);
  assert.doesNotMatch(r.body, /hetzner|interserver|digitalocean|cost|profit|sku/i);
  assert.equal((r.json() as OrderOptions).sizes.length, 5);
});

test("an admin save changes what customers see and is logged", async () => {
  before_ = (await call("GET", "/admin/pricing", true)).json() as PricingConfig;
  const next = structuredClone(before_);
  const plan = next.plans.find((p) => p.tier === "standard" && p.size === "8gb")!;
  plan.prices[1] += 200;
  for (const o of next.offers) if (o.tier === "standard" && o.size === "8gb" && o.region === "eu") o.inStock = false;

  const saved = await call("PUT", "/admin/pricing", true, next);
  assert.equal(saved.statusCode, 200);
  const history = (saved.json() as PricingConfig).history[0];
  assert.deepEqual([history.size, history.months, history.from, history.to], ["8gb", 1, plan.prices[1] - 200, plan.prices[1]]);

  const seen = ((await call("GET", "/order/options", false)).json() as OrderOptions).plans.find((p) => p.tier === "standard" && p.size === "8gb")!;
  assert.equal(seen.prices[1], plan.prices[1]);
  assert.deepEqual(seen.available[1], ["us"]);

  plan.prices[1] = 0;
  assert.equal((await call("PUT", "/admin/pricing", true, next)).statusCode, 400);
  assert.equal((await call("PUT", "/admin/pricing", true, { ...next, offers: [{ id: "nope", cost: 1, enabled: true, inStock: true }] })).statusCode, 400);
});
