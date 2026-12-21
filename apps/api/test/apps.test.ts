// App templates: what staff can add and publish, what customers see, and what can be ordered.
// Needs Postgres and Redis, like orders.test.ts.
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { after, before, test } from "node:test";
import { auditLog, catalogApps, connect, eq, instances, runMigrations, templateTests, templateVersions } from "@vps/db";
import { N8N, UPTIME_KUMA } from "@vps/templates";
import type { EnvVar, AdminApp, AdminAppDetail, CatalogApp, CreateInstanceResult, TemplateCheck } from "@vps/types";
import { seedApps } from "../src/apps.ts";
import { seedDatabase } from "../src/catalog.ts";
import { buildServer } from "../src/server.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://vps:vps@localhost:55432/vps";
const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:56379";
const WEB = "http://localhost:3000";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwtKey = publicKey.export({ type: "spki", format: "pem" }).toString();
const app = buildServer({ databaseUrl: DATABASE_URL, redisUrl: REDIS_URL, logger: false, webOrigins: [WEB], auth: { jwtKey, authorizedParties: [WEB] } });
const { sql, db } = connect(DATABASE_URL, 2);

const run = `${process.pid}${Date.now()}`;
const id = `t${run.slice(-10)}`;
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function token(staff: boolean, org = `org_apps_${run}`) {
  const now = Math.floor(Date.now() / 1000);
  const payload = { sub: `user_apps_${staff}_${run}`, sid: "sess", iss: "https://clerk.test", azp: WEB, iat: now - 5, nbf: now - 5, exp: now + 60, v: 2, o: { id: org, rol: "admin", slg: "t" }, metadata: { staff } };
  const body = `${b64({ alg: "RS256", typ: "JWT", kid: "ins_test", cat: "cl_B7d4PD111AAA" })}.${b64(payload)}`;
  return `${body}.${sign("RSA-SHA256", Buffer.from(body), privateKey).toString("base64url")}`;
}
async function call<T = { error?: string }>(method: "GET" | "POST" | "PUT" | "PATCH", url: string, payload?: unknown, staff = true, org?: string) {
  const res = await app.inject({ method, url, headers: { authorization: `Bearer ${token(staff, org)}`, ...(payload ? { "content-type": "application/json" } : {}) }, payload: payload ? JSON.stringify(payload) : undefined });
  return { status: res.statusCode, body: (res.body ? JSON.parse(res.body) : null) as T };
}

const template = (tag = "1.0.0", licence = '"yes"') =>
  UPTIME_KUMA.replace("  id: uptime-kuma", `  id: ${id}`)
    .replace("  name: Uptime Kuma", "  name: Test App")
    .replace("louislam/uptime-kuma:1.23.17", `example/app:${tag}`)
    .replace('commercialHosting: "yes"', `commercialHosting: ${licence}`);
const order = (appId: string, name: string) => ({ appId, size: "1gb", region: "us", tier: "standard", months: 1, name });
const shown = async () => (await call<CatalogApp[]>("GET", "/apps", undefined, false)).body.find((a) => a.id === id);
const move = (versionId: string, status: string) => call<AdminAppDetail & { error?: string }>("POST", `/admin/versions/${versionId}/status`, { status });

/** What the worker does when a test passes. */
const passTest = (versionId: string) => db.update(templateVersions).set({ status: "tested" }).where(eq(templateVersions.id, versionId));

before(async () => {
  await runMigrations(DATABASE_URL);
  await seedDatabase(db);
  await seedApps(db);
  await app.ready();
});

after(async () => {
  await sql`delete from checkout_sessions where org_id = ${`org_apps_${run}`}`;
  await db.delete(templateTests).where(eq(templateTests.appId, id));
  await db.delete(templateVersions).where(eq(templateVersions.appId, id));
  await db.delete(auditLog).where(eq(auditLog.targetId, id));
  await db.delete(instances).where(eq(instances.appId, id));
  await db.delete(catalogApps).where(eq(catalogApps.id, id));
  await app.close();
  await sql.end();
});

test("the shipped catalog: Uptime Kuma and n8n can be ordered, apps without a template cannot", async () => {
  const apps = (await call<CatalogApp[]>("GET", "/apps", undefined, false)).body;
  const by = (i: string) => apps.find((a) => a.id === i);
  assert.equal(by("uptime-kuma")?.available, true);
  assert.equal(by("n8n")?.available, true);
  assert.equal(by("ghost")?.available, false);
  for (const appId of ["ghost", "umami"]) {
    const r = await call("POST", "/instances", order(appId, `no-${appId}-${run.slice(-8)}`), false);
    assert.equal(r.status, 400, `${appId}: ${JSON.stringify(r.body)}`);
  }
  assert.equal((await call("PATCH", "/admin/apps/ghost", { enabled: true })).status, 409);
});

test("customers cannot reach any admin template route", async () => {
  const routes: ["GET" | "POST" | "PUT" | "PATCH", string][] = [
    ["GET", "/admin/apps"],
    ["GET", "/admin/apps/uptime-kuma"],
    ["POST", "/admin/apps"],
    ["PATCH", "/admin/apps/uptime-kuma"],
    ["POST", "/admin/templates/check"],
    ["POST", "/admin/templates/from-command"],
    ["POST", "/admin/apps/uptime-kuma/versions"],
    ["PUT", "/admin/versions/x"],
    ["POST", "/admin/versions/x/status"],
  ];
  for (const [method, url] of routes) assert.equal((await call(method, url, method === "GET" ? undefined : {}, false)).status, 403, `${method} ${url}`);
});

test("paste, check, test, publish, order; a newer version leaves the old order alone", async () => {
  const bad = await call<TemplateCheck>("POST", "/admin/templates/check", { text: template().replace("    mem_limit: 384m", "    privileged: true") });
  assert.equal(bad.body.info, undefined);
  assert.match((await call("POST", "/admin/apps", { text: template("latest") })).body.error ?? "", /Line \d+: Pin/);

  const made = await call<AdminAppDetail>("POST", "/admin/apps", { text: template() });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  assert.equal((await call("POST", "/admin/apps", { text: template() })).status, 409);
  const v1 = made.body.versions[0];
  assert.equal(await shown(), undefined, "a half-made app is not shown to customers");
  assert.equal((await move(v1.id, "published")).status, 409, "not before it is tested");
  assert.equal((await move(v1.id, "tested")).status, 409, "only a test marks a version tested");
  assert.equal((await call("POST", `/admin/versions/${v1.id}/test`, undefined, false)).status, 403, "staff only");
  const queued = await call<AdminAppDetail>("POST", `/admin/versions/${v1.id}/test`);
  assert.equal(queued.status, 200, JSON.stringify(queued.body));
  assert.deepEqual([queued.body.versions[0].test?.status, queued.body.versions[0].test?.steps.length], ["queued", 6]);
  assert.equal((await call("POST", `/admin/versions/${v1.id}/test`)).status, 409, "one at a time");
  await passTest(v1.id);
  assert.equal((await call("PUT", `/admin/versions/${v1.id}`, { text: template("1.0.1") })).status, 409, "only a draft changes");
  assert.equal((await move(v1.id, "published")).status, 200);
  assert.equal((await shown()), undefined, "published but still switched off");
  assert.equal((await call("PATCH", `/admin/apps/${id}`, { enabled: true })).status, 200);
  assert.deepEqual([(await shown())?.available, (await shown())?.version], [true, "1.0.0"]);

  const bought = await call<CreateInstanceResult>("POST", "/instances", order(id, `a-${run.slice(-8)}`), false);
  assert.equal(bought.status, 200, JSON.stringify(bought.body));
  assert.equal(bought.body.next, "checkout");
  const session = (bought.body as { sessionId: string }).sessionId;
  assert.equal((await call("POST", `/test-pay/sessions/${session}/pay`, { card: "works" }, false)).status, 200);
  const [instance] = await db.select().from(instances).where(eq(instances.appId, id));
  assert.equal(instance.templateVersionId, v1.id);

  const next = await call<AdminAppDetail>("POST", `/admin/apps/${id}/versions`, { text: template("2.0.0") });
  const v2 = next.body.versions[0];
  assert.deepEqual([v2.number, v2.status, next.body.app.published], [2, "draft", 1]);
  assert.match((await call("PUT", `/admin/versions/${v2.id}`, { text: UPTIME_KUMA })).body.error ?? "", /x-app.id/);
  await passTest(v2.id);
  const after_ = await move(v2.id, "published");
  assert.deepEqual(after_.body.versions.map((v) => v.status), ["published", "retired"]);
  assert.equal((await shown())?.version, "2.0.0");
  assert.equal((await db.select().from(instances).where(eq(instances.appId, id)))[0].templateVersionId, v1.id);

  // a licence that no longer allows selling takes it off sale
  const v3 = (await call<AdminAppDetail>("POST", `/admin/apps/${id}/versions`, { text: template("3.0.0", "pending") })).body.versions[0];
  await passTest(v3.id);
  const off = await move(v3.id, "published");
  assert.equal(off.body.app.enabled, false);
  assert.equal((await shown())?.available, false);
  assert.equal((await call("POST", "/instances", order(id, `b-${run.slice(-8)}`), false)).status, 400);

  const logged = await db.select().from(auditLog).where(eq(auditLog.targetId, id));
  for (const action of ["app.create", "app.enable", "template.test", "template.published", "template.draft"]) assert.ok(logged.some((l) => l.action === action), action);
  assert.equal(((await call<AdminApp[]>("GET", "/admin/apps")).body.find((a) => a.id === id))?.installs, 1);
});

test("a docker run command comes back as a draft", async () => {
  const r = await call<{ text: string; ignored: string[] }>("POST", "/admin/templates/from-command", { command: "docker run -p 80:80 --privileged nginx:1.27.0" });
  assert.equal(r.status, 200);
  assert.match(r.body.text, /image: nginx:1.27.0/);
  assert.ok(r.body.ignored.includes("--privileged"));
  assert.equal((await call("POST", "/admin/templates/from-command", { command: "ls" })).status, 400);
});

test("customers add their own variables; ours cannot be overridden and secrets never come back", async () => {
  const [instance] = await db.select().from(instances).where(eq(instances.appId, id));
  const url = `/instances/${instance.id}/env`;
  const put = (vars: Partial<EnvVar>[]) => call<EnvVar[] & { error?: string }>("PUT", url, vars, false);

  const first = await put([{ key: "TZ", value: "Asia/Kolkata", secret: false }, { key: "API_KEY", value: "s3cret", secret: true }]);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.deepEqual(first.body.map((v) => [v.key, v.value, v.managed]).slice(1), [["TZ", "Asia/Kolkata", false], ["API_KEY", "", false]]);
  assert.deepEqual([first.body[0].key, first.body[0].managed], ["APP_URL", true]);

  await put(first.body); // saving what was shown keeps the secret
  const [row] = await db.select().from(instances).where(eq(instances.id, instance.id));
  assert.deepEqual(row.env.map((v) => v.value), ["Asia/Kolkata", "s3cret"]);

  for (const [vars, why] of [
    [[{ key: "APP_URL", value: "x" }], /set by us/],
    [[{ key: "1BAD", value: "x" }], /not a valid name/],
    [[{ key: "A", value: "1" }, { key: "A", value: "2" }], /set twice/],
    [[{ key: "NEW_SECRET", value: "", secret: true }], /Enter a value/],
  ] as [Partial<EnvVar>[], RegExp][]) {
    const r = await put(vars);
    assert.equal(r.status, 400);
    assert.match(r.body.error ?? "", why);
  }
  assert.equal((await call("GET", url, undefined, false, `org_other_${run}`)).status, 404);
});

test("a shipped template we change replaces ours, and a license we now allow puts it on sale", async () => {
  const mine = () => db.select().from(templateVersions).where(eq(templateVersions.appId, "n8n"));
  const before_ = await mine();
  const live = before_.find((v) => v.status === "published")!;
  // as the database looked before this release
  await db.update(templateVersions).set({ text: N8N.replace('commercialHosting: "yes"', "commercialHosting: pending"), by: "system" }).where(eq(templateVersions.id, live.id));
  await db.update(catalogApps).set({ hosting: "pending", enabled: false }).where(eq(catalogApps.id, "n8n"));

  await seedApps(db);
  await seedApps(db);
  const after_ = await mine();
  assert.equal(after_.length, before_.length + 1, "once, however often it starts");
  assert.equal(after_.find((v) => v.status === "published")?.text, N8N);
  const [app] = await db.select().from(catalogApps).where(eq(catalogApps.id, "n8n"));
  assert.deepEqual([app.hosting, app.enabled, app.minSize], ["yes", true, "1gb"]);
});
