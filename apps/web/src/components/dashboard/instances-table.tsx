"use client";

import { RotateCw } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useState } from "react";
import { EASE_OUT } from "@/components/motion";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { dayTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useInstances } from "@/stores";
import type { Instance } from "@vps/types";
import { describe, StatusTag } from "./status";

const SIZE = { small: "Small", medium: "Medium", large: "Large" } as const;
const th = "caps pr-4 pb-3.5 text-left whitespace-nowrap text-dim";
const td = "border-t border-line py-[18px] pr-4 align-middle whitespace-nowrap";

/** `hrefBase` is where an instance page lives (marketing preview uses /instances, the console /dashboard/instances). */
export function InstancesTable({
  instances,
  now,
  hrefBase = "/instances",
  empty,
}: {
  instances: Instance[] | null;
  now: number | null;
  hrefBase?: string;
  /** shown as a single row when the list is empty */
  empty?: React.ReactNode;
}) {
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={th}>Name</th>
            <th className={th}>App</th>
            <th className={th}>Size</th>
            <th className={th}>Last backup</th>
            <th className={th}>Status</th>
            <th className={th}>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {instances
            ? instances.length === 0 && empty
              ? (
                  <tr>
                    <td colSpan={6} className={cn(td, "py-10 text-center text-dim")}>
                      {empty}
                    </td>
                  </tr>
                )
              : instances.map((i, n) => <Row key={i.id} i={i} n={n} now={now} href={`${hrefBase}/${i.id}`} />)
            : Array.from({ length: 3 }, (_, n) => (
                <tr key={n} aria-hidden>
                  {[40, 24, 16, 24, 20, 14].map((w, c) => (
                    <td key={c} className={td}>
                      <Skeleton className="h-4" style={{ width: `${w * 4}px` }} />
                    </td>
                  ))}
                </tr>
              ))}
        </tbody>
      </table>
    </div>
  );
}

function Row({ i, n, now, href }: { i: Instance; n: number; now: number | null; href: string }) {
  const d = describe(i, now);
  return (
    <motion.tr
      data-reveal
      className="group"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.55, ease: EASE_OUT, delay: 0.2 + n * 0.05 }}
    >
      <td className={cn(td, "group-hover:bg-raised")}>
        <Link href={href} className="block font-semibold hover:underline">
          {i.name}
        </Link>
        <span className="text-dim">{i.domain}</span>
      </td>
      <td className={cn(td, "group-hover:bg-raised")}>{i.appName}</td>
      <td className={cn(td, "group-hover:bg-raised")}>{SIZE[i.size]}</td>
      <td className={cn(td, "text-dim group-hover:bg-raised")}>{i.lastBackupAt && now ? dayTime(i.lastBackupAt, now) : "Never"}</td>
      <td className={cn(td, "group-hover:bg-raised")}>
        <StatusTag tone={d.tone} text={d.text} pulse={d.pulse} />
      </td>
      <td className={cn(td, "pr-0 text-right group-hover:bg-raised")}>
        <RowAction i={i} href={href} needsRestart={i.status === "running" && i.health === "down"} />
      </td>
    </motion.tr>
  );
}

function RowAction({ i, href, needsRestart }: { i: Instance; href: string; needsRestart: boolean }) {
  const restarting = useInstances((s) => !!s.restarting[i.id]);
  const restart = useInstances((s) => s.restart);
  const [failed, setFailed] = useState(false);

  if (needsRestart)
    return (
      <Button
        variant="primary"
        size="sm"
        disabled={restarting}
        onClick={() => {
          setFailed(false);
          restart(i.id).catch(() => setFailed(true));
        }}
      >
        <RotateCw strokeWidth={1.6} className={cn(restarting && "animate-spin")} />
        {restarting ? "Restarting" : failed ? "Retry restart" : "Restart"}
      </Button>
    );
  return (
    <Link href={href} className={buttonVariants({ variant: "ghost", size: "sm" })}>
      {i.updateAvailable ? "Review" : "Manage"}
    </Link>
  );
}
