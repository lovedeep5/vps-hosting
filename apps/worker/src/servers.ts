// Real servers: create one for a paid order, and destroy it when the order no longer needs one. Deleting, refunding
// and data expiry only change the database; the reconcile loop here notices and removes the server, so every path is
// covered and a failed delete is simply tried again.
import { randomBytes } from "node:crypto";
import { and, eq, inArray, instanceJobs, instances, isNull, lt, ne, plans, servers, settings, sqlTag, templateTests, type Db } from "@vps/db";
import { address, type AddressOptions } from "./address.ts";
import { lifecycle } from "./lifecycle.ts";
import type { Dns } from "./cloudflare.ts";
import { firstBoot } from "./first-boot.ts";

export interface ServerSpec {
  name: string;
  /** our location code */
  region: string;
  cpu: number;
  memoryGb: number;
  diskGb: number;
  userData: string;
}

/** What a provider must do. `destroy` succeeds when the server is already gone. */
export interface Cloud {
  find(name: string): Promise<string | null>;
  create(spec: ServerSpec): Promise<string>;
  ip(id: string): Promise<string | null>;
  destroy(id: string): Promise<void>;
}

/** The provider has nothing for this plan there: no point in trying again. */
export class NoCapacity extends Error {}

const ATTEMPTS = 3;
/** A creation not touched for this long was interrupted and is picked up again. */
const RETRY_AFTER_MS = 2 * 60_000;
/** How long a server we cannot find may still be on its way. */
const IN_FLIGHT_MS = 15 * 60_000;
/** A new server whose agent has not checked in by now never will. */
const CHECK_IN_MS = 15 * 60_000;
/** Nor will an app that is still not healthy this long after getting its name. */
const READY_MS = 30 * 60_000;
/** The certificate and health steps of a provision job. */
const [CERT_STEP, HEALTH_STEP] = [4, 5];
export const serverName = (instanceId: string) => `vh-${instanceId.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;

export interface Options {
  now?: () => number;
  /** between polls for the address; tests use 0 */
  pollMs?: number;
  /** where new servers reach the control plane (AGENT_API_URL) */
  agentUrl?: string;
}

const liveServer = (instanceId: string) => and(eq(servers.instanceId, instanceId), ne(servers.status, "deleted"));

/**
 * Takes this order's server one step further: waits while staff have paused or capped creation, otherwise creates it
 * (or finds the one an interrupted attempt made). Safe to run twice at once: only one caller claims the work.
 */
export async function provisionReal(db: Db, cloud: Cloud, instanceId: string, opts: Options = {}) {
  const now = opts.now ?? Date.now;
  const [job] = await db.select().from(instanceJobs).where(and(eq(instanceJobs.instanceId, instanceId), eq(instanceJobs.kind, "provision"), eq(instanceJobs.status, "running")));
  const [inst] = await db.select().from(instances).where(eq(instances.id, instanceId));
  if (!job || !inst || inst.deletedAt) return { skipped: true };

  const claim = await db.transaction(async (tx) => {
    await tx.execute(sqlTag`select pg_advisory_xact_lock(727004)`); // the limit is checked and used in one go
    const [row] = await tx.select().from(servers).where(liveServer(instanceId));
    if (row) {
      if (row.providerId && row.status === "active") return { state: "done" as const };
      if (row.updatedAt.getTime() > now() - RETRY_AFTER_MS) return { state: "busy" as const };
      await tx.update(servers).set({ updatedAt: new Date(now()) }).where(eq(servers.id, row.id));
      return { state: "mine" as const, row };
    }
    const [conf] = await tx.select().from(settings).where(eq(settings.key, "servers"));
    const [{ n }] = await tx.select({ n: sqlTag<number>`count(*)::int` }).from(servers).where(ne(servers.status, "deleted"));
    if (conf?.value.paused || (conf?.value.limit !== undefined && n >= conf.value.limit)) return { state: "wait" as const };
    const [made] = await tx
      .insert(servers)
      .values({ id: `srv_${crypto.randomUUID()}`, instanceId, provider: "digitalocean", name: serverName(instanceId), registrationToken: randomBytes(32).toString("base64url"), updatedAt: new Date(now()) })
      .returning();
    return { state: "mine" as const, row: made };
  });
  if (claim.state === "wait") {
    await db.update(instanceJobs).set({ note: "Setting up is taking longer than usual. Nothing is needed from you." }).where(eq(instanceJobs.id, job.id));
    return { waiting: true };
  }
  if (claim.state !== "mine") return { skipped: true };
  const { row } = claim;

  const steps: typeof job.steps = job.steps.map((s) => ({ ...s }));
  const save = (status: "running" | "failed" = "running") =>
    db
      .update(instanceJobs)
      .set({ steps, status, note: null, finishedAt: status === "failed" ? new Date() : null })
      .where(eq(instanceJobs.id, job.id));
  steps[1].state = "running";
  await save();
  await db.update(instances).set({ status: "provisioning" }).where(eq(instances.id, instanceId));

  try {
    const [plan] = await db.select().from(plans).where(eq(plans.size, inst.size));
    if (!plan) throw new NoCapacity(`Unknown plan ${inst.size}.`);
    // an earlier attempt may have made the server and lost the answer: never create a second one
    const providerId = row.providerId ?? (await cloud.find(row.name)) ?? (await cloud.create({ name: row.name, region: inst.region, cpu: plan.cpu, memoryGb: plan.memoryGb, diskGb: plan.diskGb, userData: firstBoot(opts.agentUrl ?? process.env.AGENT_API_URL ?? "", row.registrationToken ?? "") }));
    await db.update(servers).set({ providerId, updatedAt: new Date(now()) }).where(eq(servers.id, row.id));

    let ip: string | null = null;
    for (let i = 0; i < 60 && !ip; i++) {
      ip = await cloud.ip(providerId);
      if (!ip) await new Promise((r) => setTimeout(r, opts.pollMs ?? 5000));
    }
    if (!ip) throw new Error("The server did not get an address in time.");
    await db.update(servers).set({ ip, status: "active", error: null, updatedAt: new Date(now()) }).where(eq(servers.id, row.id));
    await db.update(instances).set({ ipv4: ip }).where(eq(instances.id, instanceId));
    steps[1].state = "done";
    steps[2].state = "running"; // finished by the agent's first check-in (apps/api/src/agent.ts)
    await save();
    return { created: providerId };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    const attempts = row.attempts + 1;
    await db.update(servers).set({ attempts, error, updatedAt: new Date(now()) }).where(eq(servers.id, row.id));
    if (!(e instanceof NoCapacity) && attempts < ATTEMPTS) return { retry: true, error };
    steps[1].state = "failed";
    await save("failed");
    // the customer picks another location or takes the refund; reconcile removes anything left behind
    await db.update(instances).set({ status: "failed" }).where(eq(instances.id, instanceId));
    return { failed: true, error };
  }
}

/**
 * Fails orders whose new server never checked in, or whose app never became healthy; the loop below then removes the
 * server. The clock starts when the server got its IP, and again when it got its name.
 */
async function failStuck(db: Db, opts: Options & AddressOptions) {
  const now = (opts.now ?? Date.now)();
  const open = await db
    .select({ s: servers, job: instanceJobs })
    .from(servers)
    .innerJoin(instances, eq(instances.id, servers.instanceId))
    .innerJoin(instanceJobs, and(eq(instanceJobs.instanceId, servers.instanceId), eq(instanceJobs.kind, "provision"), eq(instanceJobs.status, "running")))
    .where(and(eq(servers.status, "active"), lt(servers.updatedAt, new Date(now - CHECK_IN_MS)), isNull(instances.deletedAt), opts.only ? inArray(servers.instanceId, opts.only) : undefined));
  for (const { s, job } of open) {
    const why = !s.lastSeenAt
      ? "The agent never checked in."
      : opts.dns && job.steps[HEALTH_STEP]?.state !== "done" && s.updatedAt.getTime() < now - READY_MS
        ? job.steps[CERT_STEP]?.state === "done"
          ? "The app never became healthy."
          : "The address never answered over https."
        : null;
    if (!why) continue;
    const steps = job.steps.map((x) => (x.state === "running" ? { ...x, state: "failed" as const } : x));
    await db.transaction(async (tx) => {
      // the first reason is the useful one, so an earlier error is kept
      await tx.update(servers).set({ error: [why, s.error ?? s.agentError].filter(Boolean).join(" ") }).where(eq(servers.id, s.id));
      await tx.update(instanceJobs).set({ steps, status: "failed", note: null, finishedAt: new Date() }).where(eq(instanceJobs.id, job.id));
      await tx.update(instances).set({ status: "failed" }).where(eq(instances.id, s.instanceId));
    });
    opts.log?.(`${why} ${s.instanceId}`);
  }
}

/**
 * Destroys servers (and their DNS names) whose order is deleted or failed, then moves waiting and interrupted orders on. `only` limits it to
 * some instances (tests share a database).
 */
export async function reconcile(db: Db, cloud: Cloud, opts: Options & AddressOptions = {}) {
  const now = opts.now ?? Date.now;
  const log = opts.log ?? (() => {});
  await failStuck(db, opts);
  const rows = await db
    .select({ s: servers, status: instances.status, deletedAt: instances.deletedAt })
    .from(servers)
    .leftJoin(instances, eq(instances.id, servers.instanceId))
    .where(and(ne(servers.status, "deleted"), opts.only ? inArray(servers.instanceId, opts.only) : undefined));
  // a template test's server belongs to the test while it is queued or running
  const testing = new Set((await db.select({ id: templateTests.id }).from(templateTests).where(inArray(templateTests.status, ["queued", "running"]))).map((t) => `test_${t.id}`));
  for (const { s, status, deletedAt } of rows) {
    if (status !== null && !deletedAt && status !== "failed") continue;
    if (testing.has(s.instanceId)) continue;
    try {
      // the name goes first: it must never point at an address that is no longer ours
      if (s.dnsRecordId) await removeName(db, opts.dns, s.id, s.hostname, s.dnsRecordId);
      const providerId = s.providerId ?? (await cloud.find(s.name));
      if (providerId) await cloud.destroy(providerId);
      else if (s.createdAt.getTime() > now() - IN_FLIGHT_MS && status !== "failed") continue;
      await db.update(servers).set({ status: "deleted", deletedAt: new Date(now()) }).where(eq(servers.id, s.id));
      log(`server removed for ${s.instanceId}`);
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      await db.update(servers).set({ error }).where(eq(servers.id, s.id));
      log(`could not remove the server for ${s.instanceId}: ${error}`);
    }
  }

  const open = await db
    .select({ id: instanceJobs.instanceId })
    .from(instanceJobs)
    .innerJoin(instances, eq(instances.id, instanceJobs.instanceId))
    .where(and(eq(instanceJobs.kind, "provision"), eq(instanceJobs.status, "running"), ne(instances.status, "failed"), sqlTag`${instances.deletedAt} is null`, opts.only ? inArray(instances.id, opts.only) : undefined))
    .orderBy(instanceJobs.startedAt);
  for (const { id } of open) await provisionReal(db, cloud, id, opts);
  await address(db, opts);
  await lifecycle(db, opts);
}

/**
 * The limit a deployment starts with (SERVER_LIMIT), applied once. After that the admin area owns the setting.
 */
export async function startingLimit(db: Db, limit: number) {
  await db.transaction(async (tx) => {
    const [first] = await tx.insert(settings).values({ key: "servers.starting-limit", value: { limit } }).onConflictDoNothing().returning();
    if (!first) return;
    const [conf] = await tx.select().from(settings).where(eq(settings.key, "servers"));
    const value = { paused: conf?.value.paused ?? 0, limit };
    await tx.insert(settings).values({ key: "servers", value }).onConflictDoUpdate({ target: settings.key, set: { value } });
  });
}

async function removeName(db: Db, dns: Dns | undefined, serverId: string, hostname: string | null, recordId: string) {
  if (!dns) throw new Error("This server has a DNS record and no DNS provider is set up.");
  // a newer instance may have taken the name, and with it the record
  const [other] = hostname ? await db.select({ id: servers.id }).from(servers).where(and(eq(servers.hostname, hostname), ne(servers.id, serverId), ne(servers.status, "deleted"))) : [];
  if (!other) await dns.remove(recordId);
}
