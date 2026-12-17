// Names and https for real servers, against pretend providers. Needs Postgres.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { connect, eq, inArray, instanceJobs, instances, runMigrations, servers } from "@vps/db";
import { cloudflare, type Dns } from "../src/cloudflare.ts";
import { reconcile, type Cloud } from "../src/servers.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://vps:vps@localhost:55432/vps";
const { sql, db } = connect(DATABASE_URL, 3);
const run = `${process.pid}${Date.now()}`;
const made: string[] = [];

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
  await db.insert(instances).values({ id, orgId: `org_addr_${run}`, createdBy: "u", name, appId: "uptime-kuma", tier: "standard", size: "1gb", region: "us", months: 1, offerId: "x", offerCost: 300, status: "deploying" });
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

before(() => runMigrations(DATABASE_URL));
after(async () => {
  await db.delete(servers).where(inArray(servers.instanceId, made));
  await db.delete(instanceJobs).where(inArray(instanceJobs.instanceId, made));
  await db.delete(instances).where(inArray(instances.id, made));
  await sql.end();
});

test("a server gets its name, then the certificate is waited for, and deleting removes the name", async () => {
  const { dns, records } = pretendDns();
  const name = `n${run.slice(-10)}`;
  const id = await order(name);
  let up = false;
  const opts = { dns, only: [id], reach: async () => up };

  await reconcile(db, cloud, opts);
  const host = `${name}.apps.example.com`;
  const a = await look(id);
  assert.deepEqual([a.s.hostname, records.get(a.s.dnsRecordId!)], [host, { name: host, ip: "203.0.113.9" }]);
  assert.ok(a.s.desired?.compose.includes(host), "the agent is told to serve that name");

  await reconcile(db, cloud, opts);
  assert.deepEqual(await states(id), ["running", "pending", "pending"], "not until the agent has applied it");
  await db.update(servers).set({ appliedRevision: a.s.desired!.revision }).where(eq(servers.instanceId, id));
  await reconcile(db, cloud, opts);
  assert.deepEqual(await states(id), ["done", "running", "pending"]);
  up = true;
  await reconcile(db, cloud, opts);
  assert.deepEqual(await states(id), ["done", "done", "running"]);

  await drop(id);
  await reconcile(db, cloud, opts);
  assert.deepEqual([records.size, (await look(id)).s.status], [0, "deleted"]);
});

test("an address that never answers fails the order and leaves nothing behind", async () => {
  const { dns, records } = pretendDns();
  const id = await order(`q${run.slice(-10)}`);
  const opts = { dns, only: [id], reach: async () => false };
  await reconcile(db, cloud, opts);
  await reconcile(db, cloud, { ...opts, now: () => Date.now() + 25 * 60_000 });
  assert.equal((await look(id)).i.status, "deploying", "still within the time allowed");
  await reconcile(db, cloud, { ...opts, now: () => Date.now() + 40 * 60_000 });
  const a = await look(id);
  assert.deepEqual([a.i.status, a.s.status, records.size], ["failed", "deleted", 0]);
  assert.match(a.s.error ?? "", /never answered/);
});

test("removing an old server leaves a name that a newer one has taken", async () => {
  const { dns, records } = pretendDns();
  const name = `s${run.slice(-10)}`;
  const old = await order(name);
  await reconcile(db, cloud, { dns, only: [old], reach: async () => false });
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
