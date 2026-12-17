"use client";

import { useEffect, useState } from "react";
import { StatusTag } from "@/components/dashboard/status";
import { LoadError } from "@/components/shell/load-error";
import { Button } from "@/components/ui/button";
import { inputClass, Switch } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { duration } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { errText, toast, useServers } from "@/stores";
import type { ServerOverview } from "@vps/types";
import { td, th } from "./ui";

const AGENT = { waiting: { tone: "info", text: "Waiting" }, online: { tone: "ok", text: "Online" }, offline: { tone: "bad", text: "Offline" } } as const;

/** Real servers we created: the limit, the pause switch and what is running. States: loading, error, none, list. */
export function ServersPanel() {
  const data = useServers((s) => s.data);
  const status = useServers((s) => s.status);
  const error = useServers((s) => s.error);
  const load = useServers((s) => s.load);
  useEffect(() => void load(), [load]);

  if (status === "error" && !data) return <LoadError what="servers" message={error} retry={load} />;
  if (!data) return <Skeleton className="h-48 w-full" aria-label="Loading" />;
  // key resets the form whenever saved settings change
  return <Panel key={`${data.limit}-${data.paused}`} data={data} />;
}

function Panel({ data }: { data: ServerOverview }) {
  const save = useServers((s) => s.save);
  const now = useNow();
  const [limit, setLimit] = useState(data.limit === null ? "" : String(data.limit));
  const [busy, setBusy] = useState(false);
  const valid = limit === "" || /^\d{1,4}$/.test(limit);
  const next = limit === "" ? null : Number(limit);

  const apply = (settings: { limit: number | null; paused: boolean }, done: string) => {
    setBusy(true);
    save(settings)
      .then(
        () => toast(done),
        (e) => toast(errText(e), "bad"),
      )
      .finally(() => setBusy(false));
  };

  return (
    <section className="border border-line">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-b border-line px-5 py-4">
        <h2 className="text-[20px]">Servers</h2>
        <span className="font-mono text-sm text-dim">
          {data.servers.length}
          {data.limit === null ? " running, no limit" : ` of ${data.limit}`}
        </span>
        {data.waiting > 0 && <StatusTag tone="warn" text={`${data.waiting} ${data.waiting === 1 ? "order" : "orders"} waiting`} />}
        <label className="ml-auto flex items-center gap-3 text-sm">
          New servers
          <Switch
            label="Create new servers"
            checked={!data.paused}
            disabled={busy}
            onChange={(on) => apply({ limit: data.limit, paused: !on }, on ? "New servers are created again." : "Paused. Orders wait until you switch it back on.")}
          />
        </label>
      </div>

      <form
        className="flex flex-wrap items-end gap-3 border-b border-line px-5 py-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) apply({ limit: next, paused: data.paused }, next === null ? "Limit removed." : `Limit set to ${next}.`);
        }}
      >
        <label className="grid gap-1.5">
          <span className="label">Server limit</span>
          <input value={limit} onChange={(e) => setLimit(e.target.value.trim())} inputMode="numeric" placeholder="No limit" aria-invalid={!valid} className={cn(inputClass, "w-40 font-mono")} />
        </label>
        <Button type="submit" variant="ghost" size="sm" disabled={busy || !valid || next === data.limit}>
          Save limit
        </Button>
        <p className="min-w-0 text-xs text-dim">Empty means no limit. Orders over the limit wait; running servers are not touched.</p>
      </form>

      {data.servers.length === 0 ? (
        <p className="px-5 py-6 text-sm text-dim">No real servers yet.</p>
      ) : (
        <div className="overflow-x-auto px-5">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className={th}>Instance</th>
                <th className={th}>Provider id</th>
                <th className={th}>Address</th>
                <th className={th}>Status</th>
                <th className={th}>Agent</th>
                <th className={th}>Free memory</th>
                <th className={th}>Free disk</th>
              </tr>
            </thead>
            <tbody>
              {data.servers.map((s) => (
                <tr key={s.id}>
                  <td className={td}>{s.instanceName}</td>
                  <td className={cn(td, "font-mono")}>{s.providerId ?? "Not yet"}</td>
                  <td className={cn(td, "font-mono")}>
                    {s.ip || "Not yet"}
                    {s.hostname && (
                      <a href={`https://${s.hostname}`} target="_blank" rel="noreferrer" className="mt-1 block text-xs text-dim underline-offset-4 hover:underline">
                        {s.hostname}
                      </a>
                    )}
                  </td>
                  <td className={td}>
                    <StatusTag tone={s.error ? "bad" : s.status === "active" ? "ok" : "info"} text={s.error ? "Problem" : s.status === "active" ? "Running" : "Creating"} />
                    {s.error && <p className="mt-1 max-w-[320px] text-xs break-words text-bad">{s.error}</p>}
                  </td>
                  <td className={td}>
                    <StatusTag tone={AGENT[s.agent.state].tone} text={AGENT[s.agent.state].text} />
                    {s.agent.lastSeenAt && <p className="mt-1 text-xs whitespace-nowrap text-dim">{now ? `seen ${duration(s.agent.lastSeenAt, now)} ago` : ""}</p>}
                  </td>
                  <td className={cn(td, "font-mono whitespace-nowrap")}>{s.agent.memoryTotalMb ? `${s.agent.memoryAvailableMb} of ${s.agent.memoryTotalMb} MB` : "Not yet"}</td>
                  <td className={cn(td, "font-mono whitespace-nowrap")}>{s.agent.diskTotalGb ? `${s.agent.diskFreeGb} of ${s.agent.diskTotalGb} GB` : "Not yet"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
