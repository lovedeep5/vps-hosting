"use client";

import { Eye, EyeOff, Lock, Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { LoadError } from "@/components/shell/load-error";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { IDLE, instanceActions, ORDERS_ONLY, toast, useEnv } from "@/stores";
import type { EnvVar, Instance } from "@vps/types";

const input = "h-10 w-full min-w-0 border border-line bg-transparent px-3 font-mono text-sm outline-none focus:border-paper disabled:text-dim";

export function EnvTab({ i }: { i: Instance }) {
  const entry = useEnv((s) => s.byKey[i.id] ?? IDLE);
  const load = useEnv((s) => s.load);
  useEffect(() => void load(i.id), [load, i.id]);

  if (entry.status === "error" && !entry.data) return <LoadError what="environment variables" message={entry.error} retry={() => load(i.id)} />;
  if (!entry.data)
    return (
      <div className="grid gap-3" aria-label="Loading">
        {[0, 1, 2, 3].map((n) => (
          <Skeleton key={n} className="h-10 w-full" />
        ))}
      </div>
    );
  // key resets the editor whenever saved data changes
  return <Editor key={JSON.stringify(entry.data)} i={i} saved={entry.data} />;
}

function Editor({ i, saved }: { i: Instance; saved: EnvVar[] }) {
  const managed = saved.filter((v) => v.managed);
  const [rows, setRows] = useState(saved.filter((v) => !v.managed));
  const [shown, setShown] = useState<Record<number, boolean>>({});
  const [confirm, setConfirm] = useState(false);
  const dirty = JSON.stringify(rows) !== JSON.stringify(saved.filter((v) => !v.managed));

  const set = (n: number, patch: Partial<EnvVar>) => setRows(rows.map((r, k) => (k === n ? { ...r, ...patch } : r)));

  return (
    <div className="grid gap-6">
      <div>
        <h2 className="text-[17px]">Environment variables</h2>
        <p className="mt-1 max-w-[680px] text-sm text-dim">
          Add any variable {i.appName} understands. {ORDERS_ONLY ? "It is applied when your server starts." : "Saving restarts the app (about 30 seconds offline)."} Variables
          marked Managed are set by us and change automatically.
        </p>
      </div>

      <div className="border border-line">
        <div className="caps grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_88px] gap-3 border-b border-line px-5 py-3 text-dim max-[700px]:hidden">
          <span>Name</span>
          <span>Value</span>
          <span />
        </div>
        {managed.map((v) => (
          <div key={v.key} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_88px] items-center gap-3 border-b border-line px-5 py-3 max-[700px]:grid-cols-1">
            <div className="min-w-0">
              <p className="truncate font-mono text-sm">{v.key}</p>
              {v.description && <p className="truncate text-xs text-dim">{v.description}</p>}
            </div>
            <p className="truncate font-mono text-sm text-dim">{v.secret ? "••••••••••••" : v.value}</p>
            <span className="caps flex items-center gap-1.5 text-[10px] text-dim">
              <Lock strokeWidth={1.6} className="size-3.5" /> Managed
            </span>
          </div>
        ))}
        {rows.map((v, n) => (
          <div key={n} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_88px] items-start gap-3 border-b border-line px-5 py-3 max-[700px]:grid-cols-1">
            <div className="min-w-0">
              <input aria-label="Name" value={v.key} onChange={(e) => set(n, { key: e.target.value.replace(/\s/g, "_") })} placeholder="NAME" spellCheck={false} className={input} />
              {v.description && <p className="mt-1 truncate text-xs text-dim">{v.description}</p>}
            </div>
            <div className="flex min-w-0 gap-2">
              <input
                aria-label={`Value of ${v.key || "new variable"}`}
                type={v.secret && !shown[n] ? "password" : "text"}
                value={v.value}
                onChange={(e) => set(n, { value: e.target.value })}
                placeholder={v.secret && saved.some((o) => o.key === v.key && o.secret && !o.value) ? "Saved. Type to replace." : undefined}
                spellCheck={false}
                className={input}
              />
              {v.secret && (
                <button
                  type="button"
                  aria-label={shown[n] ? "Hide value" : "Show value"}
                  onClick={() => setShown({ ...shown, [n]: !shown[n] })}
                  className="grid size-10 shrink-0 place-items-center border border-line text-dim hover:border-paper hover:text-paper"
                >
                  {shown[n] ? <EyeOff strokeWidth={1.6} className="size-4" /> : <Eye strokeWidth={1.6} className="size-4" />}
                </button>
              )}
            </div>
            <div className="flex h-10 items-center gap-1.5">
              <label className={cn("caps flex cursor-pointer items-center gap-1.5 text-[10px]", v.secret ? "text-paper" : "text-dim")}>
                <input type="checkbox" checked={v.secret} onChange={(e) => set(n, { secret: e.target.checked })} className="accent-yellow" />
                Secret
              </label>
              <button
                type="button"
                aria-label={`Remove ${v.key || "variable"}`}
                onClick={() => setRows(rows.filter((_, k) => k !== n))}
                className="ml-auto grid size-8 place-items-center text-dim hover:text-bad"
              >
                <X strokeWidth={1.6} className="size-4" />
              </button>
            </div>
          </div>
        ))}
        <button
          type="button"
          onClick={() => setRows([...rows, { key: "", value: "", secret: false, managed: false }])}
          className="caps flex w-full items-center gap-2 px-5 py-3.5 text-dim transition-colors hover:bg-raised hover:text-paper"
        >
          <Plus strokeWidth={1.6} className="size-4" /> Add variable
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" disabled={!dirty || !!i.activeJob} onClick={() => setConfirm(true)}>
          {ORDERS_ONLY ? "Save" : "Save and restart"}
        </Button>
        <Button variant="ghost" disabled={!dirty} onClick={() => setRows(saved.filter((v) => !v.managed))}>
          Discard changes
        </Button>
        {dirty && <span className="text-sm text-dim">Unsaved changes.</span>}
      </div>

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={ORDERS_ONLY ? "Save variables?" : "Save and restart?"}
        confirmText={ORDERS_ONLY ? "Save" : "Save and restart"}
        onConfirm={async () => {
          await instanceActions.saveEnv(i.id, rows);
          toast(ORDERS_ONLY ? "Variables saved." : `Saved. ${i.name} is restarting.`);
        }}
      >
        <p>
          {ORDERS_ONLY ? `${i.appName} gets these settings when your server starts.` : `${i.appName} restarts to pick up the new settings. It is offline for about 30 seconds.`}
        </p>
      </ConfirmDialog>
    </div>
  );
}
