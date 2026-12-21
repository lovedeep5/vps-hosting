// The automatic test of a template version: a throwaway server, the app installed the way a customer's would be,
// checked over https, memory measured once it has settled, then the server and its name removed. A pass marks a draft
// "tested". Runs one test at a time from the worker's own loop, since a test takes minutes.
import { randomBytes } from "node:crypto";
import { and, asc, auditLog, eq, lt, ne, plans, servers, settings, sqlTag, templateTests, templateVersions, type Db } from "@vps/db";
import { checkTemplate, deployment, secretNames } from "@vps/templates";
import { answers } from "./address.ts";
import type { Dns } from "./cloudflare.ts";
import { desiredSealed } from "./desired.ts";
import { firstBoot } from "./first-boot.ts";
import { NoCapacity, type Cloud } from "./servers.ts";

/** Less than this much memory left once the app has settled: the smallest plan is too small for it. */
const MIN_FREE_MB = 100;
/** A test not finished after this long was interrupted. */
const GIVE_UP_MS = 45 * 60_000;

export interface TestOptions {
  dns?: Dns;
  /** SECRETS_KEY */
  secretsKey?: string;
  agentUrl?: string;
  now?: () => number;
  /** between checks of the server; tests use 1 */
  pollMs?: number;
  /** how long the app runs before memory is read */
  settleMs?: number;
  /** shrinks every wait for a server (tests use a small number) */
  waitScale?: number;
  reach?: (url: string) => Promise<number | null>;
  log?: (m: string) => void;
}

type Test = typeof templateTests.$inferSelect;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const scale = () => Number(process.env.FAKE_STEP_SCALE ?? "1");

/** Picks up what is waiting and runs it. Does nothing when there is nothing to do. */
export async function runTemplateTests(db: Db, cloud: Cloud | null, opts: TestOptions = {}) {
  const now = opts.now ?? Date.now;
  // an interrupted test is failed; the reconcile loop removes whatever server it left
  const stale = await db
    .update(templateTests)
    .set({ status: "failed", error: "The test was interrupted.", finishedAt: new Date(now()) })
    .where(and(eq(templateTests.status, "running"), lt(templateTests.startedAt, new Date(now() - GIVE_UP_MS))))
    .returning({ id: templateTests.id });
  for (const { id } of stale) opts.log?.(`test ${id} was interrupted`);

  const test = await claim(db, !!cloud, now);
  if (!test) return;
  try {
    await (cloud ? real(db, cloud, test, opts) : simulate(db, test));
  } catch (e) {
    await finish(db, test, now, { error: e instanceof Error ? e.message : String(e) });
  }
}

/** The oldest waiting test, marked running; none while the server limit or the pause says no. */
async function claim(db: Db, isReal: boolean, now: () => number): Promise<Test | null> {
  return db.transaction(async (tx) => {
    await tx.execute(sqlTag`select pg_advisory_xact_lock(727004)`); // the same lock as creating servers: the limit is shared
    const [next] = await tx.select().from(templateTests).where(eq(templateTests.status, "queued")).orderBy(asc(templateTests.createdAt)).limit(1);
    if (!next) return null;
    if (isReal) {
      const [conf] = await tx.select().from(settings).where(eq(settings.key, "servers"));
      const [{ n }] = await tx.select({ n: sqlTag<number>`count(*)::int` }).from(servers).where(ne(servers.status, "deleted"));
      if (conf?.value.paused || (conf?.value.limit !== undefined && n >= conf.value.limit)) {
        await tx.update(templateTests).set({ note: "Waiting for a free server. The limit or the pause is set in Providers." }).where(eq(templateTests.id, next.id));
        return null;
      }
    }
    const [claimed] = await tx.update(templateTests).set({ status: "running", note: null, startedAt: new Date(now()), simulated: !isReal }).where(eq(templateTests.id, next.id)).returning();
    return claimed;
  });
}

const setStep = (db: Db, test: Test, steps: Test["steps"], at: number, state: Test["steps"][number]["state"]) => {
  steps[at].state = state;
  return db.update(templateTests).set({ steps }).where(eq(templateTests.id, test.id));
};

/** Closes the test. A pass also marks a draft version tested. */
async function finish(db: Db, test: Test, now: () => number, outcome: { error: string } | { result: NonNullable<Test["result"]> }) {
  const [latest] = await db.select().from(templateTests).where(eq(templateTests.id, test.id));
  const steps = latest.steps.map((s) => (s.state === "running" ? { ...s, state: ("error" in outcome ? "failed" : "done") as "failed" | "done" } : s));
  await db.transaction(async (tx) => {
    await tx
      .update(templateTests)
      .set({ status: "result" in outcome ? "passed" : "failed", steps, finishedAt: new Date(now()), ...("error" in outcome ? { error: outcome.error } : { result: outcome.result }) })
      .where(eq(templateTests.id, test.id));
    if ("result" in outcome) {
      const moved = await tx.update(templateVersions).set({ status: "tested", updatedAt: new Date(now()) }).where(and(eq(templateVersions.id, test.versionId), eq(templateVersions.status, "draft"))).returning({ n: templateVersions.number });
      if (moved.length) await tx.insert(auditLog).values({ by: "system", action: "template.tested", targetType: "app", targetId: test.appId, detail: `version ${moved[0].n}, tested automatically` });
    }
  });
}

/** Without a provider (local development, CI): a made-up pass, marked as simulated everywhere it is shown. */
async function simulate(db: Db, test: Test) {
  const [v] = await db.select().from(templateVersions).where(eq(templateVersions.id, test.versionId));
  const info = checkTemplate(v.text).info;
  if (!info) throw new Error("The template does not pass the checks.");
  const [plan] = await db.select().from(plans).where(eq(plans.size, info.minSize));
  const steps = test.steps.map((s) => ({ ...s }));
  for (let n = 0; n < steps.length; n++) {
    if (n > 0) await setStep(db, test, steps, n - 1, "done");
    await setStep(db, test, steps, n, "running");
    await sleep(1500 * scale());
  }
  const total = Math.round((plan?.memoryGb ?? 1) * 1024 * 0.94);
  await finish(db, test, Date.now, { result: { secondsToHealthy: 0, memoryTotalMb: total, memoryAvailableMb: Math.round(total / 2), swapUsedMb: 0, diskFreeGb: Math.round((plan?.diskGb ?? 25) * 0.8), size: info.minSize } });
}

async function real(db: Db, cloud: Cloud, test: Test, opts: TestOptions) {
  const now = opts.now ?? Date.now;
  const poll = opts.pollMs ?? 5000;
  const dns = opts.dns;
  const agentUrl = opts.agentUrl ?? process.env.AGENT_API_URL ?? "";
  const key = opts.secretsKey ?? process.env.SECRETS_KEY;
  if (!dns) throw new Error("Testing needs a DNS provider.");
  const [v] = await db.select().from(templateVersions).where(eq(templateVersions.id, test.versionId));
  const info = checkTemplate(v.text).info;
  if (!info) throw new Error("The template does not pass the checks.");
  const [plan] = await db.select().from(plans).where(eq(plans.size, info.minSize));
  if (!plan) throw new Error(`There is no ${info.minSize} plan to test on.`);

  const steps = test.steps.map((s) => ({ ...s }));
  const step = (n: number, state: "running" | "done") => setStep(db, test, steps, n, state);
  /** Checks until `done` returns something, at most `minutes`; throws `timeout` after that. */
  const until = async <T>(done: () => Promise<T | null | undefined | false>, minutes: number, timeout: string): Promise<T> => {
    for (let i = 0; i < Math.ceil((minutes * 60_000 * (opts.waitScale ?? 1)) / poll); i++) {
      const found = await done();
      if (found) return found;
      await sleep(poll);
    }
    throw new Error(timeout);
  };
  const short = test.id.toLowerCase().replace(/[^a-z0-9]/g, "").slice(-10);
  const serverId = `srv_${crypto.randomUUID()}`;
  const instanceKey = `test_${test.id}`;
  const server = () => db.select().from(servers).where(eq(servers.id, serverId)).then((r) => r[0]);
  let providerId: string | null = null;
  let recordId: string | null = null;

  try {
    await step(0, "running");
    const token = randomBytes(32).toString("base64url");
    await db.insert(servers).values({ id: serverId, instanceId: instanceKey, provider: "digitalocean", name: `vt-${short}`, registrationToken: token, updatedAt: new Date(now()) });
    providerId = await cloud.create({ name: `vt-${short}`, region: "us", cpu: plan.cpu, memoryGb: plan.memoryGb, diskGb: plan.diskGb, userData: firstBoot(agentUrl, token) }).catch((e) => {
      throw e instanceof NoCapacity ? e : new Error(`The provider could not create the server: ${e instanceof Error ? e.message : e}`);
    });
    await db.update(servers).set({ providerId }).where(eq(servers.id, serverId));
    const ip = await until(() => cloud.ip(providerId!), 6, "The server did not get an address in time.");
    const host = `tt-${short}.${dns.base}`;
    // the name before the agent hears of the app: a certificate asked for too early fails
    recordId = await dns.upsert(host, ip);
    const secrets = Object.fromEntries(secretNames(v.text).map((n) => [n, randomBytes(24).toString("base64url")]));
    const compose = deployment(v.text, { host, timeZone: "UTC", secrets, env: [] });
    await db.update(servers).set({ ip, status: "active", hostname: host, dnsRecordId: recordId, desired: await desiredSealed(compose, key), updatedAt: new Date(now()) }).where(eq(servers.id, serverId));
    await step(0, "done");

    await step(1, "running");
    await until(async () => (await server()).lastSeenAt, 10, "The agent on the new server never checked in.");
    await step(1, "done");

    await step(2, "running");
    const began = Date.now();
    const applied = async () => {
      const s = await server();
      return s.desired && s.appliedRevision === s.desired.revision;
    };
    await until(applied, 15, `The app could not be installed.${(await server()).agentError ? ` ${(await server()).agentError}` : ""}`);
    await step(2, "done");

    await step(3, "running");
    const url = `https://${host}${info.healthPath ?? "/"}`;
    const healthy = async () => {
      const status = await (opts.reach ?? answers)(url);
      return status !== null && status < 400;
    };
    await until(healthy, 10, "The app never answered over https.");
    const secondsToHealthy = Math.round((Date.now() - began) / 1000);
    await step(3, "done");

    await step(4, "running");
    await sleep(opts.settleMs ?? 120_000);
    if (!(await healthy())) throw new Error("The app answered, then stopped answering while it settled.");
    // the agent's reading from after the settling time
    const settled = new Date(now());
    const stats = await until(async () => {
      const s = await server();
      return s.lastSeenAt && s.lastSeenAt >= settled && s.stats ? s.stats : null;
    }, 2, "The agent did not report memory.");
    if (stats.memoryAvailableMb < MIN_FREE_MB) {
      throw new Error(`Only ${stats.memoryAvailableMb} MB of memory is left on the ${info.minSize} plan (${stats.swapUsedMb} MB of swap in use). Raise the smallest plan.`);
    }
    await step(4, "done");
    await step(5, "running");
    await cleanUp().catch(() => {}); // a leftover is removed by the reconcile loop; the test itself passed
    await finish(db, test, now, { result: { secondsToHealthy, memoryTotalMb: stats.memoryTotalMb, memoryAvailableMb: stats.memoryAvailableMb, swapUsedMb: stats.swapUsedMb, diskFreeGb: stats.diskFreeGb, size: info.minSize } });
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await finish(db, test, now, { error });
    await cleanUp().catch(() => {}); // anything left is removed by the reconcile loop
  }

  /** The name and the server, each safe to repeat. */
  async function cleanUp() {
    if (recordId) await dns!.remove(recordId);
    recordId = null;
    if (providerId || (await cloud.find(`vt-${short}`))) await cloud.destroy(providerId ?? (await cloud.find(`vt-${short}`))!);
    await db.update(servers).set({ status: "deleted", deletedAt: new Date(now()) }).where(eq(servers.id, serverId));
  }
}
