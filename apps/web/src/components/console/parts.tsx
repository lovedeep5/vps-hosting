"use client";

import { ArrowRight, RotateCw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { CellReveal, CountUp, Reveal } from "@/components/motion";
import { describe, StatusTag, type Tone } from "@/components/dashboard/status";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { dayTime, money, shortDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useInstances } from "@/stores";
import type { ActivityEvent, BillingSummary, Instance } from "@vps/types";
import { BASE } from "./nav";

export const SIZE = { small: "Small", medium: "Medium", large: "Large" } as const;
const DOT: Record<Tone, string> = { ok: "bg-ok", warn: "bg-warn", bad: "bg-bad", info: "bg-info" };
const TEXT: Record<Tone, string> = { ok: "text-ok", warn: "text-warn", bad: "text-bad", info: "text-info" };

/** Page title row used by every console page. */
export function PageTitle({ title, sub, actions }: { title: string; sub?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <Reveal index={0} y={12} className="mb-8 flex flex-wrap items-end justify-between gap-5">
      <div className="min-w-0">
        <h1 className="text-[32px] tracking-[-.035em]">{title}</h1>
        {sub && <p className="mt-1.5 text-dim">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </Reveal>
  );
}

/** Header inside a panel cell: title left, optional link right. */
export function PanelHead({ title, href, linkText = "View all", extra }: { title: string; href?: string; linkText?: string; extra?: React.ReactNode }) {
  return (
    <div className="mb-5 flex items-center justify-between gap-3">
      <h2 className="text-[17px]">{title}</h2>
      {extra}
      {href && (
        <Link href={href} className="caps flex items-center gap-1.5 text-dim transition-colors hover:text-paper">
          {linkText} <ArrowRight strokeWidth={1.6} className="size-3.5" />
        </Link>
      )}
    </div>
  );
}

/** Red strip per instance that needs the user, with the fix as the main action. */
export function AttentionList({ instances, now }: { instances: Instance[]; now: number | null }) {
  const flagged = instances.filter((i) => describe(i, now).attention);
  if (!flagged.length) return null;
  return (
    <div className="mb-6 grid gap-2">
      {flagged.map((i, n) => (
        <Reveal key={i.id} index={n + 1} y={12}>
          <AttentionRow i={i} now={now} />
        </Reveal>
      ))}
    </div>
  );
}

function AttentionRow({ i, now }: { i: Instance; now: number | null }) {
  const d = describe(i, now);
  const restarting = useInstances((s) => !!s.restarting[i.id]);
  const restart = useInstances((s) => s.restart);
  const [failed, setFailed] = useState(false);
  const canRestart = i.status === "running" && i.health === "down";
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border border-bad/60 bg-bad/[.07] px-5 py-4">
      <span className="pulse-soft size-2.5 bg-bad" aria-hidden />
      <div className="min-w-[min(100%,240px)] flex-1">
        <p className="font-semibold">
          {i.name} is {d.text.toLowerCase()}
        </p>
        <p className="text-sm text-dim">
          {i.appName} on {i.domain}. {canRestart ? "The health check is failing; a restart usually fixes it." : "Open the instance for details."}
          {failed && <span className="text-bad"> Restart failed, try again.</span>}
        </p>
      </div>
      <div className="flex gap-2">
        <Link href={`${BASE}/instances/${i.id}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
          Details
        </Link>
        {canRestart && (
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
            {restarting ? "Restarting" : "Restart"}
          </Button>
        )}
      </div>
    </div>
  );
}

export interface Kpi {
  label: string;
  value: number | string;
  decimals?: number;
  unit?: string;
  note: React.ReactNode;
  tone?: Tone;
}

/** Row of compact numbers. Pass null while loading. */
export function KpiRow({ items }: { items: Kpi[] | null }) {
  return (
    <div className="grid grid-cols-4 border-t border-l border-line max-[1180px]:grid-cols-2 max-[520px]:grid-cols-1">
      {(items ?? Array.from({ length: 4 }, () => null)).map((k, n) =>
        k ? (
          <CellReveal key={k.label} index={n} className="min-w-0 border-r border-b border-line p-5">
            <p className="label flex items-center gap-2">
              {k.tone && <span className={cn("size-2", DOT[k.tone])} aria-hidden />}
              {k.label}
            </p>
            <p className="mt-4 text-[36px] leading-none font-bold tracking-[-.04em] tabular-nums">
              {typeof k.value === "number" ? <CountUp to={k.value} decimals={k.decimals} /> : k.value}
              {k.unit && <small className="ml-0.5 text-[.45em] tracking-normal text-dim">{k.unit}</small>}
            </p>
            <p className="mt-2.5 truncate text-sm text-dim">{k.note}</p>
          </CellReveal>
        ) : (
          <div key={n} className="border-r border-b border-line p-5" aria-hidden>
            <Skeleton className="h-3 w-20" />
            <Skeleton className="mt-4 h-9 w-24" />
            <Skeleton className="mt-2.5 h-4 w-32" />
          </div>
        ),
      )}
    </div>
  );
}

/** One line per instance: health square, name, app and region, status. */
export function HealthList({ instances, now }: { instances: Instance[] | null; now: number | null }) {
  return (
    <div>
      <PanelHead title="Health" href={`${BASE}/instances`} />
      <ul className="border-t border-line">
        {instances
          ? instances.map((i) => {
              const d = describe(i, now);
              return (
                <li key={i.id}>
                  <Link href={`${BASE}/instances/${i.id}`} className="-mx-2 flex items-center gap-3 border-b border-line px-2 py-3 transition-colors hover:bg-raised">
                    <span className={cn("size-2 shrink-0", DOT[d.tone], d.pulse && "pulse-soft")} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{i.name}</span>
                      <span className="block truncate text-xs text-dim">
                        {i.appName} · {SIZE[i.size]} · {i.region.name}
                      </span>
                    </span>
                    <span className={cn("caps shrink-0 text-[10px]", TEXT[d.tone])}>{d.text}</span>
                  </Link>
                </li>
              );
            })
          : Array.from({ length: 3 }, (_, n) => (
              <li key={n} className="flex items-center gap-3 border-b border-line py-3" aria-hidden>
                <Skeleton className="size-2" />
                <Skeleton className="h-8 flex-1" />
              </li>
            ))}
      </ul>
      <p className="mt-4 text-xs text-dim">Checked every minute from outside the server.</p>
    </div>
  );
}

/** Recent events, newest first. */
export function ActivityFeed({ events, now, limit }: { events: ActivityEvent[] | null; now: number | null; limit?: number }) {
  const list = events?.slice(0, limit);
  return (
    <div>
      <PanelHead title="Activity" />
      {list && list.length === 0 ? (
        <p className="border-t border-line pt-5 text-dim">Nothing yet. Backups, updates and restarts show up here.</p>
      ) : (
        <ol className="border-t border-line">
          {list
            ? list.map((e) => (
                <li key={e.id} className="grid grid-cols-[auto_1fr_auto] items-baseline gap-x-3.5 border-b border-line py-3">
                  <span className={cn("size-2 translate-y-[-1px]", DOT[e.tone])} aria-hidden />
                  <span className="min-w-0">
                    <span className="block">{e.title}</span>
                    {e.detail && <span className="block truncate text-sm text-dim">{e.detail}</span>}
                  </span>
                  <time dateTime={e.at} className="font-mono text-xs whitespace-nowrap text-dim">
                    {now ? dayTime(e.at, now) : ""}
                  </time>
                </li>
              ))
            : Array.from({ length: 4 }, (_, n) => (
                <li key={n} className="border-b border-line py-3" aria-hidden>
                  <Skeleton className="h-9 w-full" />
                </li>
              ))}
        </ol>
      )}
    </div>
  );
}

/** This month's bill split by instance. */
export function BillingPanel({ billing, instances }: { billing: BillingSummary | null; instances: Instance[] | null }) {
  return (
    <div className="flex h-full flex-col">
      <PanelHead title="Billing" href={`${BASE}/billing`} linkText="Open" />
      {billing && instances ? (
        <>
          <p className="text-[36px] leading-none font-bold tracking-[-.04em]">
            {money(billing.monthlyTotal, billing.currency)}
            <small className="ml-1 text-[.4em] font-normal tracking-normal text-dim">per month</small>
          </p>
          <p className="mt-2 text-sm text-dim">
            {billing.monthlyTotal > 0 ? `Next invoice ${shortDate(billing.nextInvoiceAt)}` : "Nothing to pay yet"}
          </p>
          <ul className="mt-5 border-t border-line">
            {instances.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-3 border-b border-line py-2.5 text-sm">
                <span className="truncate">
                  {i.name} <span className="text-dim">· {SIZE[i.size]}</span>
                </span>
                <span className="font-mono tabular-nums">{money(i.monthlyPrice, billing.currency)}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className="grid gap-3" aria-hidden>
          <Skeleton className="h-9 w-32" />
          <Skeleton className="h-4 w-40" />
          <Skeleton className="mt-3 h-24 w-full" />
        </div>
      )}
    </div>
  );
}

/** Shown on Overview and Instances when the account has nothing yet. */
export function GetStarted() {
  const steps = [
    ["Pick an app", "Ghost, Uptime Kuma, Umami and more."],
    ["Choose a size", "From $7 a month, seven days free."],
    ["We set it up", "Own server, SSL, backups and updates, in about five minutes."],
  ];
  return (
    <div className="border border-line">
      <div className="flex flex-wrap items-center justify-between gap-5 border-b border-line p-6">
        <div>
          <h2>Start your first instance</h2>
          <p className="mt-1.5 text-dim">Each app runs on its own server. You can add more any time.</p>
        </div>
        <Link href={`${BASE}/apps`} className={buttonVariants({ variant: "primary" })}>
          Browse apps <ArrowRight strokeWidth={1.6} />
        </Link>
      </div>
      <ol className="grid grid-cols-3 max-[860px]:grid-cols-1">
        {steps.map(([t, d], n) => (
          <CellReveal key={t} index={n} className="border-line p-6 not-last:border-r max-[860px]:not-last:border-r-0 max-[860px]:not-last:border-b">
            <p className="font-mono text-sm text-highlight">0{n + 1}</p>
            <p className="mt-3 font-semibold">{t}</p>
            <p className="mt-1 text-sm text-dim">{d}</p>
          </CellReveal>
        ))}
      </ol>
    </div>
  );
}

export { StatusTag };
