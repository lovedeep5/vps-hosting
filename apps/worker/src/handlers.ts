import type { Job } from "bullmq";
import type { Db } from "@vps/db";
import { cloudflare, type Dns } from "./cloudflare.ts";
import { digitalOcean } from "./digitalocean.ts";
import { provisionFake } from "./provision.ts";
import { provisionReal, type Cloud } from "./servers.ts";

export type Handler = (job: Job, ctx: { db: Db; cloud: Cloud | null }) => Promise<unknown>;

/** Real servers when PROVISIONER=digitalocean; otherwise setup is simulated. */
export function cloudFromEnv(): Cloud | null {
  if (process.env.PROVISIONER !== "digitalocean") return null;
  const token = process.env.DIGITALOCEAN_TOKEN;
  if (!token) throw new Error("PROVISIONER=digitalocean needs DIGITALOCEAN_TOKEN.");
  if (!process.env.AGENT_API_URL) throw new Error("PROVISIONER=digitalocean needs AGENT_API_URL, the address new servers reach the API at.");
  return digitalOcean(token, process.env.DIGITALOCEAN_SSH_KEY_ID);
}

/** Real servers need a name each, so real mode needs Cloudflare too. */
export function dnsFromEnv(): Dns {
  const { CLOUDFLARE_TOKEN, BASE_DOMAIN } = process.env;
  if (!CLOUDFLARE_TOKEN || !BASE_DOMAIN) throw new Error("PROVISIONER=digitalocean needs CLOUDFLARE_TOKEN and BASE_DOMAIN.");
  if ((process.env.SECRETS_KEY?.length ?? 0) < 32) throw new Error("PROVISIONER=digitalocean needs SECRETS_KEY, at least 32 characters.");
  return cloudflare(CLOUDFLARE_TOKEN, BASE_DOMAIN);
}

/** Job handlers by topic. Handlers must be idempotent: a job can run more than once. */
export const handlers: Record<string, Handler> = {
  // health probe: proves outbox -> relay -> queue -> worker works end to end
  "system.ping": async (job) => ({ pong: true, at: new Date().toISOString(), echo: job.data }),
  // an order was paid: set the instance up
  "instance.ordered": async (job, { db, cloud }) => (cloud ? provisionReal(db, cloud, String(job.data?.instanceId)) : provisionFake(db, String(job.data?.instanceId))),
  // always fails, to exercise retries and the dead-letter queue
  "system.fail": async () => {
    throw new Error("system.fail always fails");
  },
};
