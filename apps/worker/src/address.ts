// From a server with an IP to a running app: give it a DNS name, keep what the agent should run up to date, then watch
// until the app answers over https. Called from the reconcile loop, so every part is simply tried again.
import { and, eq, inArray, instanceJobs, instances, isNull, ne, servers, templateVersions, type Db } from "@vps/db";
import { checkTemplate } from "@vps/templates";
import type { Dns } from "./cloudflare.ts";
import { desiredFor } from "./desired.ts";

export interface AddressOptions {
  dns?: Dns;
  now?: () => number;
  /** SECRETS_KEY */
  secretsKey?: string;
  /** the status the address answers with, or null; swapped out in tests */
  reach?: (url: string) => Promise<number | null>;
  only?: string[];
  log?: (m: string) => void;
}

/** A certificate error or no answer throws, so any status means visitors can get through. */
export async function answers(url: string) {
  try {
    return (await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(8000) })).status;
  } catch {
    return null;
  }
}

export async function address(db: Db, opts: AddressOptions) {
  const { dns, log = () => {} } = opts;
  if (!dns) return;
  const rows = await db
    .select({ s: servers, i: instances, job: instanceJobs, template: templateVersions.text })
    .from(servers)
    .innerJoin(instances, eq(instances.id, servers.instanceId))
    .innerJoin(templateVersions, eq(templateVersions.id, instances.templateVersionId))
    .leftJoin(instanceJobs, and(eq(instanceJobs.instanceId, servers.instanceId), eq(instanceJobs.kind, "provision"), eq(instanceJobs.status, "running")))
    .where(and(eq(servers.status, "active"), isNull(instances.deletedAt), ne(instances.status, "failed"), opts.only ? inArray(servers.instanceId, opts.only) : undefined));

  for (const { s, i, job, template } of rows) {
    try {
      // the name first: asking for a certificate before it exists fails, and too many failures are locked out
      let host = s.hostname;
      if (!host) {
        host = `${i.name}.${dns.base}`;
        const dnsRecordId = await dns.upsert(host, s.ip);
        await db.update(servers).set({ hostname: host, dnsRecordId, updatedAt: new Date((opts.now ?? Date.now)()) }).where(eq(servers.id, s.id));
        log(`${host} points at ${s.ip}`);
      }
      // a change of variables changes the revision, and the agent applies it
      const desired = await desiredFor(db, i, template, host, opts.secretsKey ?? process.env.SECRETS_KEY);
      if (desired.revision !== s.desired?.revision) {
        await db.update(servers).set({ desired }).where(eq(servers.id, s.id));
        continue;
      }
      // setup steps: 3 deploying the app, 4 certificate, 5 health
      if (!job || s.appliedRevision !== desired.revision || job.steps[2]?.state !== "done") continue;
      const status = await (opts.reach ?? answers)(`https://${host}${checkTemplate(template).info?.healthPath ?? "/"}`);
      const healthy = status !== null && status < 400;
      const [cert, health] = healthy ? (["done", "done"] as const) : status === null ? (["running", "pending"] as const) : (["done", "running"] as const);
      const steps: typeof job.steps = job.steps.map((x, n) => (n === 3 ? { ...x, state: "done" } : n === 4 ? { ...x, state: cert } : n === 5 ? { ...x, state: health } : x));
      await db
        .update(instanceJobs)
        .set({ steps, ...(healthy ? { status: "done" as const, finishedAt: new Date() } : {}) })
        .where(eq(instanceJobs.id, job.id));
      if (healthy) await db.update(instances).set({ status: "running", health: "healthy" }).where(and(eq(instances.id, i.id), isNull(instances.deletedAt)));
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      await db.update(servers).set({ error }).where(eq(servers.id, s.id));
      log(`could not set up ${s.instanceId}: ${error}`);
    }
  }
}
