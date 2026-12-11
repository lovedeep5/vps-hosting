"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Cells } from "@/components/dashboard/cells";
import { InstancesTable } from "@/components/dashboard/instances-table";
import { describe } from "@/components/dashboard/status";
import { UsageChart } from "@/components/dashboard/usage-chart";
import { LoadError } from "@/components/shell/load-error";
import { buttonVariants } from "@/components/ui/button";
import { money, plural, shortDate } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { useAccount, useActivity, useBilling, useInstances, useUsage } from "@/stores";
import type { BillingSummary, Instance, UsageSummary } from "@vps/types";
import { BASE } from "./nav";
import { ActivityFeed, AttentionList, BillingPanel, GetStarted, HealthList, KpiRow, PageTitle, PanelHead, type Kpi } from "./parts";

function kpis(instances: Instance[], usage: UsageSummary, billing: BillingSummary, now: number | null): Kpi[] {
  const attention = instances.filter((i) => describe(i, now).attention).length;
  const updates = instances.filter((i) => i.updateAvailable).length;
  return [
    {
      label: "Instances",
      value: instances.length,
      tone: attention ? "bad" : "ok",
      note: attention ? `${attention} ${plural(attention, "needs", "need")} attention` : "All healthy",
    },
    { label: "Uptime 30 days", value: usage.uptime30d, decimals: 1, unit: "%", tone: "ok", note: `${usage.downtimeMinutes30d} min down in total` },
    {
      label: "This month",
      value: money(billing.monthlyTotal, billing.currency),
      tone: "info",
      note: billing.monthlyTotal ? `Next invoice ${shortDate(billing.nextInvoiceAt)}` : "Nothing to pay yet",
    },
    {
      label: "Updates",
      value: updates,
      tone: updates ? "warn" : "ok",
      note: updates ? "Backed up before installing" : "Everything is current",
    },
  ];
}

/** Console home. Reads stores only. States: loading, error, empty, ready. */
export function Overview() {
  const instances = useInstances((s) => s.data);
  const instStatus = useInstances((s) => s.status);
  const instError = useInstances((s) => s.error);
  const loadInstances = useInstances((s) => s.load);
  const usage = useUsage((s) => s.data);
  const usageStatus = useUsage((s) => s.status);
  const loadUsage = useUsage((s) => s.load);
  const billing = useBilling((s) => s.data);
  const loadBilling = useBilling((s) => s.load);
  const activity = useActivity((s) => s.data);
  const loadActivity = useActivity((s) => s.load);
  const account = useAccount((s) => s.data);
  const now = useNow();

  const loadAll = () => {
    loadInstances();
    loadUsage();
    loadBilling();
    loadActivity();
  };
  useEffect(loadAll, [loadInstances, loadUsage, loadBilling, loadActivity]);

  const first = account?.name.split(" ")[0];
  const title = (
    <PageTitle
      title="Overview"
      sub={first ? `Welcome back, ${first}.` : " "}
      actions={
        <>
          <Link href={`${BASE}/apps`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
            Browse apps
          </Link>
          <Link href={`${BASE}/apps`} className={buttonVariants({ variant: "primary", size: "sm" })}>
            <Plus strokeWidth={1.8} /> New instance
          </Link>
        </>
      }
    />
  );

  if (instStatus === "error" || usageStatus === "error")
    return (
      <>
        {title}
        <LoadError what="your console" message={instError} retry={loadAll} />
      </>
    );

  if (instances && instances.length === 0)
    return (
      <>
        {title}
        <GetStarted />
      </>
    );

  return (
    <>
      {title}
      {instances && <AttentionList instances={instances} now={now} />}
      <KpiRow items={instances && usage && billing ? kpis(instances, usage, billing, now) : null} />

      <Cells className="mt-6 grid-cols-[2fr_1fr] max-[1180px]:grid-cols-1 *:p-6">
        <UsageChart today={usage?.today ?? null} yesterday={usage?.yesterday ?? null} />
        <HealthList instances={instances} now={now} />
      </Cells>

      <div className="mt-6 border border-line p-6 max-[640px]:p-4">
        <PanelHead title="Instances" href={`${BASE}/instances`} />
        <InstancesTable instances={instances} now={now} hrefBase={`${BASE}/instances`} />
      </div>

      <Cells className="mt-6 grid-cols-[2fr_1fr] max-[1180px]:grid-cols-1 *:p-6">
        <ActivityFeed events={activity} now={now} limit={6} />
        <BillingPanel billing={billing} instances={instances} />
      </Cells>
    </>
  );
}
