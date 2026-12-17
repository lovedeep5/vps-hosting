// From a server with an IP to an app answering over https: give it a DNS name, tell the agent to run the web front for
// that name, then watch until the address answers. Called from the reconcile loop, so every part is simply tried again.
import { and, eq, inArray, instanceJobs, instances, isNull, ne, servers, type Db } from "@vps/db";
import type { Dns } from "./cloudflare.ts";
import { frontDoor } from "./front.ts";

export interface AddressOptions {
  dns?: Dns;
  now?: () => number;
  /** true when the address answers over https; swapped out in tests */
  reach?: (host: string) => Promise<boolean>;
  only?: string[];
  log?: (m: string) => void;
}

/** A certificate error or no answer throws, so "true" means visitors can use it. */
async function answers(host: string) {
  try {
    const res = await fetch(`https://${host}/`, { redirect: "manual", signal: AbortSignal.timeout(8000) });
    return res.status < 500;
  } catch {
    return false;
  }
}

export async function address(db: Db, opts: AddressOptions) {
  const { dns, log = () => {} } = opts;
  if (!dns) return;
  const rows = await db
    .select({ s: servers, name: instances.name, job: instanceJobs })
    .from(servers)
    .innerJoin(instances, eq(instances.id, servers.instanceId))
    .innerJoin(instanceJobs, and(eq(instanceJobs.instanceId, servers.instanceId), eq(instanceJobs.kind, "provision"), eq(instanceJobs.status, "running")))
    .where(and(eq(servers.status, "active"), isNull(instances.deletedAt), ne(instances.status, "failed"), opts.only ? inArray(servers.instanceId, opts.only) : undefined));

  for (const { s, name, job } of rows) {
    try {
      // the name first: asking for a certificate before it exists fails, and too many failures are locked out
      if (!s.hostname) {
        const hostname = `${name}.${dns.base}`;
        const dnsRecordId = await dns.upsert(hostname, s.ip);
        await db
          .update(servers)
          .set({ hostname, dnsRecordId, desired: frontDoor(hostname), updatedAt: new Date((opts.now ?? Date.now)()) })
          .where(eq(servers.id, s.id));
        log(`${hostname} points at ${s.ip}`);
        continue;
      }
      // steps: 3 deploying the app, 4 certificate, 5 health (step 3.4 of the plan)
      if (!s.desired || s.appliedRevision !== s.desired.revision || job.steps[2]?.state !== "done" || job.steps[4]?.state === "done") continue;
      const reached = await (opts.reach ?? answers)(s.hostname);
      const [deploy, cert, health] = reached ? (["done", "done", "running"] as const) : (["done", "running", "pending"] as const);
      const steps: typeof job.steps = job.steps.map((x, n) => (n === 3 ? { ...x, state: deploy } : n === 4 ? { ...x, state: cert } : n === 5 ? { ...x, state: health } : x));
      await db.update(instanceJobs).set({ steps }).where(eq(instanceJobs.id, job.id));
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      await db.update(servers).set({ error }).where(eq(servers.id, s.id));
      log(`could not set up the address for ${s.instanceId}: ${error}`);
    }
  }
}
