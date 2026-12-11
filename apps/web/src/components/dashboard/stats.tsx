"use client";

import { CellReveal, CountUp } from "@/components/motion";
import { Skeleton } from "@/components/ui/skeleton";
import { plural } from "@/lib/format";
import type { Instance, UsageSummary } from "@vps/types";
import { Cells, Swatch } from "./cells";
import { describe } from "./status";

interface Stat {
  label: string;
  swatch: string;
  value: number;
  decimals?: number;
  unit?: string;
  note: string;
}

function stats(instances: Instance[], usage: UsageSummary, now: number | null): Stat[] {
  const regions = new Set(instances.map((i) => i.region.code)).size;
  const flagged = instances.map((i) => ({ i, d: describe(i, now) })).filter((x) => x.d.attention);
  return [
    { label: "Instances", swatch: "bg-paper", value: instances.length, note: `Across ${regions} ${plural(regions, "region")}` },
    {
      label: "Uptime 30d",
      swatch: "bg-rind",
      value: usage.uptime30d,
      decimals: 1,
      unit: "%",
      note: `${usage.downtimeMinutes30d} min down total`,
    },
    {
      label: "Backups kept",
      swatch: "bg-blueberry",
      value: usage.backupsKept,
      note: `${usage.backupRetentionDays} days, all servers`,
    },
    {
      label: "Attention",
      swatch: "bg-watermelon",
      value: flagged.length,
      note: flagged.length ? flagged.map((x) => `${x.i.name}, ${x.d.text.toLowerCase()}`).join("; ") : "Nothing needs you",
    },
  ];
}

export function Stats({
  instances,
  usage,
  now,
}: {
  instances: Instance[] | null;
  usage: UsageSummary | null;
  now: number | null;
}) {
  const list = instances && usage ? stats(instances, usage, now) : null;
  return (
    <Cells className="grid-cols-4 max-[980px]:grid-cols-2">
      {list
        ? list.map((s, i) => (
            <CellReveal key={s.label} index={i}>
              <p className="label">
                <Swatch className={s.swatch} />
                {s.label}
              </p>
              <p className="mt-7 mb-2.5 text-[clamp(40px,4vw,64px)] leading-none font-bold tracking-[-.04em] tabular-nums">
                <CountUp to={s.value} decimals={s.decimals} />
                {s.unit && <small className="text-[.42em] tracking-[-.01em] text-dim">{s.unit}</small>}
              </p>
              <p className="truncate text-dim">{s.note}</p>
            </CellReveal>
          ))
        : Array.from({ length: 4 }, (_, i) => (
            <div key={i} aria-hidden>
              <Skeleton className="h-3 w-24" />
              <Skeleton className="mt-7 mb-2.5 h-14 w-28" />
              <Skeleton className="h-4 w-36" />
            </div>
          ))}
    </Cells>
  );
}
