// Names and https for real servers, against pretend providers. Needs Postgres.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { catalogApps, connect, eq, inArray, instanceJobs, instances, runMigrations, servers, templateVersions, unseal } from "@vps/db";
import { N8N } from "@vps/templates";
import { cloudflare, type Dns } from "../src/cloudflare.ts";
import { reconcile, type Cloud } from "../src/servers.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://vps:vps@localhost:55432/vps";
const { sql, db } = connect(DATABASE_URL, 3);
const run = `${process.pid}${Date.now()}`;
const made: string[] = [];
const KEY = "test-secrets-key-of-at-least-32-characters";
process.env.SECRETS_KEY = KEY;
const appId = `app_addr_${run}`;
const versionId = `tpl_addr_${run}`;

const gone: string[] = [];
const cloud: Cloud = { find: async () => null, create: async () => "d", ip: async () => "203.0.113.9", destroy: async (id) => void gone.push(id) };

function pretendDns() {
  const records = new Map<string, { name: string; ip: string }>();
  const dns: Dns = {
    base: "apps.example.com",
    async upsert(name, ip) {
      records.set(`r-${name}`, { name, ip });
      return `r-${name}`;
    },
    remove: async (id) => void records.delete(id),
  };
  return { dns, records };
}

/** An order whose server has an IP and whose agent has checked in. */
async function order(name: string) {
  const id = `ins_addr_${run}_${made.length}`;
  made.push(id);
  await db.insert(instances).values({ id, orgId: `org_addr_${run}`, createdBy: "u", name, appId, templateVersionId: versionId, timeZone: "Asia/Kolkata", env: [{ key: "MY_VAR", value: "pa$word", secret: true }], tier: "standard", size: "1gb", region: "us", months: 1, offerId: "x", offerCost: 300, status: "deploying" });
  const steps = ["Paid", "Server", "Agent", "App", "Certificate", "Health"].map((label, n) => ({ label, state: n < 3 ? ("done" as const) : n === 3 ? ("running" as const) : ("pending" as const) }));
  await db.insert(instanceJobs).values({ id: `job_${id}`, instanceId: id, kind: "provision", steps });
  await db.insert(servers).values({ id: `srv_${id}`, instanceId: id, provider: "digitalocean", name: `vh-${id}`, providerId: `d-${name}`, ip: "203.0.113.9", status: "active", lastSeenAt: new Date() });
  return id;
}
const look = async (id: string) => ({
  i: (await db.select().from(instances).where(eq(instances.id, id)))[0],
  j: (await db.select().from(instanceJobs).where(eq(instanceJobs.instanceId, id)))[0],
  s: (await db.select().from(servers).where(eq(servers.instanceId, id)))[0],
});
const states = async (id: string) => (await look(id)).j.steps.slice(3).map((s) => s.state);
const drop = (id: string) => db.update(instances).set({ status: "deleted", deletedAt: new Date() }).where(eq(instances.id, id));

before(async () => {
  await runMigrations(DATABASE_URL);
  await db.insert(catalogApps).values({ id: appId, name: "Test", version: "1", minSize: "1gb", enabled: false });
  await db.insert(templateVersions).values({ id: versionId, appId, number: 1, text: N8N, by: "system" });
});
after(async () => {
  await db.delete(servers).where(inArray(servers.instanceId, made));
  await db.delete(instanceJobs).where(inArray(instanceJobs.instanceId, made));
  await db.delete(instances).where(inArray(instances.id, made));
  await db.delete(templateVersions).where(eq(templateVersions.id, versionId));
  await db.delete(catalogApps).where(eq(catalogApps.id, appId));
  await sql.end();
});

const told = async (id: string) => {
  const { s: server } = await look(id);
  return { revision: server.desired!.revision, compose: unseal(server.desired!.compose, KEY) };
};
const applied = async (id: string) => db.update(servers).set({ appliedRevision: (await told(id)).revision }).where(eq(servers.instanceId, id));

test("a server gets its name and its app, is running once healthy, and follows variable changes", async () => {
  const { dns, records } = pretendDns();
  const name = `n${run.slice(-10)}`;
  const id = await order(name);
  let status: number | null = null;
  const asked: string[] = [];
  const opts = { dns, only: [id], reach: async (url: string) => (asked.push(url), status) };

  await reconcile(db, cloud, opts);
  const host = `${name}.apps.example.com`;
  const a = await look(id);
  assert.deepEqual([a.s.hostname, records.get(a.s.dnsRecordId!)], [host, { name: host, ip: "203.0.113.9" }]);
  assert.ok(!a.s.desired!.compose.includes(host) && !a.i.secrets!.includes("postgres"), "stored sealed");

  const { compose, revision } = await told(id);
  const file = JSON.parse(compose);
  const app = file.services.app.environment;
  assert.deepEqual(Object.keys(file.services).sort(), ["app", "vps-caddy", "vps-postgres"]);
  assert.deepEqual([app.WEBHOOK_URL, app.GENERIC_TIMEZONE, app.TZ, app.MY_VAR], [`https://${host}`, "Asia/Kolkata", "Asia/Kolkata", "pa$$word"]);
  assert.ok(app.N8N_ENCRYPTION_KEY.length > 20 && app.DB_POSTGRESDB_PASSWORD === file.services["vps-postgres"].environment.POSTGRES_PASSWORD);
  assert.deepEqual(file.services["vps-caddy"].command.slice(2), ["--from", host, "--to", "app:5678"]);

  await reconcile(db, cloud, opts);
  assert.equal((await told(id)).revision, revision, "passwords are generated once");
  assert.equal(asked.length, 0, "not until the agent has applied it");
  await applied(id);
  await reconcile(db, cloud, opts);
  assert.deepEqual([asked[0], await states(id)], [`https://${host}/healthz/readiness`, ["done", "running", "pending"]]);
  status = 502;
  await reconcile(db, cloud, opts);
  assert.deepEqual(await states(id), ["done", "done", "running"]);
  status = 200;
  await reconcile(db, cloud, opts);
  const b = await look(id);
  assert.deepEqual([b.j.status, b.i.status, b.i.health], ["done", "running", "healthy"]);

  await db.update(instances).set({ env: [] }).where(eq(instances.id, id));
  await reconcile(db, cloud, opts);
  const next = await told(id);
  assert.notEqual(next.revision, revision);
  assert.equal(JSON.parse(next.compose).services.app.environment.N8N_ENCRYPTION_KEY, app.N8N_ENCRYPTION_KEY);

  await drop(id);
  await reconcile(db, cloud, opts);
  assert.deepEqual([records.size, (await look(id)).s.status], [0, "deleted"]);
});

test("stop, start and restart reach the server, and the job ends when it has followed", async () => {
  const { dns } = pretendDns();
  const id = await order(`l${run.slice(-10)}`);
  let status: number | null = 200;
  const opts = { dns, only: [id], reach: async () => status };
  // set up and healthy first
  await reconcile(db, cloud, opts);
  await applied(id);
  await reconcile(db, cloud, opts);
  assert.equal((await look(id)).i.status, "running");

  const job = (kind: string) => db.insert(instanceJobs).values({ id: `job_${kind}_${id}_${Math.random()}`, instanceId: id, kind, steps: [{ label: "A", state: "running" as const }, { label: "B", state: "pending" as const }] });
  const last = async () => (await db.select().from(instanceJobs).where(eq(instanceJobs.instanceId, id)).orderBy(instanceJobs.startedAt)).at(-1)!;
  const run1 = (await told(id)).revision;

  await db.update(instances).set({ power: "off" }).where(eq(instances.id, id));
  await job("stop");
  await reconcile(db, cloud, opts);
  const stopped = await told(id);
  assert.deepEqual([stopped.revision !== run1, JSON.parse(stopped.compose).services.app.image !== undefined], [true, true]);
  assert.equal((await db.select().from(servers).where(eq(servers.instanceId, id)))[0].desired?.stopped, true);
  assert.equal((await last()).status, "running", "not until the agent has done it");
  await applied(id);
  await reconcile(db, cloud, opts);
  assert.deepEqual([(await last()).status, (await look(id)).i.status, (await look(id)).i.health], ["done", "stopped", "unknown"]);

  await db.update(instances).set({ power: "on" }).where(eq(instances.id, id));
  await job("start");
  status = 502;
  await reconcile(db, cloud, opts);
  await applied(id);
  await reconcile(db, cloud, opts);
  assert.deepEqual([(await last()).status, (await look(id)).i.status], ["running", "stopped"], "followed, but not answering yet");
  assert.deepEqual((await last()).steps.map((s) => s.state), ["done", "running"]);
  status = 200;
  await reconcile(db, cloud, opts);
  assert.deepEqual([(await last()).status, (await look(id)).i.status, (await look(id)).i.health], ["done", "running", "healthy"]);

  const before = (await told(id)).revision;
  await db.update(instances).set({ restartCount: 1 }).where(eq(instances.id, id));
  await job("restart");
  await reconcile(db, cloud, opts);
  const after = await db.select().from(servers).where(eq(servers.instanceId, id));
  assert.deepEqual([after[0].desired?.revision !== before, after[0].desired?.restart], [true, 1]);
  await applied(id);
  await reconcile(db, cloud, opts);
  assert.equal((await last()).status, "done");

  // a start that never answers fails, and the switch goes back so nothing disagrees
  await db.update(instances).set({ power: "off", status: "stopped" }).where(eq(instances.id, id));
  await db.update(instances).set({ power: "on" }).where(eq(instances.id, id));
  await job("start");
  status = 502;
  await reconcile(db, cloud, opts);
  await applied(id);
  await reconcile(db, cloud, { ...opts, now: () => Date.now() + 11 * 60_000 });
  const failed = await last();
  assert.deepEqual([failed.status, failed.note, (await look(id)).i.power, (await look(id)).i.status], ["failed", "The app did not answer in time. Try restarting it.", "off", "stopped"]);
});

test("an app that never becomes healthy fails the order and leaves nothing behind", async () => {
  const { dns, records } = pretendDns();
  const id = await order(`q${run.slice(-10)}`);
  const opts = { dns, only: [id], reach: async () => 502 };
  await reconcile(db, cloud, opts);
  await applied(id);
  await reconcile(db, cloud, opts);
  await reconcile(db, cloud, { ...opts, now: () => Date.now() + 25 * 60_000 });
  assert.equal((await look(id)).i.status, "deploying", "still within the time allowed");
  await reconcile(db, cloud, { ...opts, now: () => Date.now() + 40 * 60_000 });
  const a = await look(id);
  assert.deepEqual([a.i.status, a.s.status, records.size], ["failed", "deleted", 0]);
  assert.match(a.s.error ?? "", /never became healthy/);
});

test("removing an old server leaves a name that a newer one has taken", async () => {
  const { dns, records } = pretendDns();
  const name = `s${run.slice(-10)}`;
  const old = await order(name);
  await reconcile(db, cloud, { dns, only: [old], reach: async () => null });
  await drop(old);
  const fresh = await order(name);
  // the new one got the name before the old server was cleared away
  await db.update(servers).set({ hostname: `${name}.apps.example.com`, dnsRecordId: `r-${name}.apps.example.com` }).where(eq(servers.instanceId, fresh));
  await reconcile(db, cloud, { dns, only: [old] });
  assert.deepEqual([records.size, (await look(old)).s.status], [1, "deleted"]);
});

test("Cloudflare: only our own records under the base domain are touched", async () => {
  const records = [{ id: "mail", name: "keep.apps.example.com", comment: null as string | null }];
  const calls: string[] = [];
  const send = (async (url: string, init: RequestInit) => {
    const u = new URL(url);
    const reply = (result: unknown, status = 200) => Response.json({ success: status === 200, result }, { status });
    calls.push(`${init.method} ${u.pathname.replace("/client/v4", "")}`);
    if (u.pathname.endsWith("/zones")) return reply(u.searchParams.get("name") === "example.com" ? [{ id: "z" }] : []);
    const id = u.pathname.split("/dns_records/")[1];
    if (init.method === "GET") {
      if (!id) return reply(records.filter((r) => r.name === u.searchParams.get("name")));
      const found = records.find((r) => r.id === id);
      return found ? reply(found) : reply(null, 404);
    }
    if (init.method === "POST") records.push({ id: "new", ...JSON.parse(String(init.body)) });
    return reply({ id: id ?? "new" });
  }) as unknown as typeof fetch;
  const dns = cloudflare("token", "apps.example.com", send);

  for (const bad of ["example.com", "www.example.com", "a.b.apps.example.com", "x.apps.example.com.evil.com"]) await assert.rejects(dns.upsert(bad, "203.0.113.9"), /not an address/);
  assert.equal(calls.length, 0, "refused before asking Cloudflare anything");
  await assert.rejects(dns.upsert("keep.apps.example.com", "203.0.113.9"), /not ours/);
  await assert.rejects(dns.remove("mail"), /not one of ours/);
  assert.equal(await dns.upsert("one.apps.example.com", "203.0.113.9"), "new");
  assert.equal(await dns.upsert("one.apps.example.com", "203.0.113.10"), "new");
  assert.ok(calls.includes("PUT /zones/z/dns_records/new"), "an existing record of ours is updated");
  await dns.remove("already-gone");
  assert.ok(!calls.some((c) => c.startsWith("DELETE")));
});
