// Finishes the customer's Stop, Start and Restart. The API flips the switch (instances.power, restartCount); address.ts
// turns that into what the agent is told; here the job is closed once the agent has done it and, for Start and Restart,
// the app answers again.
import { and, eq, inArray, instanceJobs, instances, isNull, servers, templateVersions, type Db } from "@vps/db";
import { checkTemplate } from "@vps/templates";
import { answers, type AddressOptions } from "./address.ts";

/** A job still not finished after this long has failed. */
const GIVE_UP_MS = 10 * 60_000;

export async function lifecycle(db: Db, opts: AddressOptions) {
  const now = (opts.now ?? Date.now)();
  const rows = await db
    .select({ s: servers, i: instances, job: instanceJobs, template: templateVersions.text })
    .from(servers)
    .innerJoin(instances, eq(instances.id, servers.instanceId))
    .innerJoin(templateVersions, eq(templateVersions.id, instances.templateVersionId))
    .innerJoin(instanceJobs, and(eq(instanceJobs.instanceId, servers.instanceId), inArray(instanceJobs.kind, ["stop", "start", "restart", "restore"]), eq(instanceJobs.status, "running")))
    .where(and(eq(servers.status, "active"), isNull(instances.deletedAt), opts.only ? inArray(servers.instanceId, opts.only) : undefined));

  for (const { s, i, job, template } of rows) {
    try {
      const kind = job.kind as "stop" | "start" | "restart" | "restore";
      // a restore: the agent has said it is done once only the last step (the health check) is left
      const followed = kind === "restore" ? job.steps.length > 1 && job.steps[job.steps.length - 1].state === "running" && job.steps[job.steps.length - 2].state === "done" : !!s.desired && s.appliedRevision === s.desired.revision;
      let healthy = false;
      if (followed && kind !== "stop" && s.hostname) {
        const status = await (opts.reach ?? answers)(`https://${s.hostname}${checkTemplate(template).info?.healthPath ?? "/"}`);
        healthy = status !== null && status < 400;
      }
      const finished = kind === "stop" ? followed : healthy;
      // a restore of a big backup can take hours: the agent is trusted to report (a day at most, see failStaleBackups);
      // only the wait for the app to answer is timed, from when the agent said it was done
      if (kind === "restore" && !followed) continue;
      const since = kind === "restore" ? (job.waitingSince ?? job.startedAt).getTime() : job.startedAt.getTime();
      if (!finished && now - since < GIVE_UP_MS) {
        // the agent has done its part: show the health check as the step in progress
        if (followed && kind !== "stop" && kind !== "restore") await db.update(instanceJobs).set({ steps: job.steps.map((x, n) => ({ ...x, state: n === 0 ? ("done" as const) : ("running" as const) })) }).where(eq(instanceJobs.id, job.id));
        continue;
      }
      await db.transaction(async (tx) => {
        const steps = job.steps.map((x) => ({ ...x, state: finished ? ("done" as const) : x.state === "running" ? ("failed" as const) : x.state }));
        const note = finished ? null : kind === "stop" ? "The app did not stop in time." : kind === "restore" ? "The data was restored but the app did not answer. Try restarting it." : "The app did not answer in time. Try restarting it.";
        await tx.update(instanceJobs).set({ steps, status: finished ? "done" : "failed", note, finishedAt: new Date(now) }).where(eq(instanceJobs.id, job.id));
        if (finished) await tx.update(instances).set(kind === "stop" ? { status: "stopped", health: "unknown" } : { status: "running", health: "healthy" }).where(eq(instances.id, i.id));
        // a switch that did not take goes back, so what we show and what runs agree
        else if (kind !== "restart" && kind !== "restore") await tx.update(instances).set({ power: kind === "stop" ? "on" : "off" }).where(eq(instances.id, i.id));
        else await tx.update(instances).set({ health: "down" }).where(eq(instances.id, i.id));
      });
    } catch (e) {
      opts.log?.(`could not finish ${job.kind} for ${s.instanceId}: ${e instanceof Error ? e.message : e}`);
    }
  }
}
