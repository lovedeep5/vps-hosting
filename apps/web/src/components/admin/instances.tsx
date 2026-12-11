"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ADMIN } from "@/components/console/nav";
import { PageTitle, SIZE } from "@/components/console/parts";
import { StatusTag, type Tone } from "@/components/dashboard/status";
import { LoadError } from "@/components/shell/load-error";
import { inputClass } from "@/components/ui/field";
import { duration } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { useAdminInstances } from "@/stores";
import type { AdminInstance } from "@vps/types";
import { EmptyRow, FilterTabs, SearchBox, SkeletonRows, TableCard, td, th } from "./ui";

type F = "all" | "running" | "down" | "setup" | "failed" | "suspended";
const TESTS: Record<F, (i: AdminInstance) => boolean> = {
  all: () => true,
  running: (i) => i.status === "running" && i.health !== "down",
  down: (i) => i.status === "running" && i.health === "down",
  setup: (i) => ["ordered", "provisioning", "deploying"].includes(i.status),
  failed: (i) => i.status === "failed",
  suspended: (i) => i.status === "suspended",
};
const LABEL: Record<F, string> = {
  all: "All",
  running: "Healthy",
  down: "Down",
  setup: "Setting up",
  failed: "Failed",
  suspended: "Suspended",
};

function tag(i: AdminInstance): [Tone, string, boolean?] {
  if (TESTS.down(i)) return ["bad", "Down", true];
  if (TESTS.setup(i)) return ["info", "Setting up", true];
  if (i.status === "failed") return ["bad", "Failed"];
  if (i.status === "suspended") return ["warn", "Suspended"];
  return ["ok", "Running"];
}

export function AdminInstances() {
  const list = useAdminInstances((s) => s.data);
  const status = useAdminInstances((s) => s.status);
  const error = useAdminInstances((s) => s.error);
  const load = useAdminInstances((s) => s.load);
  const now = useNow();
  const [f, setF] = useState<F>("all");
  const [app, setApp] = useState("all");
  const [q, setQ] = useState("");
  useEffect(() => void load(), [load]);

  const title = <PageTitle title="Instances" sub={list ? `${list.length} servers across every customer.` : " "} />;
  if (status === "error" && !list)
    return (
      <>
        {title}
        <LoadError what="instances" message={error} retry={load} />
      </>
    );

  const apps = [...new Set(list?.map((i) => i.appName) ?? [])].sort();
  const needle = q.trim().toLowerCase();
  const shown = list?.filter(
    (i) =>
      TESTS[f](i) && (app === "all" || i.appName === app) && (!needle || `${i.name} ${i.ownerEmail} ${i.serverId} ${i.ipv4}`.toLowerCase().includes(needle)),
  );
  const stale = (i: AdminInstance) => !!now && i.status === "running" && now - Date.parse(i.agentSeenAt) > 5 * 60_000;

  return (
    <>
      {title}
      <TableCard
        toolbar={
          <>
            <FilterTabs
              id="admin-inst"
              value={f}
              onChange={setF}
              tabs={(Object.keys(TESTS) as F[]).map((k) => ({
                id: k,
                label: LABEL[k],
                count: list?.filter(TESTS[k]).length,
              }))}
            />
            <div className="flex flex-wrap gap-2 sm:flex-nowrap">
              <select aria-label="App" value={app} onChange={(e) => setApp(e.target.value)} className={cn(inputClass, "h-9 w-auto bg-ink px-2 text-sm")}>
                <option value="all">All apps</option>
                {apps.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
              <SearchBox value={q} onChange={setQ} placeholder="Name, owner, server or IP" />
            </div>
          </>
        }
      >
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th className={th}>Instance</th>
              <th className={th}>App</th>
              <th className={th}>Size</th>
              <th className={th}>Region</th>
              <th className={th}>Server</th>
              <th className={th}>Agent</th>
              <th className={th}>Status</th>
            </tr>
          </thead>
          <tbody>
            {!shown ? (
              <SkeletonRows cols={7} />
            ) : shown.length === 0 ? (
              <EmptyRow cols={7}>{list?.length ? "No instances match." : "No instances yet."}</EmptyRow>
            ) : (
              shown.map((i) => {
                const [tone, text, pulse] = tag(i);
                return (
                  <tr key={i.id} className="hover:bg-raised">
                    <td className={td}>
                      <Link href={`${ADMIN}/instances/${i.id}`} className="block font-semibold hover:underline">
                        {i.name}
                      </Link>
                      <span className="block text-xs text-dim">{i.ownerEmail}</span>
                    </td>
                    <td className={td}>
                      {i.appName} <span className="text-dim">{i.appVersion}</span>
                    </td>
                    <td className={td}>{SIZE[i.size]}</td>
                    <td className={`${td} font-mono text-xs`}>{i.region}</td>
                    <td className={td}>
                      <span className="block font-mono text-xs">{i.serverId}</span>
                      <span className="block font-mono text-xs text-dim">{i.ipv4}</span>
                    </td>
                    <td className={td}>
                      <span className={cn("block font-mono text-xs", i.agentVersion !== "0.9.4" && "text-warn")}>{i.agentVersion}</span>
                      <span className={cn("block text-xs", stale(i) ? "text-bad" : "text-dim")}>{now ? `seen ${duration(i.agentSeenAt, now)} ago` : ""}</span>
                    </td>
                    <td className={td}>
                      <StatusTag tone={tone} text={text} pulse={pulse} />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </TableCard>
      <p className="mt-3 text-xs text-dim">Agent 0.9.4 is current; older versions are highlighted. Heartbeats older than 5 minutes show in red.</p>
    </>
  );
}
