"use client";

import { useEffect, useState } from "react";
import { PageTitle } from "@/components/console/parts";
import { StatusTag, type Tone } from "@/components/dashboard/status";
import { LoadError } from "@/components/shell/load-error";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Switch } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { duration, money } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { errText, toast, useProviders } from "@/stores";
import type { Provider } from "@vps/types";
import { ServersPanel } from "./servers-panel";
import { td, th } from "./ui";

const STATUS: Record<Provider["status"], [Tone, string]> = { live: ["ok", "Live"], paused: ["warn", "Paused"], planned: ["info", "Planned"] };
const API: Record<Provider["api"], [Tone, string]> = {
  ok: ["ok", "API ok"],
  degraded: ["warn", "API slow"],
  down: ["bad", "API down"],
  "n/a": ["info", "Not connected"],
};

/** Cloud providers behind our tiers: status, API health, server quota, regions (open/close for new orders), server types. */
export function AdminProviders() {
  const list = useProviders((s) => s.data);
  const status = useProviders((s) => s.status);
  const error = useProviders((s) => s.error);
  const load = useProviders((s) => s.load);
  useEffect(() => void load(), [load]);

  const title = (
    <PageTitle
      title="Providers"
      sub="Where customer servers run. Closing a region or pausing a provider stops new orders there; running servers are not touched. New providers are added one at a time (plan phase 8)."
    />
  );
  if (status === "error" && !list)
    return (
      <>
        {title}
        <div className="mb-6">
          <ServersPanel />
        </div>
        <LoadError what="providers" message={error} retry={load} />
      </>
    );
  return (
    <>
      {title}
      <div className="mb-6">
        <ServersPanel />
      </div>
      {!list ? (
        <Skeleton className="h-96 w-full" />
      ) : (
        <div className="grid gap-6">
          {list.map((p) => (
            <ProviderCard key={p.id} p={p} />
          ))}
        </div>
      )}
    </>
  );
}

function ProviderCard({ p }: { p: Provider }) {
  const setRegion = useProviders((s) => s.setRegion);
  const setPaused = useProviders((s) => s.setPaused);
  const now = useNow();
  const [busy, setBusy] = useState<string | null>(null);
  const [pausing, setPausing] = useState(false);
  const planned = p.status === "planned";
  const [tone, text] = STATUS[p.status];
  const [apiTone, apiText] = API[p.api];
  const used = p.serverLimit ? p.servers / p.serverLimit : 0;

  const toggle = (code: string, name: string, on: boolean) => {
    setBusy(code);
    setRegion(p.id, code, on)
      .then(
        () => toast(on ? `${name} is open for new orders.` : `${name} is closed for new orders. Running servers stay.`),
        (e) => toast(errText(e), "bad"),
      )
      .finally(() => setBusy(null));
  };

  return (
    <section className={cn("border border-line", planned && "border-dashed")}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-b border-line px-5 py-4">
        <h2 className="text-[20px]">{p.name}</h2>
        <StatusTag tone={tone} text={text} />
        <StatusTag tone={apiTone} text={apiText} />
        {p.checkedAt && now && <span className="text-xs text-dim">checked {duration(p.checkedAt, now)} ago</span>}
        {!planned && (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto"
            onClick={() =>
              p.status === "live"
                ? setPausing(true)
                : setPaused(p.id, false).then(
                    () => toast(`${p.name} takes orders again.`),
                    (e) => toast(errText(e), "bad"),
                  )
            }
          >
            {p.status === "live" ? "Pause new orders" : "Resume"}
          </Button>
        )}
      </div>

      {planned ? (
        <p className="px-5 py-4 text-sm text-dim">
          Not integrated yet. Before it goes live: check the API covers create, delete, resize, snapshots and quotas, then build its driver. {p.serverTypes.length
            ? `${p.regions.length} regions and ${p.serverTypes.length} server types are listed for planning.`
            : "Server types and prices still need checking."}
        </p>
      ) : (
        <div className="grid grid-cols-[1fr_1.4fr] max-[1100px]:grid-cols-1">
          <div className="border-r border-line p-5 max-[1100px]:border-r-0 max-[1100px]:border-b">
            <p className="label">Servers</p>
            <p className="mt-3 font-mono text-[28px] font-semibold">
              {p.servers}
              <span className="text-[15px] text-dim"> / {p.serverLimit}</span>
            </p>
            <div className="mt-3 h-1.5 bg-raised-2">
              <div
                className={cn("h-full", used > 0.85 ? "bg-watermelon" : used > 0.7 ? "bg-yellow" : "bg-paper")}
                style={{ width: `${Math.min(100, used * 100)}%` }}
              />
            </div>
            <p className={cn("mt-2 text-xs", used > 0.7 ? "text-warn" : "text-dim")}>
              {used > 0.7 ? "Ask the provider to raise the limit before it runs out." : "Account limit set by the provider."}
            </p>

            <p className="label mt-7">Server types</p>
            <ul className="mt-2">
              {p.serverTypes.map((s) => (
                <li key={s.sku} className="flex justify-between gap-3 border-t border-line py-2 text-sm first:border-t-0">
                  <span className="font-mono">{s.sku}</span>
                  <span className="text-dim">
                    {s.cpu} CPU, {s.memoryGb} GB, {s.diskGb} GB
                  </span>
                  <span className="font-mono">{money(s.cost)}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="p-5">
            <p className="label">Regions</p>
            <ul className="mt-2">
              {p.regions.map((rg) => (
                <li key={rg.code} className="flex items-center justify-between gap-4 border-t border-line py-3 first:border-t-0">
                  <span>
                    <span className="block">
                      {rg.name} <span className="text-dim">{rg.city}</span>
                    </span>
                    <span className="block font-mono text-xs text-dim">{rg.code}</span>
                  </span>
                  <Switch
                    label={`${rg.name} open for orders`}
                    checked={rg.enabled}
                    disabled={busy === rg.code || p.status !== "live"}
                    onChange={(on) => toggle(rg.code, rg.name, on)}
                  />
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {planned && (
        <div className="overflow-x-auto border-t border-line px-5 pb-1" role="region" aria-label="Planned regions" tabIndex={0}>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className={`${th} pt-3`}>Region</th>
                <th className={`${th} pt-3`}>Code</th>
              </tr>
            </thead>
            <tbody>
              {p.regions.map((rg) => (
                <tr key={rg.code} className="text-dim">
                  <td className={td}>
                    {rg.name}, {rg.city}
                  </td>
                  <td className={`${td} font-mono text-xs`}>{rg.code}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={pausing}
        onOpenChange={setPausing}
        title={`Pause new orders on ${p.name}?`}
        confirmText="Pause"
        danger
        onConfirm={async () => {
          await setPaused(p.id, true);
          toast(`${p.name} paused for new orders.`);
        }}
      >
        <p>Customers cannot order in its regions until you resume. Its {p.servers} running servers keep running.</p>
      </ConfirmDialog>
    </section>
  );
}
