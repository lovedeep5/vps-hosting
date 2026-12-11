// Integration test: needs Postgres and Redis (docker compose up -d, or CI services).
import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { after, before, test } from "node:test";
import { connect, eq, memberships, organizations, runMigrations, users } from "@vps/db";
import { buildServer } from "../src/server.ts";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://vps:vps@localhost:55432/vps";
const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:56379";
const SECRET = `whsec_${randomBytes(24).toString("base64")}`;
const run = `${process.pid}${Date.now()}`;
const { sql, db } = connect(DATABASE_URL, 2);
const app = buildServer({ databaseUrl: DATABASE_URL, redisUrl: REDIS_URL, logger: false, clerkWebhookSecret: SECRET });

/** Signs a payload like Svix does: base64 HMAC-SHA256 of "id.timestamp.body" with the decoded secret. */
let seq = 0;
function deliver(payload: unknown, opts: { id?: string; badSig?: boolean } = {}) {
  const id = opts.id ?? `msg_${run}_${seq++}`;
  const ts = Math.floor(Date.now() / 1000).toString();
  const body = JSON.stringify(payload);
  const key = Buffer.from(SECRET.slice(6), "base64");
  const sig = createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest("base64");
  return app.inject({
    method: "POST",
    url: "/webhooks/clerk",
    headers: { "content-type": "application/json", "svix-id": id, "svix-timestamp": ts, "svix-signature": `v1,${opts.badSig ? sig.replace(/^./, "A") + "x" : sig}` },
    payload: body,
  });
}
const userEvt = (type: string, id: string, name: string, updatedAt: number, staff = false) => ({
  type,
  object: "event",
  data: {
    id,
    object: "user",
    first_name: name,
    last_name: null,
    email_addresses: [{ id: "idn_1", email_address: `${name.toLowerCase()}@example.com` }],
    primary_email_address_id: "idn_1",
    public_metadata: staff ? { staff: true } : {},
    created_at: 1_000,
    updated_at: updatedAt,
  },
});
const user = async (id: string) => (await db.select().from(users).where(eq(users.id, id)))[0];

before(() => runMigrations(DATABASE_URL));
after(async () => {
  await app.close();
  await sql.end();
});

test("a signed user.created is stored; the same delivery again is ignored", async () => {
  const id = `user_${run}_a`;
  const first = await deliver(userEvt("user.created", id, "Asha", 100, true), { id: `msg_${run}_dup` });
  assert.equal(first.statusCode, 200);
  assert.equal(first.json().duplicate, false);
  const again = await deliver(userEvt("user.created", id, "Changed", 999), { id: `msg_${run}_dup` });
  assert.equal(again.json().duplicate, true);
  const u = await user(id);
  assert.equal(u.name, "Asha");
  assert.equal(u.email, "asha@example.com");
  assert.equal(u.staff, true);
});

test("a bad signature is rejected and nothing is stored", async () => {
  const id = `user_${run}_bad`;
  const res = await deliver(userEvt("user.created", id, "Mallory", 100), { badSig: true });
  assert.equal(res.statusCode, 400);
  assert.equal(await user(id), undefined);
});

test("an older update arriving late does not overwrite a newer one", async () => {
  const id = `user_${run}_order`;
  await deliver(userEvt("user.updated", id, "Newer", 200));
  await deliver(userEvt("user.updated", id, "Older", 100));
  assert.equal((await user(id)).name, "Newer");
});

test("a deleted user stays deleted even if a stale update comes after", async () => {
  const id = `user_${run}_del`;
  await deliver(userEvt("user.created", id, "Gone", 100));
  await deliver({ type: "user.deleted", object: "event", data: { id, object: "user", deleted: true } });
  await deliver(userEvt("user.updated", id, "Zombie", 150));
  const u = await user(id);
  assert.ok(u.deletedAt);
  assert.equal(u.name, "Gone");
});

test("teams and memberships: create, role change, removal", async () => {
  const org = `org_${run}`;
  const mem = `orgmem_${run}`;
  const membership = (type: string, r: string, updatedAt: number) => ({
    type,
    object: "event",
    data: { id: mem, object: "organization_membership", role: r, organization: { id: org, name: "Acme" }, public_user_data: { user_id: `user_${run}_a` }, created_at: 1_000, updated_at: updatedAt },
  });
  await deliver({ type: "organization.created", object: "event", data: { id: org, object: "organization", name: "Acme", created_at: 1_000, updated_at: 100 } });
  await deliver(membership("organizationMembership.created", "org:admin", 100));
  await deliver(membership("organizationMembership.updated", "org:member", 200));
  let [m] = await db.select().from(memberships).where(eq(memberships.id, mem));
  assert.equal(m.role, "member");
  assert.equal(m.orgId, org);
  await deliver(membership("organizationMembership.deleted", "org:member", 300));
  [m] = await db.select().from(memberships).where(eq(memberships.id, mem));
  assert.ok(m.deletedAt);
  const [o] = await db.select().from(organizations).where(eq(organizations.id, org));
  assert.equal(o.name, "Acme");
});
