import type { Job } from "bullmq";
import type { Db } from "@vps/db";
import { provisionFake } from "./provision.ts";

export type Handler = (job: Job, ctx: { db: Db }) => Promise<unknown>;

/** Job handlers by topic. Handlers must be idempotent: a job can run more than once. */
export const handlers: Record<string, Handler> = {
  // health probe: proves outbox -> relay -> queue -> worker works end to end
  "system.ping": async (job) => ({ pong: true, at: new Date().toISOString(), echo: job.data }),
  // an order was paid: set the instance up. The fake provider stands in until real servers arrive in Phase 3.
  "instance.ordered": async (job, { db }) => provisionFake(db, String(job.data?.instanceId)),
  // always fails, to exercise retries and the dead-letter queue
  "system.fail": async () => {
    throw new Error("system.fail always fails");
  },
};
