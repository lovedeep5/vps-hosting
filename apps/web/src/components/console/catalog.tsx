"use client";

import { ArrowRight, Search } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AppGlyph } from "@/components/apps/app-glyph";
import { canInstall, LicenseTag } from "@/components/apps/license-tag";
import { EASE_OUT } from "@/components/motion";
import { LoadError } from "@/components/shell/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useApps } from "@/stores";
import type { CatalogApp } from "@vps/types";
import { BASE } from "./nav";
import { PageTitle } from "./parts";

const GRID = "grid grid-cols-3 border-t border-l border-line max-[1280px]:grid-cols-2 max-[700px]:grid-cols-1";

/** Console app catalog: category filter, search, cards that open the order page. */
export function ConsoleCatalog() {
  const apps = useApps((s) => s.data);
  const status = useApps((s) => s.status);
  const error = useApps((s) => s.error);
  const load = useApps((s) => s.load);
  const [cat, setCat] = useState("All");
  const [q, setQ] = useState("");
  useEffect(() => void load(), [load]);

  const title = <PageTitle title="Apps" sub="Pick an app. It gets its own server with SSL, daily backups and one-click updates." />;
  if (status === "error")
    return (
      <>
        {title}
        <LoadError what="the catalog" message={error} retry={load} />
      </>
    );

  const cats = ["All", ...new Set((apps ?? []).map((a) => a.category))];
  const needle = q.trim().toLowerCase();
  const shown = (apps ?? [])
    .filter((a) => (cat === "All" || a.category === cat) && (!needle || `${a.name} ${a.category} ${a.tagline}`.toLowerCase().includes(needle)))
    .sort((a, b) => Number(canInstall(b)) - Number(canInstall(a)));

  return (
    <>
      {title}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Category">
          {cats.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={cat === c}
              onClick={() => setCat(c)}
              className={cn(
                "caps h-8 border px-3 transition-colors",
                cat === c ? "border-paper bg-paper text-ink" : "border-line text-dim hover:border-paper hover:text-paper",
              )}
            >
              {c}
            </button>
          ))}
        </div>
        <label className="flex h-9 w-[min(280px,100%)] items-center gap-2 border border-line px-3 text-sm focus-within:border-paper">
          <Search strokeWidth={1.6} className="size-4 text-dim" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search apps" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-dim" />
        </label>
      </div>

      {!apps ? (
        <div className={GRID} aria-label="Loading apps">
          {Array.from({ length: 6 }, (_, n) => (
            <div key={n} className="flex gap-4 border-r border-b border-line p-5" aria-hidden>
              <Skeleton className="size-12" />
              <div className="grid flex-1 gap-2">
                <Skeleton className="h-5 w-28" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-6 w-24" />
              </div>
            </div>
          ))}
        </div>
      ) : apps.length === 0 ? (
        <div className="border border-line p-10">
          <h2>No apps available yet</h2>
          <p className="mt-2 text-dim">New apps are added once their license allows hosting.</p>
        </div>
      ) : shown.length === 0 ? (
        <div className="border border-line p-10 text-dim">Nothing matches. Try another category or search.</div>
      ) : (
        <div className={GRID}>
          {shown.map((a, n) => (
            <Card key={a.id} app={a} index={n} />
          ))}
        </div>
      )}
    </>
  );
}

function Card({ app, index }: { app: CatalogApp; index: number }) {
  const ok = canInstall(app);
  const body = (
    <>
      <AppGlyph glyph={app.glyph} color={app.color} size={48} className={ok ? undefined : "opacity-45 grayscale"} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-[18px]">{app.name}</h2>
          <span className="label shrink-0">{app.category}</span>
        </div>
        <p className="mt-1.5 text-sm text-dim">{app.tagline}</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <LicenseTag app={app} />
          {ok ? (
            <span className="ml-auto flex items-center gap-1.5 text-sm">
              From {money(app.fromPrice, app.currency)}/mo
              <ArrowRight strokeWidth={1.6} className="size-4 text-highlight transition-transform duration-300 group-hover:translate-x-1" />
            </span>
          ) : (
            <span className="ml-auto text-sm text-dim">Not available yet</span>
          )}
        </div>
      </div>
    </>
  );
  return (
    <motion.div
      data-reveal
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.55, ease: EASE_OUT, delay: 0.15 + index * 0.04 }}
      whileHover={ok ? "hover" : undefined}
      className="min-w-0 border-r border-b border-line"
    >
      {ok ? (
        <Link href={`${BASE}/new/${app.id}`} className="group flex h-full gap-4 p-5 transition-colors duration-300 hover:bg-raised">
          {body}
        </Link>
      ) : (
        <div className="flex h-full gap-4 p-5">{body}</div>
      )}
    </motion.div>
  );
}
