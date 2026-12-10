"use client";

import Link from "next/link";
import { useEffect } from "react";
import { buttonVariants } from "@/components/ui/button";
import { useNow } from "@/lib/use-now";
import { useBilling, useInstances, useUsage } from "@/stores";
import { Cells } from "./cells";
import { Hero, type HeroState } from "./hero";
import { InstancesTable } from "./instances-table";
import { describe } from "./status";
import { Stats } from "./stats";
import { Storage } from "./storage";
import { UsageChart } from "./usage-chart";

/** Dashboard home: reads stores only. States: loading, error, empty, ready. */
export function Dashboard() {
  const instances = useInstances((s) => s.data);
  const instStatus = useInstances((s) => s.status);
  const instError = useInstances((s) => s.error);
  const loadInstances = useInstances((s) => s.load);
  const usage = useUsage((s) => s.data);
  const usageStatus = useUsage((s) => s.status);
  const loadUsage = useUsage((s) => s.load);
  const billing = useBilling((s) => s.data);
  const loadBilling = useBilling((s) => s.load);
  const now = useNow();

  useEffect(() => {
    loadInstances();
    loadUsage();
    loadBilling();
  }, [loadInstances, loadUsage, loadBilling]);

  const retry = () => {
    loadInstances();
    loadUsage();
    loadBilling();
  };

  const failed = instStatus === "error" || usageStatus === "error";
  const hero: HeroState = failed
    ? { kind: "error", message: instError ?? "Could not reach the server.", retry }
    : !instances
      ? { kind: "loading" }
      : instances.length === 0
        ? { kind: "empty" }
        : {
            kind: "ready",
            running: instances.length,
            attention: instances.filter((i) => describe(i, now).attention).length,
            updates: instances.filter((i) => i.updateAvailable).length,
          };

  return (
    <section>
      <Hero state={hero} billing={billing} />

      {hero.kind === "error" ? null : hero.kind === "empty" ? (
        <Cells className="grid-cols-1">
          <div className="flex flex-wrap items-center justify-between gap-6 py-12">
            <div>
              <h2>No instances yet</h2>
              <p className="mt-2 max-w-[460px] text-dim">
                Each app you install runs on its own server. Ghost, Uptime Kuma and Umami are ready to go.
              </p>
            </div>
            <Link href="/apps" className={buttonVariants({ variant: "primary" })}>
              Browse apps
            </Link>
          </div>
        </Cells>
      ) : (
        <>
          <Stats instances={instances} usage={usage} now={now} />
          <Cells className="grid-cols-[2fr_1fr] border-t-0 max-[980px]:grid-cols-1">
            <UsageChart today={usage?.today ?? null} yesterday={usage?.yesterday ?? null} />
            <Storage usage={usage} />
          </Cells>
          <div className="h-8" />
          <div className="mb-5 flex items-center justify-between">
            <h2>Your instances</h2>
            <span className="label">{instances ? `${instances.length} total` : " "}</span>
          </div>
          <InstancesTable instances={instances} now={now} />
        </>
      )}
    </section>
  );
}
