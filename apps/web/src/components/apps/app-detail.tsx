"use client";

import { ArrowRight, ArrowUpRight, Check } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Cells } from "@/components/dashboard/cells";
import { CellReveal, Reveal } from "@/components/motion";
import { LoadError } from "@/components/shell/load-error";
import { PageHead } from "@/components/shell/page-head";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { money, SIZE } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useApps } from "@/stores";
import type { CatalogApp } from "@vps/types";
import { AppGlyph } from "./app-glyph";
import { canInstall, LicenseTag } from "./license-tag";

const INCLUDED = ["Its own server", "SSL on your domain", "Daily backups, kept 7 days", "One-click updates with rollback"];

/** App detail. States: loading, error, not found, ready (installable or not). */
export function AppDetail({ id }: { id: string }) {
  const apps = useApps((s) => s.data);
  const status = useApps((s) => s.status);
  const error = useApps((s) => s.error);
  const load = useApps((s) => s.load);

  useEffect(() => {
    load();
  }, [load]);

  const app = apps?.find((a) => a.id === id);

  if (status === "error")
    return (
      <section>
        <PageHead crumb="Console / Apps" title="App" />
        <LoadError what="this app" message={error} retry={load} />
      </section>
    );
  if (!apps) return <AppDetailSkeleton />;
  if (!app)
    return (
      <section>
        <PageHead
          crumb="Console / Apps"
          title="No such app."
          lede={<p>There is no app called &ldquo;{id}&rdquo; in the catalog. It may have been removed.</p>}
          side={
            <Link href="/apps" className={buttonVariants({ variant: "ghost" })}>
              All apps
            </Link>
          }
        />
      </section>
    );
  return <Ready app={app} />;
}

function Ready({ app }: { app: CatalogApp }) {
  const ok = canInstall(app);
  const install = ok ? (
    <Link href={`/new/${app.id}`} className={buttonVariants({ variant: "primary" })}>
      Install {app.name} <ArrowRight strokeWidth={1.6} />
    </Link>
  ) : (
    <Button variant="ghost" disabled>
      Not available
    </Button>
  );

  return (
    <section>
      <PageHead
        crumb={
          <>
            <Link href="/apps" className="hover:text-paper">
              Console / Apps
            </Link>{" "}
            / {app.name}
          </>
        }
        title={
          <div className="flex items-center gap-6">
            <AppGlyph glyph={app.glyph} color={app.color} size={72} className="max-[640px]:hidden" />
            <h1>{app.name}</h1>
          </div>
        }
        lede={<p>{app.tagline}</p>}
        side={
          <div className="flex flex-wrap items-center gap-3">
            <a href={app.website} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "ghost" })}>
              Website <ArrowUpRight strokeWidth={1.6} />
            </a>
            {install}
          </div>
        }
      />

      {!ok && (
        <Reveal index={3} className="mb-8 flex flex-wrap items-center justify-between gap-6 bg-yellow px-7 py-6 text-on">
          <div>
            <p className="label text-on/65">Not available yet</p>
            <p className="mt-1.5 text-[22px] font-bold tracking-[-.02em]">
              {app.license.commercialHosting === "pending" ? "Waiting on the license holder." : app.license.commercialHosting === "yes" ? "We are still preparing this app." : "The license does not allow hosting."}
            </p>
            <p className="mt-1 max-w-[560px]">
              {app.license.commercialHosting === "pending"
                ? `We only offer ${app.name} once its makers approve hosting in writing. You can still read about it here.`
                : app.license.commercialHosting === "yes"
                  ? `${app.name} can be ordered once we have finished setting it up and testing it.`
                  : `${app.name}'s license does not allow it to be sold as a hosted service.`}
            </p>
          </div>
        </Reveal>
      )}

      <Cells className="grid-cols-[2fr_1fr] max-[980px]:grid-cols-1">
        <CellReveal index={0}>
          <h2>About</h2>
          <p className="mt-4 max-w-[620px] text-[17px] text-dim">{app.description}</p>
          <ul className="mt-8 border-t border-line">
            {app.features.map((f) => (
              <li key={f} className="flex items-center gap-3 border-b border-line py-3.5">
                <span aria-hidden className="size-2 bg-highlight" />
                {f}
              </li>
            ))}
          </ul>
          <p className="label mt-10">Included with every instance</p>
          <ul className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 max-[640px]:grid-cols-1">
            {INCLUDED.map((f) => (
              <li key={f} className="flex items-center gap-2.5 text-dim">
                <Check strokeWidth={1.8} className="size-4 text-ok" />
                {f}
              </li>
            ))}
          </ul>
        </CellReveal>

        <CellReveal index={1} className="flex flex-col">
          <p className="label">Details</p>
          <dl className="mt-2">
            <Row k="Version">{app.version}</Row>
            <Row k="Category">{app.category}</Row>
            <Row k="Smallest size">{SIZE[app.minSize]}</Row>
            <Row k="License">
              <a href={app.license.url} target="_blank" rel="noreferrer" className="underline decoration-line underline-offset-4 hover:decoration-paper">
                {app.license.name}
              </a>
            </Row>
            <Row k="Hosting">
              <LicenseTag app={app} short />
            </Row>
          </dl>
          <div className="mt-6 flex items-end justify-between">
            <span className="label">Per month, from</span>
            <span className={cn("text-[32px] leading-none font-bold tracking-[-.03em]", !ok && "text-dim")}>
              {money(app.fromPrice, app.currency)}
            </span>
          </div>
          <div className="mt-6 *:w-full">{install}</div>
          {ok && <p className="mt-3 text-[13px] text-dim">Pay monthly, or less per month for longer. Cancel any time.</p>}
        </CellReveal>
      </Cells>
    </section>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-line py-3.5">
      <dt className="text-dim">{k}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

export function AppDetailSkeleton() {
  return (
    <section aria-label="Loading app">
      <div className="pt-[88px] pb-14">
        <Skeleton className="h-3 w-40" />
        <div className="mt-[18px] flex items-center gap-6">
          <Skeleton className="size-[72px]" />
          <Skeleton className="h-14 w-56" />
        </div>
        <Skeleton className="mt-5 h-5 w-[min(420px,80%)]" />
      </div>
      <Cells className="grid-cols-[2fr_1fr] max-[980px]:grid-cols-1" aria-hidden>
        <div className="grid gap-4">
          <Skeleton className="h-7 w-28" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-4/5" />
          {Array.from({ length: 4 }, (_, n) => (
            <Skeleton key={n} className="h-10 w-full" />
          ))}
        </div>
        <div className="grid content-start gap-4">
          {Array.from({ length: 5 }, (_, n) => (
            <Skeleton key={n} className="h-10 w-full" />
          ))}
          <Skeleton className="h-12 w-full" />
        </div>
      </Cells>
    </section>
  );
}
