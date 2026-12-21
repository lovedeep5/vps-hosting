"use client";

import { Check } from "lucide-react";
import { motion } from "motion/react";
import { useEffect } from "react";
import { EASE_OUT } from "@/components/motion";
import { cn } from "@/lib/utils";
import { useJobs, watchJob } from "@/stores";
import type { Instance, JobKind } from "@vps/types";

const TITLE: Record<JobKind, (i: Instance) => string> = {
  provision: (i) => `Setting up ${i.name}`,
  update: (i) => `Updating ${i.appName}`,
  restore: () => "Restoring a backup",
  backup: () => "Backing up",
  resize: (i) => `Resizing ${i.name}`,
  stop: (i) => `Stopping ${i.name}`,
  start: (i) => `Starting ${i.name}`,
  restart: (i) => `Restarting ${i.appName}`,
};
const NOTE: Record<JobKind, string> = {
  provision: "A few minutes. You can leave this page and come back.",
  update: "A backup is taken first. If the health check fails, the old version comes back automatically.",
  restore: "A backup of the current state is taken first, so you can undo this.",
  backup: "Your app keeps running while the backup is taken.",
  resize: "A backup is taken first. Your app is offline for about a minute while traffic moves to the new server.",
  stop: "The server is kept with all its data. Start it again any time.",
  start: "Usually under a minute.",
  restart: "Usually under a minute. The app is offline meanwhile.",
};

/** Live steps of the instance's running job. Starts watching the job when shown. */
export function JobProgress({ instance }: { instance: Instance }) {
  const active = instance.activeJob;
  const job = useJobs((s) => (active ? s.byId[active.id] : undefined));
  useEffect(() => {
    if (active) watchJob(active.id);
  }, [active]);
  if (!active) return null;

  const steps = job?.steps ?? [];
  const done = steps.filter((s) => s.state === "done").length;
  const pct = steps.length ? Math.round((done / steps.length) * 100) : 4;

  return (
    <div className="mb-6 border border-info/60">
      <div className="flex flex-wrap items-baseline justify-between gap-3 px-6 pt-5">
        <div>
          <p className="label">In progress</p>
          <h2 className="mt-1.5 text-[22px] tracking-[-.02em]">{TITLE[active.kind](instance)}</h2>
          <p className="mt-1 max-w-[620px] text-sm text-dim">{job?.note ?? NOTE[active.kind]}</p>
        </div>
        <span className="font-mono text-sm text-info">{pct}%</span>
      </div>
      <ol className="mt-5 grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] border-t border-line">
        {(steps.length ? steps : [{ label: "Starting", state: "running" as const }]).map((s) => (
          <li key={s.label} className="flex items-start gap-2.5 border-r border-line px-4 py-3.5 text-sm last:border-r-0">
            <span
              className={cn(
                "mt-0.5 grid size-4 shrink-0 place-items-center border",
                s.state === "done" && "border-ok bg-ok text-on",
                s.state === "running" && "pulse-soft border-info bg-info",
                s.state === "pending" && "border-line",
                s.state === "failed" && "border-bad bg-bad",
              )}
              aria-hidden
            >
              {s.state === "done" && <Check strokeWidth={3} className="size-3" />}
            </span>
            <span className={cn(s.state === "pending" && "text-dim")}>{s.label}</span>
          </li>
        ))}
      </ol>
      <div className="h-1 bg-raised-2">
        <motion.div className="h-full origin-left bg-info" initial={false} animate={{ scaleX: pct / 100 }} transition={{ duration: 0.8, ease: EASE_OUT }} />
      </div>
    </div>
  );
}
