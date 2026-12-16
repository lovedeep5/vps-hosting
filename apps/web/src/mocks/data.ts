import { startingApps } from "@vps/types/seed";
// Fake data for Phase U. Only api/ may import this file.
// Times are built relative to `now` (passed in at request time, never at module load or render).
import type { Account, ActivityEvent, CatalogApp, UsagePoint, UsageSummary } from "@vps/types";

const min = 60_000;
const hour = 60 * min;

function lastNight(now: number, hourOfDay = 3) {
  const d = new Date(now);
  d.setHours(hourOfDay, 0, 0, 0);
  if (d.getTime() > now) d.setDate(d.getDate() - 1);
  return d.toISOString();
}

const CPU = [22, 25, 18, 30, 42, 38, 55, 48, 35, 28, 33, 26, 18];
const MEM = [38, 39, 41, 41, 40, 43, 46, 44, 42, 41, 40, 40, 41];

function series(now: number, cpu: number[], mem: number[], dayOffset: number): UsagePoint[] {
  const step = (24 * hour) / (cpu.length - 1);
  const start = now - 24 * hour - dayOffset * 24 * hour;
  return cpu.map((c, i) => ({ at: new Date(start + i * step).toISOString(), cpu: c, memory: mem[i] }));
}

export function mockUsage(now: number): UsageSummary {
  return {
    today: series(now, CPU, MEM, 0),
    yesterday: series(
      now,
      CPU.map((v) => Math.round(v * 0.45 + 6)),
      MEM.map((v) => Math.round(v * 0.9)),
      1,
    ),
    storage: [
      { instanceId: "ins_blog", name: "my-blog", usedGb: 22 },
      { instanceId: "ins_status", name: "status-page", usedGb: 14 },
      { instanceId: "ins_analytics", name: "analytics", usedGb: 26 },
    ],
    storageTotalGb: 160,
    uptime30d: 99.9,
    downtimeMinutes30d: 43,
    backupsKept: 63,
    backupRetentionDays: 21,
  };
}

export function mockEmptyUsage(now: number): UsageSummary {
  const flat = new Array(13).fill(0);
  return {
    today: series(now, flat, flat, 0),
    yesterday: series(now, flat, flat, 1),
    storage: [],
    storageTotalGb: 0,
    uptime30d: 100,
    downtimeMinutes30d: 0,
    backupsKept: 0,
    backupRetentionDays: 21,
  };
}


export const mockAccount: Account = { id: "usr_1", name: "Lovedeep", email: "you@example.com", role: "admin" };

/** Availability is worked out from the templates (see mocks/templates.ts). */
export const mockCatalog: CatalogApp[] = startingApps.map((a) => ({ ...a, available: a.id === "uptime-kuma" }));

export function mockActivity(now: number): ActivityEvent[] {
  const day = 24 * hour;
  const at = (ms: number) => new Date(now - ms).toISOString();
  return [
    { id: "ev_6", at: at(12 * min), tone: "bad", title: "analytics stopped responding", detail: "Health check failing. Restart usually fixes this.", instanceId: "ins_analytics" },
    { id: "ev_5", at: at(5 * hour), tone: "warn", title: "Update ready for status-page", detail: "Uptime Kuma 1.23.13 to 2.0.0", instanceId: "ins_status" },
    { id: "ev_4", at: lastNight(now), tone: "ok", title: "Nightly backups finished", detail: "3 instances, 312 MB in total" },
    { id: "ev_3", at: at(day + 6 * hour), tone: "info", title: "my-blog restarted", detail: "Restarted by you after changing mail settings", instanceId: "ins_blog" },
    { id: "ev_2", at: at(3 * day), tone: "ok", title: "Invoice paid", detail: "$27.00, card ending 4242" },
    { id: "ev_1", at: at(6 * day), tone: "info", title: "my-blog is live", detail: "Ghost 6.0 on Medium in Germany", instanceId: "ins_blog" },
  ];
}
