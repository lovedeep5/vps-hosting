import type { Job } from "bullmq";

export type Handler = (job: Job) => Promise<unknown>;

/** Job handlers by topic. Handlers must be idempotent: a job can run more than once. */
export const handlers: Record<string, Handler> = {
  // health probe: proves outbox -> relay -> queue -> worker works end to end
  "system.ping": async (job) => ({ pong: true, at: new Date().toISOString(), echo: job.data }),
  // an order was paid. Real servers arrive in Phase 3; for now the order is only recorded.
  "instance.ordered": async (job) => ({ noted: true, instanceId: job.data?.instanceId }),
  // always fails, to exercise retries and the dead-letter queue
  "system.fail": async () => {
    throw new Error("system.fail always fails");
  },
};
