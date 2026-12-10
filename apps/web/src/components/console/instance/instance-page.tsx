"use client";

import { ArrowLeft, ArrowUpRight, ArrowUp, RotateCw } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { describe, StatusTag } from "@/components/dashboard/status";
import { Reveal } from "@/components/motion";
import { LoadError } from "@/components/shell/load-error";
import { Button, buttonVariants } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { shortDate } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { errText, IDLE, instanceActions, toast, useInstance, useInstances } from "@/stores";
import type { Instance } from "@/types";
import { BASE } from "../nav";
import { SIZE } from "../parts";
import { BackupsTab } from "./backups-tab";
import { DomainsTab } from "./domains-tab";
import { EnvTab } from "./env-tab";
import { JobProgress } from "./job-progress";
import { LogsTab } from "./logs-tab";
import { OverviewTab } from "./overview-tab";
import { SettingsTab } from "./settings-tab";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "backups", label: "Backups" },
  { id: "env", label: "Environment" },
  { id: "domains", label: "Domains" },
  { id: "logs", label: "Logs" },
  { id: "settings", label: "Settings" },
] as const;
type TabId = (typeof TABS)[number]["id"];

/** One instance: header, live job, update notice, tabs. States: loading, not found, error, setting up, ready. */
export function InstancePage({ id }: { id: string }) {
  const entry = useInstance((s) => s.byKey[id] ?? IDLE);
  const load = useInstance((s) => s.load);
  useEffect(() => void load(id), [load, id]);

  const back = (
    <Link href={`${BASE}/instances`} className="caps mb-6 inline-flex items-center gap-2 text-dim transition-colors hover:text-paper">
      <ArrowLeft strokeWidth={1.6} className="size-3.5" /> Instances
    </Link>
  );

  if (entry.status === "error" && !entry.data) {
    const missing = /does not exist/i.test(entry.error ?? "");
    return (
      <>
        {back}
        {missing ? (
          <div className="border border-line p-10">
            <h1 className="text-[28px] tracking-[-.03em]">No such instance.</h1>
            <p className="mt-2 text-dim">It may have been deleted. Check the list of your instances.</p>
            <Link href={`${BASE}/instances`} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "mt-6")}>
              All instances
            </Link>
          </div>
        ) : (
          <LoadError what="this instance" message={entry.error} retry={() => load(id)} />
        )}
      </>
    );
  }
  if (!entry.data)
    return (
      <>
        {back}
        <div className="grid gap-4" aria-label="Loading">
          <Skeleton className="h-9 w-64" />
          <Skeleton className="h-5 w-96 max-w-full" />
          <Skeleton className="mt-6 h-12 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </>
    );
  return (
    <>
      {back}
      <Ready i={entry.data} />
    </>
  );
}

function Ready({ i }: { i: Instance }) {
  const now = useNow();
  const d = describe(i, now);
  const [tab, setTabState] = useState<TabId>("overview");
  // tab follows the URL hash so it can be linked (…/instances/x#backups)
  useEffect(() => {
    const fromHash = () => {
      const h = window.location.hash.slice(1);
      if (TABS.some((t) => t.id === h)) setTabState(h as TabId);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, []);
  const setTab = (t: TabId) => {
    setTabState(t);
    history.replaceState(null, "", t === "overview" ? window.location.pathname : `#${t}`);
  };
  const settingUp = i.status === "ordered" || i.status === "provisioning" || i.status === "deploying";

  return (
    <>
      <Reveal index={0} y={12} className="mb-8 flex flex-wrap items-end justify-between gap-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-4">
            <h1 className="text-[32px] tracking-[-.035em]">{i.name}</h1>
            <StatusTag tone={d.tone} text={d.text} pulse={d.pulse} />
          </div>
          <p className="mt-1.5 text-dim">
            {i.appName} {i.appVersion} on {SIZE[i.size]} in {i.region.name}.{" "}
            {i.trialEndsAt && <span className="text-paper">Free trial until {shortDate(i.trialEndsAt)}.</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          {!settingUp && <RestartButton i={i} />}
          <a
            href={settingUp ? undefined : `https://${i.domain}`}
            target="_blank"
            rel="noreferrer"
            aria-disabled={settingUp}
            className={cn(buttonVariants({ variant: "inverse", size: "sm" }), settingUp && "pointer-events-none opacity-40")}
          >
            Open {i.appName} <ArrowUpRight strokeWidth={1.6} />
          </a>
        </div>
      </Reveal>

      <JobProgress instance={i} />
      {!i.activeJob && i.health === "down" && i.status === "running" && <DownNotice i={i} />}
      {!i.activeJob && i.updateAvailable && <UpdateNotice i={i} />}

      <div role="tablist" aria-label="Instance" className="mb-6 flex overflow-x-auto overflow-y-hidden border-b border-line [scrollbar-width:none]">
        {TABS.map((t) => {
          const on = t.id === tab;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setTab(t.id)}
              className={cn("relative h-11 shrink-0 px-4 text-sm whitespace-nowrap transition-colors", on ? "text-paper" : "text-dim hover:text-paper")}
            >
              {t.label}
              {on && (
                <motion.span layoutId="inst-tab" className="absolute inset-x-0 -bottom-px h-0.5 bg-yellow" transition={{ type: "spring", stiffness: 420, damping: 34 }} />
              )}
            </button>
          );
        })}
      </div>

      <div role="tabpanel">
        {tab === "overview" && <OverviewTab i={i} now={now} />}
        {tab === "backups" && <BackupsTab i={i} now={now} />}
        {tab === "env" && <EnvTab i={i} />}
        {tab === "domains" && <DomainsTab i={i} />}
        {tab === "logs" && <LogsTab i={i} />}
        {tab === "settings" && <SettingsTab i={i} />}
      </div>
    </>
  );
}

function RestartButton({ i }: { i: Instance }) {
  const restarting = useInstances((s) => !!s.restarting[i.id]);
  const restart = useInstances((s) => s.restart);
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={restarting || !!i.activeJob}
      onClick={() =>
        restart(i.id).then(
          () => toast(`${i.name} restarted.`),
          (e) => toast(errText(e), "bad"),
        )
      }
    >
      <RotateCw strokeWidth={1.6} className={cn(restarting && "animate-spin")} />
      {restarting ? "Restarting" : "Restart"}
    </Button>
  );
}

function DownNotice({ i }: { i: Instance }) {
  return (
    <div className="mb-6 flex flex-wrap items-center gap-x-5 gap-y-3 border border-bad/60 bg-bad/[.07] px-5 py-4">
      <span className="pulse-soft size-2.5 bg-bad" aria-hidden />
      <div className="min-w-[min(100%,240px)] flex-1">
        <p className="font-semibold">{i.appName} is not responding.</p>
        <p className="text-sm text-dim">The health check is failing. Restart first; if that does not help, check Logs or restore last night&apos;s backup.</p>
      </div>
      <RestartButton i={i} />
    </div>
  );
}

function UpdateNotice({ i }: { i: Instance }) {
  const [open, setOpen] = useState(false);
  const u = i.updateAvailable!;
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-6 bg-yellow px-6 py-5 text-on">
      <div>
        <p className="label text-on/65">Update available</p>
        <p className="mt-1.5 text-[22px] font-bold tracking-[-.02em]">
          {i.appName} {u.to} is ready.
        </p>
        <p className="mt-0.5">
          You are on {u.from}. We back up first; if the health check fails, {u.from} comes back automatically.
        </p>
      </div>
      <Button variant="dark" onClick={() => setOpen(true)}>
        <ArrowUp strokeWidth={1.6} /> Back up and update
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Update to ${i.appName} ${u.to}?`}
        confirmText="Back up and update"
        onConfirm={async () => {
          await instanceActions.update(i.id);
          toast(`Updating ${i.name}. Usually under a minute.`, "info");
        }}
      >
        <p>{i.name} will be offline for about 30 seconds while it restarts.</p>
        <p>A backup is taken first and kept, so you can restore {u.from} later if you need to.</p>
      </ConfirmDialog>
    </div>
  );
}
