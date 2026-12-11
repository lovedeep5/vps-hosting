// Integration test: needs Postgres and Redis (docker compose up -d, or CI services).
// Signs Clerk-shaped session tokens with a throwaway RSA key, so no Clerk account is involved.
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { after, before, test } from "node:test";
import { connect, eq, notificationPrefs, organizations, runMigrations, users } from "@vps/db";
import { buildServer } from "../src/server.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://vps:vps@localhost:55432/vps";
const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:56379";
const WEB = "http://localhost:3000";
const run = `${process.pid}${Date.now()}`;
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
const { sql, db } = connect(DATABASE_URL, 2);
const app = buildServer({
  databaseUrl: DATABASE_URL,
  redisUrl: REDIS_URL,
  logger: false,
  webOrigins: [WEB],
  auth: { jwtKey: publicKey.export({ type: "spki", format: "pem" }).toString(), authorizedParties: [WEB] },
});

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
/** A v2 Clerk session token. `role` undefined = no active team (pending session). */
function token(user: string, opts: { org?: string; role?: "admin" | "member"; key?: typeof privateKey; expired?: boolean } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const exp = opts.expired ? now - 60 : now + 60;
  const payload: Record<string, unknown> = { sub: user, sid: `sess_${user}`, iss: "https://clerk.test", azp: WEB, iat: now - 5, nbf: now - 5, exp, v: 2 };
  if (opts.org) payload.o = { id: opts.org, rol: opts.role ?? "admin", slg: "team" };
  else payload.sts = "pending";
  const head = b64({ alg: "RS256", typ: "JWT", kid: "ins_test", cat: "cl_B7d4PD111AAA" }); // cat = Clerk session token
  const body = b64(payload);
  const sig = sign("RSA-SHA256", Buffer.from(`${head}.${body}`), opts.key ?? privateKey).toString("base64url");
  return `${head}.${body}.${sig}`;
}
const get = (url: string, t?: string) => app.inject({ method: "GET", url, headers: t ? { authorization: `Bearer ${t}` } : {} });

const U1 = `user_c1_${run}`, U2 = `user_c2_${run}`, ORG = `org_c_${run}`;

before(async () => {
  await runMigrations(DATABASE_URL);
  await app.ready();
});

after(async () => {
  await db.delete(notificationPrefs).where(eq(notificationPrefs.userId, U1));
  for (const id of [U1, U2]) await db.delete(users).where(eq(users.id, id));
  await db.delete(organizations).where(eq(organizations.id, ORG));
  await app.close();
  await sql.end();
});

test("refuses calls without a valid session (401)", async () => {
  assert.equal((await get("/instances")).statusCode, 401);
  assert.equal((await get("/instances", "not-a-token")).statusCode, 401);
  assert.equal((await get("/instances", token(U1, { org: ORG, expired: true }))).statusCode, 401);
  assert.equal((await get("/instances", token(U1, { org: ORG, key: other.privateKey }))).statusCode, 401);
});

test("asks for a team when the session has none yet (403)", async () => {
  const r = await get("/instances", token(U1));
  assert.equal(r.statusCode, 403);
  assert.match(r.json().error, /team/i);
});

test("a signed-in team sees its (empty) console, and is added to our tables", async () => {
  const t = token(U1, { org: ORG });
  assert.deepEqual((await get("/instances", t)).json(), []);
  assert.deepEqual((await get("/activity", t)).json(), []);
  const usage = (await get("/usage/summary", t)).json();
  assert.equal(usage.today.length, 13);
  assert.equal((await get("/billing/summary", t)).json().monthlyTotal, 0);
  assert.equal((await db.select().from(users).where(eq(users.id, U1))).length, 1);
  assert.equal((await db.select().from(organizations).where(eq(organizations.id, ORG))).length, 1);
});

test("team-admin-only routes refuse members (403)", async () => {
  assert.equal((await get("/billing", token(U1, { org: ORG, role: "admin" }))).statusCode, 200);
  assert.equal((await get("/billing", token(U2, { org: ORG, role: "member" }))).statusCode, 403);
  // the dashboard total stays visible to members
  assert.equal((await get("/billing/summary", token(U2, { org: ORG, role: "member" }))).statusCode, 200);
});

test("notification settings are saved per user", async () => {
  const t = token(U1, { org: ORG });
  const put = (body: unknown) =>
    app.inject({ method: "PUT", url: "/me/notifications", headers: { authorization: `Bearer ${t}`, "content-type": "application/json" }, payload: JSON.stringify(body) });
  assert.equal((await get("/me/notifications", t)).json().product, false);
  const saved = await put({ product: true, billing: false });
  assert.equal(saved.statusCode, 200);
  assert.deepEqual(saved.json(), { instanceDown: true, updateAvailable: true, backupFailed: true, billing: false, product: true });
  assert.equal((await get("/me/notifications", t)).json().product, true);
  // another user still has the defaults
  assert.equal((await get("/me/notifications", token(U2, { org: ORG }))).json().product, false);
  assert.equal((await put({ product: "yes" })).statusCode, 400);
  assert.equal((await put({ hacker: true })).statusCode, 400);
});

test("lets the web app call it from its own origin (CORS)", async () => {
  const r = await app.inject({ method: "OPTIONS", url: "/instances", headers: { origin: WEB, "access-control-request-method": "GET", "access-control-request-headers": "authorization" } });
  assert.equal(r.headers["access-control-allow-origin"], WEB);
  const bad = await app.inject({ method: "OPTIONS", url: "/instances", headers: { origin: "https://evil.example", "access-control-request-method": "GET" } });
  assert.notEqual(bad.headers["access-control-allow-origin"], "https://evil.example");
});
