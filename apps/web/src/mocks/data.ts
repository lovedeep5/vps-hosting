// Fake data for Phase U. Only api/ may import this file.
// Times are built relative to `now` (passed in at request time, never at module load or render).
import type { Account, BillingSummary, Instance, UsagePoint, UsageSummary } from "@/types";

const min = 60_000;
const hour = 60 * min;

function lastNight(now: number, hourOfDay = 3) {
  const d = new Date(now);
  d.setHours(hourOfDay, 0, 0, 0);
  if (d.getTime() > now) d.setDate(d.getDate() - 1);
  return d.toISOString();
}

export function mockInstances(now: number): Instance[] {
  const germany = { code: "de-fsn", name: "Germany" };
  return [
    {
      id: "ins_analytics",
      name: "analytics",
      appId: "umami",
      appName: "Umami",
      size: "small",
      region: germany,
      domain: "analytics.yourbrand.com",
      status: "running",
      health: "down",
      downSince: new Date(now - 12 * min).toISOString(),
      lastBackupAt: lastNight(now),
      monthlyPrice: 700,
    },
    {
      id: "ins_status",
      name: "status-page",
      appId: "uptime-kuma",
      appName: "Uptime Kuma",
      size: "small",
      region: germany,
      domain: "status.example.com",
      status: "running",
      health: "healthy",
      updateAvailable: { from: "1.23.13", to: "2.0.0" },
      lastBackupAt: lastNight(now),
      monthlyPrice: 700,
    },
    {
      id: "ins_blog",
      name: "my-blog",
      appId: "ghost",
      appName: "Ghost",
      size: "medium",
      region: germany,
      domain: "my-blog.yourbrand.com",
      status: "running",
      health: "healthy",
      lastBackupAt: lastNight(now),
      monthlyPrice: 1300,
    },
  ];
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

export function mockBilling(now: number, empty: boolean): BillingSummary {
  const next = new Date(now);
  next.setMonth(next.getMonth() + 1, 1);
  const ymd = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-01`;
  return { currency: "USD", monthlyTotal: empty ? 0 : 2700, nextInvoiceAt: ymd };
}

export const mockAccount: Account = { id: "usr_1", name: "Lovedeep", email: "you@example.com" };
