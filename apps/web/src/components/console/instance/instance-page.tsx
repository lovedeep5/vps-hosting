"use client";

import { ArrowLeft, ArrowUpRight, ArrowUp, Play, Power, RotateCw } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
import { errText, ORDERS_ONLY, IDLE, instanceActions, toast, useInstance, useInstances, useOrderOptions } from "@/stores";
import type { Instance } from "@vps/types";
import { BASE } from "../nav";
import { SIZE } from "../parts";
import { BackupsTab } from "./backups-tab";
import { DomainsTab } from "./domains-tab";
import { EnvTab } from "./env-tab";
import { JobProgress } from "./job-progress";
import { LogsTab } from "./logs-tab";
import { NoServer } from "./no-server";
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
  useEffect(() => {
    if (!ORDERS_ONLY) return;
    const t = setInterval(() => void load(id), 30_000);
    return () => clearInterval(t);
  }, [load, id]);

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
  const failed = i.status === "failed";
  // a cancelled instance whose paid period is over
  const ended = i.status === "stopped" && !!i.cancelAt && !!now && Date.parse(i.cancelAt) <= now;
  const offline = settingUp || failed || i.status === "stopped" || i.status === "suspended";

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
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          {i.status === "running" && <RestartButton i={i} />}
          {i.status === "running" && <StopButton i={i} />}
          {i.status === "stopped" && !ended && <StartButton i={i} />}
          <a
            href={offline ? undefined : `https://${i.domain}`}
            target="_blank"
            rel="noreferrer"
            aria-disabled={offline}
            className={cn(buttonVariants({ variant: "inverse", size: "sm" }), offline && "pointer-events-none opacity-40")}
          >
            Open {i.appName} <ArrowUpRight strokeWidth={1.6} />
          </a>
        </div>
      </Reveal>

      <JobProgress instance={i} />
      {i.status === "suspended" && <SuspendedNotice i={i} />}
      {failed && <FailedNotice i={i} />}
      {ended && <EndedNotice i={i} />}
      {!i.activeJob && i.status === "stopped" && !ended && (
        <Notice tone="info" title={`${i.name} is stopped.`}>
          The server and its data are kept, and it is still billed. Backups pause while it is off. Start it to bring the app back.
        </Notice>
      )}
      {i.cancelAt && !ended && <CancelNotice i={i} />}
      {!i.activeJob && i.health === "down" && i.status === "running" && <DownNotice i={i} />}
      {!i.activeJob && i.updateAvailable && <UpdateNotice i={i} />}

      {!failed && (
        <>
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
          {ORDERS_ONLY && (tab === "backups" || tab === "domains") ? (
            <NoServer i={i} what={TABS.find((t) => t.id === tab)?.label} />
          ) : (
            <>
              {tab === "overview" && <OverviewTab i={i} now={now} />}
              {tab === "backups" && <BackupsTab i={i} now={now} />}
              {tab === "env" && <EnvTab i={i} />}
              {tab === "domains" && <DomainsTab i={i} />}
              {tab === "logs" && <LogsTab i={i} />}
              {tab === "settings" && <SettingsTab i={i} />}
            </>
          )}
        </div>
        </>
      )}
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
          (r) => toast(r.activeJob ? `Restarting ${i.name}.` : `${i.name} restarted.`),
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

function Notice({ tone, title, children, action }: { tone: "info" | "warn" | "bad"; title: string; children: React.ReactNode; action?: React.ReactNode }) {
  const box = { info: "border-line bg-raised/50", warn: "border-warn/60 bg-warn/[.07]", bad: "border-bad/60 bg-bad/[.07]" }[tone];
  const dot = { info: "bg-info", warn: "bg-warn", bad: "bg-bad" }[tone];
  return (
    <div className={cn("mb-6 flex flex-wrap items-center gap-x-5 gap-y-3 border px-5 py-4", box)}>
      <span className={cn("size-2.5", dot)} aria-hidden />
      <div className="min-w-[min(100%,240px)] flex-1">
        <p className="font-semibold">{title}</p>
        <p className="text-sm text-dim">{children}</p>
      </div>
      {action}
    </div>
  );
}

function StopButton({ i }: { i: Instance }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" size="sm" disabled={!!i.activeJob} onClick={() => setOpen(true)}>
        <Power strokeWidth={1.6} /> Stop
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Stop ${i.name}?`}
        confirmText="Stop"
        onConfirm={async () => {
          await instanceActions.stop(i.id);
          toast(`Stopping ${i.name}.`, "info");
        }}
      >
        <p>{i.appName} goes offline. The server and your data are kept.</p>
        <p>You are still billed for a stopped server. To stop paying, cancel it in Settings.</p>
      </ConfirmDialog>
    </>
  );
}

function StartButton({ i }: { i: Instance }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="primary"
      size="sm"
      disabled={busy || !!i.activeJob}
      onClick={() => {
        setBusy(true);
        instanceActions
          .start(i.id)
          .then(() => toast(`Starting ${i.name}.`, "info"), (e) => toast(errText(e), "bad"))
          .finally(() => setBusy(false));
      }}
    >
      <Play strokeWidth={1.6} /> Start
    </Button>
  );
}

function CancelNotice({ i }: { i: Instance }) {
  const [busy, setBusy] = useState(false);
  return (
    <Notice
      tone="warn"
      title={`${i.name} is cancelled and stops on ${shortDate(i.cancelAt!)}.`}
      action={
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            instanceActions
              .resume(i.id)
              .then(() => toast(`${i.name} will keep running.`), (e) => toast(errText(e), "bad"))
              .finally(() => setBusy(false));
          }}
        >
          Keep it
        </Button>
      }
    >
      It runs until then and you are not charged again. After that we keep its data and backups for 30 days, then delete them.
    </Notice>
  );
}

function SuspendedNotice({ i }: { i: Instance }) {
  if (i.suspendedReason !== "payment")
    return (
      <Notice tone="bad" title={`${i.name} is suspended.`}>
        We paused it. Your data is safe. Check your email or contact support.
      </Notice>
    );
  return (
    <Notice
      tone="bad"
      title={`${i.name} is paused because a payment failed.`}
      action={
        <Link href={`${BASE}/billing`} className={buttonVariants({ variant: "primary", size: "sm" })}>
          Fix payment
        </Link>
      }
    >
      Your data and backups are safe. Pay the open invoice and it starts again within a minute.
    </Notice>
  );
}

/** We took the money but could not create the server: the customer picks another location or gets it back. */
function FailedNotice({ i }: { i: Instance }) {
  const router = useRouter();
  const options = useOrderOptions((s) => s.data);
  const load = useOrderOptions((s) => s.load);
  useEffect(() => void load(), [load]);
  const [region, setRegion] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const plan = options?.plans.find((p) => p.tier === i.tier && p.size === i.size);
  const others = options?.regions.filter((r) => r.code !== i.region.code && plan?.available[1].includes(r.code)) ?? [];
  const to = others.find((r) => r.code === region) ?? others[0];
  return (
    <div className="border border-bad/60 bg-bad/[.07] px-6 py-5">
      <p className="label text-bad">Setup failed</p>
      <p className="mt-1.5 text-[20px] font-bold tracking-[-.02em]">We could not create a server in {i.region.name}.</p>
      <p className="mt-1 max-w-[640px] text-sm text-dim">
        {others.length ? "Try another location at the same price, or take your money back." : "No other location has your plan right now. Take your money back, or check again later."} You are not charged
        again for this order until it runs.
      </p>
      {others.length > 0 && (
        <div role="radiogroup" aria-label="Location" className="mt-4 flex flex-wrap gap-2">
          {others.map((r) => (
            <button
              key={r.code}
              type="button"
              role="radio"
              aria-checked={to?.code === r.code}
              onClick={() => setRegion(r.code)}
              className={cn("h-9 border border-line px-3.5 text-sm transition-colors duration-300", to?.code === r.code ? "bg-paper text-ink" : "hover:bg-raised")}
            >
              {r.name}
            </button>
          ))}
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-2.5">
        {to && (
          <Button
            variant="primary"
            size="sm"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              instanceActions
                .retry(i.id, to.code)
                .then(() => toast(`Setting up ${i.name} in ${to.name}.`, "info"), (e) => toast(errText(e), "bad"))
                .finally(() => setBusy(false));
            }}
          >
            {busy ? "Ordering" : `Try ${to.name}`}
          </Button>
        )}
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => setOpen(true)}>
          Refund order
        </Button>
      </div>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Refund ${i.name}?`}
        confirmText="Refund order"
        onConfirm={async () => {
          await instanceActions.refund(i.id);
          toast("Refunded.");
          router.push(`${BASE}/instances`);
        }}
      >
        <p>You get the payment back, and any credit or promo code used can be used again. The order is removed.</p>
      </ConfirmDialog>
    </div>
  );
}

function EndedNotice({ i }: { i: Instance }) {
  return (
    <Notice tone="info" title={`${i.name} stopped on ${shortDate(i.cancelAt!)}.`}>
      The paid period is over and nothing more is charged. Data and backups are kept until {shortDate(new Date(Date.parse(i.cancelAt!) + 30 * 86_400_000).toISOString())}, then deleted.
    </Notice>
  );
}
