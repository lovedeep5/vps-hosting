"use client";

import { motion } from "motion/react";
import { useEffect } from "react";
import { CellReveal, EASE_OUT } from "@/components/motion";
import { Skeleton } from "@/components/ui/skeleton";
import { dayTime, longDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { IDLE, ORDERS_ONLY, useMetrics } from "@/stores";
import type { Instance, InstanceMetrics } from "@vps/types";

export function OverviewTab({ i, now }: { i: Instance; now: number | null }) {
  const entry = useMetrics((s) => s.byKey[i.id] ?? IDLE);
  const load = useMetrics((s) => s.load);
  useEffect(() => void load(i.id), [load, i.id, i.status]);
  // real servers change on their own: look again every 30 seconds while this is open
  useEffect(() => {
    if (!ORDERS_ONLY) return;
    const t = setInterval(() => void load(i.id), 30_000);
    return () => clearInterval(t);
  }, [load, i.id]);
  const m = entry.data;

  return (
    <div className="grid gap-6">
      <div className="grid grid-cols-3 border-t border-l border-line max-[860px]:grid-cols-1">
        {m ? (
          <>
            <Meter index={0} label="CPU" value={`${m.cpuPercent}%`} pct={m.cpuPercent} note={`of ${m.cpuCores} ${m.cpuCores === 1 ? "core" : "cores"}`} />
            <Meter index={1} label="Memory" value={`${m.memoryUsedGb} GB`} pct={(m.memoryUsedGb / m.memoryTotalGb) * 100} note={`of ${m.memoryTotalGb} GB`} />
            <Meter index={2} label="Disk" value={`${m.diskUsedGb} GB`} pct={(m.diskUsedGb / m.diskTotalGb) * 100} note={`of ${m.diskTotalGb} GB`} />
          </>
        ) : (
          [0, 1, 2].map((n) => (
            <div key={n} className="border-r border-b border-line p-5" aria-hidden>
              <Skeleton className="h-3 w-16" />
              <Skeleton className="mt-4 h-9 w-24" />
              <Skeleton className="mt-4 h-1.5 w-full" />
            </div>
          ))
        )}
      </div>

      <div className="grid grid-cols-[2fr_1fr] border-t border-l border-line max-[1180px]:grid-cols-1">
        <div className="min-w-0 border-r border-b border-line p-6">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-[17px]">Availability</h2>
            <span className="label">Checks answered, last 24 hours{m && m.responseMs ? `, median ${m.responseMs} ms` : ""}</span>
          </div>
          {m ? <Bars data={m.answered24h} /> : <Skeleton className="mt-6 h-[180px] w-full" />}
        </div>
        <div className="border-r border-b border-line p-6">
          <h2 className="text-[17px]">Details</h2>
          <dl className="mt-4 border-t border-line text-sm">
            <Fact k="Address">
              <a href={`https://${i.domain}`} target="_blank" rel="noreferrer" className="font-mono underline decoration-line underline-offset-4 hover:decoration-paper">
                {i.domain}
              </a>
            </Fact>
            <Fact k="IP address">
              <span className="font-mono">{i.ipv4}</span>
            </Fact>
            <Fact k="Region">
              {i.region.name}
              {i.region.city ? `, ${i.region.city}` : ""}
            </Fact>
            <Fact k="Version">
              {i.appName} {i.appVersion}
            </Fact>
            <Fact k="Last backup">{i.lastBackupAt && now ? dayTime(i.lastBackupAt, now) : "None yet"}</Fact>
            <Fact k="Created">{longDate(i.createdAt)}</Fact>
          </dl>
        </div>
      </div>
    </div>
  );
}

function Meter({ index, label, value, pct, note }: { index: number; label: string; value: string; pct: number; note: string }) {
  const p = Math.min(100, Math.max(0, pct));
  return (
    <CellReveal index={index} className="border-r border-b border-line p-5">
      <p className="label">{label}</p>
      <p className="mt-3 text-[36px] leading-none font-bold tracking-[-.04em] tabular-nums">{value}</p>
      <div className="mt-4 h-1.5 bg-raised-2">
        <motion.i
          data-reveal
          className={cn("block h-full origin-left", p > 85 ? "bg-bad" : p > 65 ? "bg-yellow" : "bg-paper")}
          style={{ width: `${p}%` }}
          initial={{ scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ duration: 1.2, ease: EASE_OUT, delay: 0.3 }}
        />
      </div>
      <p className="mt-2.5 text-sm text-dim">{note}</p>
    </CellReveal>
  );
}

function Bars({ data }: { data: InstanceMetrics["answered24h"] }) {
  const max = Math.max(1, ...data);
  const W = 720;
  const H = 180;
  const bw = W / data.length;
  return (
    <svg viewBox={`0 0 ${W} ${H + 22}`} className="mt-6 w-full" role="img" aria-label={`Share of health checks answered per hour, highest ${max} percent`}>
      {[0.5, 1].map((f) => (
        <line key={f} x1={0} x2={W} y1={H - H * f} y2={H - H * f} stroke="var(--line)" strokeDasharray="2 4" />
      ))}
      {data.map((v, n) => {
        const h = Math.max(1, (v / max) * (H - 8));
        return (
          <motion.rect
            key={n}
            data-reveal
            x={n * bw + 2}
            width={bw - 4}
            y={H - h}
            height={h}
            fill={n === data.length - 1 ? "var(--yellow)" : "var(--paper)"}
            fillOpacity={n === data.length - 1 ? 1 : 0.22 + (v / max) * 0.5}
            initial={{ scaleY: 0 }}
            animate={{ scaleY: 1 }}
            style={{ originY: 1, transformBox: "fill-box" }}
            transition={{ duration: 0.7, ease: EASE_OUT, delay: 0.2 + n * 0.02 }}
          >
            <title>{`${v} requests`}</title>
          </motion.rect>
        );
      })}
      {[0, 6, 12, 18].map((n) => (
        <text key={n} x={n * bw + 2} y={H + 16} fill="var(--dim)" fontSize="11" fontFamily="var(--font-geist-mono)">
          -{24 - n}h
        </text>
      ))}
      <text x={W} y={H + 16} textAnchor="end" fill="var(--dim)" fontSize="11" fontFamily="var(--font-geist-mono)">
        NOW
      </text>
    </svg>
  );
}

function Fact({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line py-2.5">
      <dt className="shrink-0 text-dim">{k}</dt>
      <dd className="min-w-0 truncate text-right">{children}</dd>
    </div>
  );
}
