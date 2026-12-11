"use client";

import { motion } from "motion/react";
import Link from "next/link";
import { useEffect } from "react";
import { EASE_OUT } from "@/components/motion";
import { KpiRow, PageTitle, PanelHead, type Kpi } from "@/components/console/parts";
import { ADMIN } from "@/components/console/nav";
import { LoadError } from "@/components/shell/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { money } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { dayTime } from "@/lib/format";
import { useAdminJobs, useAdminStats } from "@/stores";
import type { AdminStats } from "@vps/types";

function kpis(s: AdminStats): Kpi[] {
  return [
    {
      label: "MRR",
      value: money(s.mrr),
      tone: "ok",
      note: `${s.mrrChange > 0 ? "+" : ""}${s.mrrChange}% on last month`,
    },
    {
      label: "Active instances",
      value: s.activeInstances,
      tone: "info",
      note: `${s.users} users`,
    },
    {
      label: "Signups, 30 days",
      value: s.signups30d,
      tone: "info",
      note: `${s.trialConversion}% of trials convert`,
    },
    {
      label: "Job failures, 7 days",
      value: s.jobFailureRate7d,
      decimals: 1,
      unit: "%",
      tone: s.jobFailureRate7d > 5 ? "bad" : "warn",
      note: `Churn ${s.churn30d}% in 30 days`,
    },
  ];
}

export function AdminOverview() {
  const stats = useAdminStats((s) => s.data);
  const status = useAdminStats((s) => s.status);
  const error = useAdminStats((s) => s.error);
  const load = useAdminStats((s) => s.load);
  const jobs = useAdminJobs((s) => s.data);
  const loadJobs = useAdminJobs((s) => s.load);
  const now = useNow();
  useEffect(() => {
    load();
    loadJobs();
  }, [load, loadJobs]);

  const title = <PageTitle title="Platform" sub="Revenue, growth and the health of every server we run." />;
  if (status === "error" && !stats)
    return (
      <>
        {title}
        <LoadError what="platform stats" message={error} retry={load} />
      </>
    );
  const failed = jobs?.filter((j) => j.status === "failed").slice(0, 5);

  return (
    <>
      {title}
      <KpiRow items={stats ? kpis(stats) : null} />
      <div className="mt-6 grid grid-cols-[2fr_1fr] border-t border-l border-line max-[1180px]:grid-cols-1">
        <div className="min-w-0 border-r border-b border-line p-6">
          <PanelHead title="Monthly recurring revenue" extra={<span className="label">Last 12 months</span>} />
          {stats ? (
            <Bars data={stats.mrrHistory.map((m) => m.mrr)} labels={stats.mrrHistory.map((m) => m.month)} format={(v) => money(v)} />
          ) : (
            <Skeleton className="h-[200px] w-full" />
          )}
        </div>
        <div className="min-w-0 border-r border-b border-line p-6">
          <PanelHead title="Signups per week" extra={<span className="label">12 weeks</span>} />
          {stats ? (
            <Bars
              data={stats.signupsWeekly}
              labels={stats.signupsWeekly.map((_, n) => (n % 3 === 0 ? `W${n + 1}` : ""))}
              format={String}
              accent="var(--blueberry)"
              W={380}
            />
          ) : (
            <Skeleton className="h-[200px] w-full" />
          )}
        </div>
      </div>
      <div className="grid grid-cols-3 border-l border-line max-[1180px]:grid-cols-1">
        <div className="border-r border-b border-line p-6">
          <PanelHead title="Instances by app" />
          {stats ? <Breakdown rows={stats.byApp} /> : <Skeleton className="h-40 w-full" />}
        </div>
        <div className="border-r border-b border-line p-6">
          <PanelHead title="Instances by region" />
          {stats ? <Breakdown rows={stats.byRegion} /> : <Skeleton className="h-40 w-full" />}
        </div>
        <div className="border-r border-b border-line p-6">
          <PanelHead title="Failed jobs" href={`${ADMIN}/jobs`} />
          {!failed ? (
            <Skeleton className="h-40 w-full" />
          ) : failed.length === 0 ? (
            <p className="text-sm text-dim">Nothing failed. Good.</p>
          ) : (
            <ul className="border-t border-line">
              {failed.map((j) => (
                <li key={j.id} className="border-b border-line py-2.5">
                  <Link href={`${ADMIN}/jobs/${j.id}`} className="block hover:text-paper">
                    <span className="flex justify-between gap-3 text-sm">
                      <span className="font-semibold">
                        {j.kind} {j.instanceName && <span className="font-normal text-dim">· {j.instanceName}</span>}
                      </span>
                      <span className="font-mono text-xs text-dim">{now ? dayTime(j.createdAt, now) : ""}</span>
                    </span>
                    <span className="block truncate text-xs text-bad">{j.error}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  );
}

function Bars({
  data,
  labels,
  format,
  accent = "var(--yellow)",
  W = 720,
}: {
  data: number[];
  labels: string[];
  format: (v: number) => string;
  accent?: string;
  W?: number;
}) {
  const H = 180;
  const max = Math.max(1, ...data);
  const bw = W / data.length;
  return (
    <svg viewBox={`0 0 ${W} ${H + 24}`} className="w-full" role="img" aria-label={`Latest ${format(data[data.length - 1])}, peak ${format(max)}`}>
      <line x1={0} x2={W} y1={H} y2={H} stroke="var(--line)" />
      {data.map((v, n) => {
        const h = Math.max(1, (v / max) * (H - 24));
        const last = n === data.length - 1;
        return (
          <g key={n}>
            <motion.rect
              data-reveal
              x={n * bw + bw * 0.14}
              width={bw * 0.72}
              y={H - h}
              height={h}
              fill={last ? accent : "var(--paper)"}
              fillOpacity={last ? 1 : 0.2 + (n / data.length) * 0.35}
              initial={{ scaleY: 0 }}
              animate={{ scaleY: 1 }}
              style={{ originY: 1, transformBox: "fill-box" }}
              transition={{
                duration: 0.8,
                ease: EASE_OUT,
                delay: 0.2 + n * 0.04,
              }}
            >
              <title>{`${labels[n] || `#${n + 1}`}: ${format(v)}`}</title>
            </motion.rect>
            {last && (
              <text x={n * bw + bw / 2} y={H - h - 8} textAnchor="middle" fill="var(--paper)" fontSize="13" fontWeight="600">
                {format(v)}
              </text>
            )}
            {labels[n] && (
              <text x={n * bw + bw / 2} y={H + 17} textAnchor="middle" fill="var(--dim)" fontSize="11" fontFamily="var(--font-geist-mono)">
                {labels[n]}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function Breakdown({ rows }: { rows: { name: string; count: number }[] }) {
  const total = rows.reduce((s, r) => s + r.count, 0) || 1;
  const max = Math.max(1, ...rows.map((r) => r.count));
  if (!rows.length) return <p className="text-sm text-dim">No instances yet.</p>;
  return (
    <ul className="grid gap-3.5">
      {rows.slice(0, 6).map((r, n) => (
        <li key={r.name}>
          <div className="flex justify-between gap-3 text-sm">
            <span>{r.name}</span>
            <span className="font-mono text-dim">
              {r.count} <span className="text-xs">({Math.round((r.count / total) * 100)}%)</span>
            </span>
          </div>
          <div className="mt-1.5 h-1.5 bg-raised-2">
            <motion.i
              data-reveal
              className="block h-full origin-left bg-paper"
              style={{ width: `${(r.count / max) * 100}%` }}
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{
                duration: 1,
                ease: EASE_OUT,
                delay: 0.3 + n * 0.05,
              }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
