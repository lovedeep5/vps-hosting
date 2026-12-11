"use client";

import { ArrowRight, RotateCw } from "lucide-react";
import Link from "next/link";
import { ParticleGlobe } from "@/components/globe/particle-globe";
import { Reveal } from "@/components/motion";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { countWord, money, plural, shortDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { BillingSummary } from "@vps/types";

export type HeroState =
  | { kind: "loading" }
  | { kind: "error"; message: string; retry: () => void }
  | { kind: "empty" }
  | { kind: "ready"; running: number; attention: number; updates: number };

function headline(s: Extract<HeroState, { kind: "ready" }>): [string, string] {
  const first = `${countWord(s.running)} ${plural(s.running, "app")} running.`;
  if (s.attention) return [first, `${countWord(s.attention)} ${plural(s.attention, "needs", "need")} a look.`];
  if (s.updates) return [first, `${countWord(s.updates)} ${plural(s.updates, "update")} ready.`];
  return [first, "All healthy."];
}

export function Hero({ state, billing }: { state: HeroState; billing: BillingSummary | null }) {
  return (
    <div className="relative grid min-h-[640px] grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] items-end gap-8 pt-[88px] pb-14 max-[980px]:min-h-0 max-[980px]:grid-cols-1">
      <ParticleGlobe className="absolute -top-10 -right-[6%] z-0 w-[min(760px,64%)] max-[980px]:-right-[30%] max-[980px]:w-full max-[980px]:opacity-35" />

      <div className="relative z-10">
        <Reveal index={0}>
          <p className="label">Console / Instances</p>
        </Reveal>
        <Reveal index={1} className="mt-[18px]">
          {state.kind === "loading" ? (
            <div className="grid gap-3" aria-label="Loading">
              <Skeleton className="h-12 w-[min(520px,90%)]" />
              <Skeleton className="h-12 w-[min(380px,70%)]" />
            </div>
          ) : (
            <h1>
              {state.kind === "ready" &&
                headline(state).map((line, i) => (
                  <span key={i} className="block">
                    {line}
                  </span>
                ))}
              {state.kind === "empty" && (
                <>
                  <span className="block">Nothing running yet.</span>
                  <span className="block">Start your first app.</span>
                </>
              )}
              {state.kind === "error" && (
                <>
                  <span className="block">Can&apos;t load your</span>
                  <span className="block">console right now.</span>
                </>
              )}
            </h1>
          )}
        </Reveal>
        <Reveal index={2}>
          <p className="mt-5 max-w-[460px] text-[17px] text-dim">
            {state.kind === "error"
              ? `${state.message} Your apps keep running; only this page is affected.`
              : state.kind === "empty"
                ? "Pick an app and it gets its own server, with backups and updates handled for you."
                : "Every instance runs on its own server, backed up nightly and kept up to date."}
          </p>
        </Reveal>
      </div>

      <Reveal
        index={3}
        className="relative z-10 flex flex-col items-end gap-[18px] text-right max-[980px]:items-start max-[980px]:text-left"
      >
        {state.kind === "ready" && billing && billing.monthlyTotal > 0 && (
          <p className="text-[13px] text-dim [text-shadow:0_0_12px_var(--ink),0_0_4px_var(--ink)]">
            Billed {money(billing.monthlyTotal, billing.currency)} per month. Next invoice {shortDate(billing.nextInvoiceAt)}.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          {state.kind === "error" ? (
            <Button variant="primary" onClick={state.retry}>
              <RotateCw strokeWidth={1.6} />
              Try again
            </Button>
          ) : state.kind === "empty" ? null : (
            <>
              <Link href="/apps" className={cn(buttonVariants({ variant: "ghost" }), "bg-ink")}>
                Browse apps
              </Link>
              <Link href="/apps" className={buttonVariants({ variant: "primary" })}>
                New instance <ArrowRight strokeWidth={1.6} />
              </Link>
            </>
          )}
        </div>
      </Reveal>
    </div>
  );
}
