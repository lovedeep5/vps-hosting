"use client";

import { motion } from "motion/react";
import { EASE_OUT } from "@/components/motion";
import { Skeleton } from "@/components/ui/skeleton";
import type { UsageSummary } from "@vps/types";

const FILLS = ["bg-paper", "bg-blueberry", "bg-rind", "bg-dragonfruit", "bg-yellow"];

/** Disk used per instance; bar width is relative to a 40 GB scale (the largest plan disk). */
export function Storage({ usage }: { usage: UsageSummary | null }) {
  const used = usage?.storage.reduce((s, x) => s + x.usedGb, 0) ?? 0;
  return (
    <div>
      <h2>Storage</h2>
      <p className="label mt-2.5 mb-6">{usage ? `${used} of ${usage.storageTotalGb} GB` : " "}</p>
      <div className="grid gap-[22px]">
        {usage
          ? usage.storage.map((s, i) => (
              <div key={s.instanceId}>
                <div className="flex items-center justify-between gap-3">
                  <span>{s.name}</span>
                  <span className="label">{s.usedGb} GB</span>
                </div>
                <div className="mt-4 h-1.5 bg-raised-2">
                  <motion.i
                    data-reveal
                    className={`block h-full origin-left ${FILLS[i % FILLS.length]}`}
                    style={{ width: `${Math.min(100, (s.usedGb / 40) * 100)}%` }}
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: 1, delay: 0.4 + i * 0.1, ease: EASE_OUT }}
                  />
                </div>
              </div>
            ))
          : Array.from({ length: 3 }, (_, i) => (
              <div key={i} aria-hidden>
                <Skeleton className="h-4 w-full" />
                <Skeleton className="mt-4 h-1.5 w-full" />
              </div>
            ))}
      </div>
    </div>
  );
}
