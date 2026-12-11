"use client";

import { RefreshCw, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { LoadError } from "@/components/shell/load-error";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { IDLE, useLogs } from "@/stores";
import type { Instance, LogLine } from "@vps/types";

const LEVELS = [
  { id: "all", label: "All" },
  { id: "warn", label: "Warnings" },
  { id: "error", label: "Errors" },
] as const;
const COLOR: Record<LogLine["level"], string> = { info: "text-dim", warn: "text-warn", error: "text-bad" };
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

export function LogsTab({ i }: { i: Instance }) {
  const entry = useLogs((s) => s.byKey[i.id] ?? IDLE);
  const load = useLogs((s) => s.load);
  const [level, setLevel] = useState<(typeof LEVELS)[number]["id"]>("all");
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => void load(i.id), [load, i.id]);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [entry.data, level, q]);

  if (entry.status === "error" && !entry.data) return <LoadError what="logs" message={entry.error} retry={() => load(i.id)} />;

  const needle = q.trim().toLowerCase();
  const lines = (entry.data ?? []).filter(
    (l) => (level === "all" || l.level === level || (level === "warn" && l.level === "error")) && (!needle || l.message.toLowerCase().includes(needle)),
  );

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex" role="group" aria-label="Level">
          {LEVELS.map((l) => (
            <button
              key={l.id}
              type="button"
              aria-pressed={level === l.id}
              onClick={() => setLevel(l.id)}
              className={cn("caps -ml-px h-9 border px-3 first:ml-0", level === l.id ? "relative border-paper bg-paper text-ink" : "border-line text-dim hover:text-paper")}
            >
              {l.label}
            </button>
          ))}
        </div>
        <label className="flex h-9 min-w-0 flex-1 basis-[220px] items-center gap-2 border border-line px-3 text-sm focus-within:border-paper">
          <Search strokeWidth={1.6} className="size-4 text-dim" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search logs" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-dim" />
        </label>
        <Button variant="ghost" size="sm" onClick={() => load(i.id)} disabled={entry.status === "loading"}>
          <RefreshCw strokeWidth={1.6} className={entry.status === "loading" ? "animate-spin" : undefined} /> Refresh
        </Button>
      </div>
      <div ref={box} tabIndex={0} role="log" aria-label="Log output" className="h-[460px] overflow-auto outline-none focus-visible:border-highlight border border-line bg-raised/40 p-4 font-mono text-[13px] leading-6">
        {!entry.data ? (
          <div className="grid gap-2" aria-label="Loading">
            {Array.from({ length: 8 }, (_, n) => (
              <Skeleton key={n} className="h-4" style={{ width: `${50 + ((n * 17) % 45)}%` }} />
            ))}
          </div>
        ) : lines.length === 0 ? (
          <p className="text-dim">No lines match.</p>
        ) : (
          lines.map((l, n) => (
            <div key={n} className="flex gap-4 whitespace-pre">
              <span className="text-dim">{time(l.at)}</span>
              <span className={cn("w-11 shrink-0 uppercase", COLOR[l.level])}>{l.level}</span>
              <span className={l.level === "info" ? undefined : COLOR[l.level]}>{l.message}</span>
            </div>
          ))
        )}
      </div>
      <p className="mt-2 text-xs text-dim">Last 500 lines from the app container. Times are in your time zone.</p>
    </div>
  );
}
