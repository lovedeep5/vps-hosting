"use client";

import { motion } from "motion/react";
import { useState } from "react";
import { EASE_IN_OUT } from "@/components/motion";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { UsagePoint } from "@vps/types";
import { Swatch } from "./cells";

type Metric = "cpu" | "memory";
const W = 640,
  H = 220,
  L = 30,
  B = 24,
  T = 8;

const y = (v: number) => T + (H - B - T) * (1 - v / 100);
const x = (i: number, n: number) => L + ((W - L) * i) / (n - 1);

function smooth(p: [number, number][]) {
  let d = `M${p[0][0]},${p[0][1]}`;
  for (let i = 0; i < p.length - 1; i++) {
    const [ax, ay] = p[i],
      [bx, by] = p[i + 1],
      m = (ax + bx) / 2;
    d += `C${m},${ay} ${m},${by} ${bx},${by}`;
  }
  return d;
}

/** Hour labels every other point; last one reads NOW. Times come from the data, not from render-time clock. */
function labels(points: UsagePoint[]) {
  return points
    .map((p, i) => ({ i, t: i === points.length - 1 ? "Now" : new Date(p.at).getHours().toString().padStart(2, "0") }))
    .filter((l) => l.i % 2 === 0);
}

/** 24h line chart; today in the accent colour with a soft fill, yesterday as a hairline. Draws itself on load. */
export function UsageChart({ today, yesterday }: { today: UsagePoint[] | null; yesterday: UsagePoint[] | null }) {
  const [metric, setMetric] = useState<Metric>("cpu");

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <h2>Resource usage</h2>
        <div className="flex border border-line" role="group" aria-label="Metric">
          {(["cpu", "memory"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={metric === m}
              onClick={() => setMetric(m)}
              className={cn("caps h-[34px] px-3.5", metric === m ? "bg-paper text-ink" : "text-dim hover:text-paper")}
            >
              {m === "cpu" ? "CPU" : "Memory"}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-2.5 mb-6 flex flex-wrap gap-x-5 gap-y-1">
        <p className="label">All instances, last 24 hours</p>
        <p className="label">
          <Swatch className="bg-highlight" />
          Today
          <Swatch className="ml-4 bg-line" />
          Yesterday
        </p>
      </div>

      {today && yesterday ? (
        <Chart key={metric} today={today.map((p) => p[metric])} yesterday={yesterday.map((p) => p[metric])} xLabels={labels(today)} />
      ) : (
        <Skeleton className="aspect-[640/220] w-full" />
      )}
    </div>
  );
}

function Chart({ today, yesterday, xLabels }: { today: number[]; yesterday: number[]; xLabels: { i: number; t: string }[] }) {
  const n = today.length;
  const pts = (d: number[]) => d.map((v, i) => [x(i, n), y(v)] as [number, number]);
  const line = smooth(pts(today));
  const last = today[n - 1];

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full overflow-visible" role="img" aria-label="Usage over the last 24 hours">
      {[0, 50, 100].map((v) => (
        <g key={v}>
          <line x1={L} x2={W} y1={y(v)} y2={y(v)} style={{ stroke: "var(--line)" }} />
          <text x={0} y={y(v) + 3} className="fill-dim font-mono text-[10px] tracking-[.08em]">
            {v}
          </text>
        </g>
      ))}
      {xLabels.map((l) => (
        <text key={l.i} x={x(l.i, n)} y={H - 4} textAnchor="middle" className="fill-dim font-mono text-[10px] tracking-[.08em] uppercase">
          {l.t}
        </text>
      ))}
      <motion.path
        data-reveal
        d={smooth(pts(yesterday))}
        fill="none"
        strokeWidth={1.5}
        style={{ stroke: "var(--line)" }}
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 1.4, delay: 0.3, ease: EASE_IN_OUT }}
      />
      <motion.path
        data-reveal
        d={`${line}L${W},${H - B}L${L},${H - B}Z`}
        style={{ fill: "var(--highlight)" }}
        initial={{ opacity: 0 }}
        animate={{ opacity: 0.08 }}
        transition={{ duration: 0.6, delay: 1.3 }}
      />
      <motion.path
        data-reveal
        d={line}
        fill="none"
        strokeWidth={2}
        style={{ stroke: "var(--highlight)" }}
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 1.4, delay: 0.3, ease: EASE_IN_OUT }}
      />
      <motion.rect
        data-reveal
        x={W - 4}
        y={y(last) - 4}
        width={8}
        height={8}
        style={{ fill: "var(--highlight)" }}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.6, delay: 1.3 }}
      />
    </svg>
  );
}
