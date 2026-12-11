"use client";

import { Plus, Search } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { InstancesTable } from "@/components/dashboard/instances-table";
import { describe } from "@/components/dashboard/status";
import { LoadError } from "@/components/shell/load-error";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useNow } from "@/lib/use-now";
import { useInstances } from "@/stores";
import type { Instance } from "@vps/types";
import { BASE } from "./nav";
import { GetStarted, PageTitle } from "./parts";

type Filter = "all" | "attention" | "updates";
const FILTERS: { id: Filter; label: string; test: (i: Instance, now: number | null) => boolean }[] = [
  { id: "all", label: "All", test: () => true },
  { id: "attention", label: "Needs attention", test: (i, now) => describe(i, now).attention },
  { id: "updates", label: "Update ready", test: (i) => !!i.updateAvailable },
];

/** Full instance list with filters and search. States: loading, error, empty, no matches. */
export function InstancesPage() {
  const instances = useInstances((s) => s.data);
  const status = useInstances((s) => s.status);
  const error = useInstances((s) => s.error);
  const load = useInstances((s) => s.load);
  const now = useNow();
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");

  useEffect(() => void load(), [load]);

  const title = (
    <PageTitle
      title="Instances"
      sub={instances ? `${instances.length} running on their own servers.` : " "}
      actions={
        <Link href={`${BASE}/apps`} className={buttonVariants({ variant: "primary", size: "sm" })}>
          <Plus strokeWidth={1.8} /> New instance
        </Link>
      }
    />
  );

  if (status === "error")
    return (
      <>
        {title}
        <LoadError what="your instances" message={error} retry={load} />
      </>
    );
  if (instances && instances.length === 0)
    return (
      <>
        {title}
        <GetStarted />
      </>
    );

  const needle = q.trim().toLowerCase();
  const active = FILTERS.find((f) => f.id === filter)!;
  const shown = instances?.filter(
    (i) => active.test(i, now) && (!needle || [i.name, i.appName, i.domain].some((s) => s.toLowerCase().includes(needle))),
  );

  return (
    <>
      {title}
      <div className="flex flex-wrap items-center justify-between gap-4 border border-b-0 border-line px-4">
        <div role="tablist" aria-label="Filter" className="flex max-w-full overflow-x-auto [scrollbar-width:none]">
          {FILTERS.map((f) => {
            const count = instances?.filter((i) => f.test(i, now)).length;
            const on = f.id === filter;
            return (
              <button
                key={f.id}
                role="tab"
                aria-selected={on}
                type="button"
                onClick={() => setFilter(f.id)}
                className={cn("relative flex h-12 shrink-0 items-center gap-2 px-3 text-sm whitespace-nowrap transition-colors", on ? "text-paper" : "text-dim hover:text-paper")}
              >
                {f.label}
                <span className="font-mono text-xs text-dim">{count ?? ""}</span>
                {on && (
                  <motion.span
                    layoutId="inst-filter"
                    className="absolute inset-x-0 -bottom-px h-0.5 bg-yellow"
                    transition={{ type: "spring", stiffness: 420, damping: 34 }}
                  />
                )}
              </button>
            );
          })}
        </div>
        <label className="flex h-9 w-[min(280px,100%)] items-center gap-2 border border-line px-3 text-sm focus-within:border-paper max-[640px]:mb-3">
          <Search strokeWidth={1.6} className="size-4 text-dim" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter by name, app or domain"
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-dim"
          />
        </label>
      </div>
      <div className="border border-line p-6 pt-4 max-[640px]:p-4">
        <InstancesTable
          instances={shown ?? null}
          now={now}
          hrefBase={`${BASE}/instances`}
          empty={needle ? `Nothing matches “${q.trim()}”.` : "No instances in this view."}
        />
      </div>
    </>
  );
}
