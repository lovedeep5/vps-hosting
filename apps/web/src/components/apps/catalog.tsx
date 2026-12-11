"use client";

import { ArrowRight } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useEffect } from "react";
import { Cells } from "@/components/dashboard/cells";
import { EASE_OUT } from "@/components/motion";
import { LoadError } from "@/components/shell/load-error";
import { PageHead } from "@/components/shell/page-head";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useApps } from "@/stores";
import type { CatalogApp } from "@vps/types";
import { AppGlyph } from "./app-glyph";
import { canInstall, LicenseTag } from "./license-tag";

const GRID = "grid-cols-4 max-[1180px]:grid-cols-2 max-[640px]:grid-cols-1";

/** App catalog. States: loading, error, empty, ready. */
export function Catalog() {
  const apps = useApps((s) => s.data);
  const status = useApps((s) => s.status);
  const error = useApps((s) => s.error);
  const load = useApps((s) => s.load);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <section>
      <PageHead
        crumb="Console / Apps"
        title={
          <h1>
            <span className="block">Pick an app.</span>
            <span className="block">We run the server.</span>
          </h1>
        }
        side={<p className="max-w-[340px] text-dim">Each app installs on its own server with SSL, backups and one-click updates.</p>}
      />

      {status === "error" ? (
        <LoadError what="the catalog" message={error} retry={load} />
      ) : !apps ? (
        <Cells className={GRID} aria-label="Loading apps">
          {Array.from({ length: 4 }, (_, n) => (
            <div key={n} className="flex min-h-[300px] flex-col gap-[18px]" aria-hidden>
              <Skeleton className="size-14" />
              <Skeleton className="h-7 w-32" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="mt-auto h-9 w-28" />
            </div>
          ))}
        </Cells>
      ) : apps.length === 0 ? (
        <Cells className="grid-cols-1">
          <div className="py-12">
            <h2>No apps available yet</h2>
            <p className="mt-2 max-w-[460px] text-dim">The catalog is empty right now. New apps are added once their license allows hosting.</p>
          </div>
        </Cells>
      ) : (
        <Cells className={GRID}>
          {apps.map((app, n) => (
            <AppCard key={app.id} app={app} index={n} />
          ))}
        </Cells>
      )}
    </section>
  );
}

function AppCard({ app, index }: { app: CatalogApp; index: number }) {
  const ok = canInstall(app);
  return (
    <motion.div
      data-reveal
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.55, ease: EASE_OUT, delay: 0.2 + index * 0.05 }}
      whileHover="hover"
      className="relative flex min-h-[300px] flex-col gap-[18px] overflow-hidden transition-colors duration-300 hover:bg-raised"
    >
      <AppGlyph glyph={app.glyph} color={app.color} />
      <div>
        <h2>
          {/* stretched link: the whole card opens the detail page */}
          <Link href={`/apps/${app.id}`} className="outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-highlight">
            {app.name}
          </Link>
        </h2>
        <p className="label mt-2">{app.category}</p>
      </div>
      <p className="flex-1 text-dim">{app.tagline}</p>
      <div className="flex flex-wrap items-center gap-3">
        <LicenseTag app={app} />
        {ok && <span className="text-[13px] text-dim">From {money(app.fromPrice, app.currency)}/mo</span>}
      </div>
      <div className="relative z-10">
        {ok ? (
          <Link href={`/new/${app.id}`} className={buttonVariants({ variant: "primary", size: "sm" })}>
            Install <ArrowRight strokeWidth={1.6} />
          </Link>
        ) : (
          <Button variant="ghost" size="sm" disabled className={cn("pointer-events-none")}>
            Not available
          </Button>
        )}
      </div>
    </motion.div>
  );
}
