"use client";

import { RefreshCw } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ADMIN } from "@/components/console/nav";
import { PageTitle } from "@/components/console/parts";
import { StatusTag, type Tone } from "@/components/dashboard/status";
import { LoadError } from "@/components/shell/load-error";
import { Button } from "@/components/ui/button";
import { dayTime } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { errText, toast, useAdminJobs } from "@/stores";
import type { AdminJob } from "@vps/types";
import { EmptyRow, FilterTabs, SkeletonRows, TableCard, td, th } from "./ui";

type F = "all" | AdminJob["status"];
const STATUS: Record<AdminJob["status"], [Tone, string, boolean?]> = {
  queued: ["info", "Queued"],
  running: ["info", "Running", true],
  done: ["ok", "Done"],
  failed: ["bad", "Failed"],
};
const secs = (ms?: number) =>
  ms === undefined ? "" : ms >= 60_000 ? `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s` : `${(ms / 1000).toFixed(1)}s`;

export function AdminJobs() {
  const jobs = useAdminJobs((s) => s.data);
  const status = useAdminJobs((s) => s.status);
  const error = useAdminJobs((s) => s.error);
  const load = useAdminJobs((s) => s.load);
  const retry = useAdminJobs((s) => s.retry);
  const cancel = useAdminJobs((s) => s.cancel);
  const now = useNow();
  const [f, setF] = useState<F>("all");
  useEffect(() => void load(), [load]);

  const title = (
    <PageTitle
      title="Jobs"
      sub="Everything the workers run: setup, updates, backups, DNS and billing sync. Failed jobs retry 3 times before they land here."
      actions={
        <Button variant="ghost" size="sm" onClick={() => load()} disabled={status === "loading"}>
          <RefreshCw strokeWidth={1.6} className={status === "loading" ? "animate-spin" : undefined} /> Refresh
        </Button>
      }
    />
  );
  if (status === "error" && !jobs)
    return (
      <>
        {title}
        <LoadError what="jobs" message={error} retry={load} />
      </>
    );

  const shown = jobs?.filter((j) => f === "all" || j.status === f);
  const act = (p: Promise<void>, ok: string) =>
    p.then(
      () => toast(ok),
      (e) => toast(errText(e), "bad"),
    );

  return (
    <>
      {title}
      <TableCard
        toolbar={
          <FilterTabs
            id="admin-jobs"
            value={f}
            onChange={setF}
            tabs={(["all", "failed", "running", "queued", "done"] as F[]).map((s) => ({
              id: s,
              label: s === "all" ? "All" : STATUS[s as AdminJob["status"]][1],
              count: jobs?.filter((j) => s === "all" || j.status === s).length,
            }))}
          />
        }
      >
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th className={th}>Job</th>
              <th className={th}>Target</th>
              <th className={th}>Started</th>
              <th className={th}>Took</th>
              <th className={th}>Tries</th>
              <th className={th}>Status</th>
              <th className={th}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {!shown ? (
              <SkeletonRows cols={7} />
            ) : shown.length === 0 ? (
              <EmptyRow cols={7}>{jobs?.length ? "No jobs in this view." : "No jobs yet."}</EmptyRow>
            ) : (
              shown.map((j) => {
                const [tone, text, pulse] = STATUS[j.status];
                return (
                  <tr key={j.id} className="align-top hover:bg-raised">
                    <td className={td}>
                      <Link href={`${ADMIN}/jobs/${j.id}`} className="block font-semibold hover:underline">
                        {j.kind}
                      </Link>
                      <span className="block font-mono text-xs text-dim">{j.id}</span>
                    </td>
                    <td className={td}>
                      <span className="block">{j.instanceName ?? "Account"}</span>
                      <span className="block text-xs text-dim">{j.ownerEmail}</span>
                      {j.error && <span className="mt-1 block max-w-[420px] text-xs whitespace-normal text-bad">{j.error}</span>}
                    </td>
                    <td className={`${td} text-dim`}>{now ? dayTime(j.createdAt, now) : ""}</td>
                    <td className={`${td} font-mono text-xs`}>{secs(j.durationMs)}</td>
                    <td className={`${td} font-mono text-xs`}>
                      {j.attempts}/{j.maxAttempts}
                    </td>
                    <td className={td}>
                      <StatusTag tone={tone} text={text} pulse={pulse} />
                    </td>
                    <td className={`${td} pr-0 text-right`}>
                      {j.status === "failed" && !j.error?.endsWith("(retried)") && (
                        <Button variant="primary" size="sm" onClick={() => act(retry(j.id), "Queued again.")}>
                          Retry
                        </Button>
                      )}
                      {j.status === "queued" && (
                        <Button variant="ghost" size="sm" onClick={() => act(cancel(j.id), "Job cancelled.")}>
                          Cancel
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </TableCard>
    </>
  );
}
