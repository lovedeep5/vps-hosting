// Watches running apps. Once a minute every running instance's health path is asked over https: three failed checks in
// a row make its health "down", one answer makes it healthy again. Each answer is also a sample for the Metrics tab.
import { and, eq, inArray, instanceJobs, instanceMetrics, instances, isNull, lt, servers, templateVersions, type Db } from "@vps/db";
import { checkTemplate } from "@vps/templates";
import { answers, type AddressOptions } from "./address.ts";

/** Failed checks in a row before an app counts as down. */
export const FAILURES_TO_DOWN = 3;
const KEEP_METRICS_MS = 24 * 3600_000;
/** Uploaded logs are kept this long. */
const KEEP_LOGS_MS = 5 * 60_000;

export async function watchHealth(db: Db, opts: AddressOptions = {}) {
  const now = (opts.now ?? Date.now)();
  const rows = await db
    .select({ i: instances, s: servers, template: templateVersions.text })
    .from(instances)
    .innerJoin(servers, and(eq(servers.instanceId, instances.id), eq(servers.status, "active")))
    .innerJoin(templateVersions, eq(templateVersions.id, instances.templateVersionId))
    .where(and(eq(instances.status, "running"), eq(instances.power, "on"), isNull(instances.deletedAt), opts.only ? inArray(instances.id, opts.only) : undefined));
  // an app being restarted or set up is not "down"
  const busy = new Set((await db.select({ id: instanceJobs.instanceId }).from(instanceJobs).where(eq(instanceJobs.status, "running"))).map((j) => j.id));

  for (const { i, s, template } of rows) {
    if (!s.hostname || busy.has(i.id) || !s.desired || s.appliedRevision !== s.desired.revision) continue;
    try {
      const began = Date.now();
      const status = await (opts.reach ?? answers)(`https://${s.hostname}${checkTemplate(template).info?.healthPath ?? "/"}`);
      const up = status !== null && status < 400;
      const at = new Date(Math.floor(now / 60_000) * 60_000);
      const sample = { responseMs: up ? Date.now() - began : null, up };
      await db.insert(instanceMetrics).values({ instanceId: i.id, at, ...sample }).onConflictDoUpdate({ target: [instanceMetrics.instanceId, instanceMetrics.at], set: sample });
      if (up) {
        if (i.healthFailures || i.health !== "healthy") await db.update(instances).set({ health: "healthy", healthFailures: 0, downSince: null }).where(eq(instances.id, i.id));
        continue;
      }
      const failures = i.healthFailures + 1;
      const down = failures >= FAILURES_TO_DOWN;
      await db
        .update(instances)
        .set({ healthFailures: failures, ...(down && i.health !== "down" ? { health: "down", downSince: new Date(now) } : {}) })
        .where(eq(instances.id, i.id));
      if (down && i.health !== "down") opts.log?.(`${i.id} is down`);
    } catch (e) {
      opts.log?.(`health check of ${i.id} failed to run: ${e instanceof Error ? e.message : e}`);
    }
  }

  await db.delete(instanceMetrics).where(lt(instanceMetrics.at, new Date(now - KEEP_METRICS_MS)));
  await db.update(servers).set({ logs: null }).where(lt(servers.logsAt, new Date(now - KEEP_LOGS_MS)));
}
