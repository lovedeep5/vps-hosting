// Daily backups: once a minute, every running app whose local hour has reached its backup hour and has no backup
// for today yet is asked to back up. A day with a failed backup is not retried until tomorrow.
import { and, backups, eq, failStaleBackups, instances, isNull, ne, localDay, requestBackup, templateVersions, type Db } from "@vps/db";
import { checkTemplate } from "@vps/templates";

export async function scheduleBackups(db: Db, opts: { now?: number; secretsKey?: string; log?: (m: string) => void } = {}) {
  const now = opts.now ?? Date.now();
  await failStaleBackups(db, now);
  const rows = await db
    .select({ i: instances, template: templateVersions.text })
    .from(instances)
    .innerJoin(templateVersions, eq(templateVersions.id, instances.templateVersionId))
    .where(and(eq(instances.status, "running"), eq(instances.power, "on"), eq(instances.backupEnabled, true), isNull(instances.deletedAt)));
  let started = 0;
  for (const { i, template } of rows) {
    const { day, hour } = localDay(i.timeZone, now);
    if (hour < i.backupHour) continue;
    const [done] = await db.select({ id: backups.id }).from(backups).where(and(eq(backups.instanceId, i.id), eq(backups.day, day), ne(backups.kind, "before-restore"))).limit(1);
    if (done) continue;
    const plan = checkTemplate(template).info?.backup ?? { volumes: [], databases: [] };
    const r = await requestBackup(db, { instanceId: i.id, kind: "automatic", plan: { volumes: plan.volumes, databases: plan.databases }, secretsKey: opts.secretsKey ?? process.env.SECRETS_KEY, now });
    if (!("error" in r)) started++;
    // a refusal (busy, server silent, storage not set up) is simply tried again next minute
  }
  return started;
}
