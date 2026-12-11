"use client";

import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AppGlyph } from "@/components/apps/app-glyph";
import { canInstall, LicenseTag } from "@/components/apps/license-tag";
import { CellReveal, Reveal } from "@/components/motion";
import { LoadError } from "@/components/shell/load-error";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";
import { errText, toast, useApps, useInstances, useOrderOptions } from "@/stores";
import type { CatalogApp, OrderOptions, SizeId } from "@vps/types";
import { BASE } from "./nav";

const RANK: Record<SizeId, number> = { small: 0, medium: 1, large: 2 };
const NAME_RE = /^[a-z][a-z0-9-]{1,30}[a-z0-9]$/;

function nameProblem(name: string, taken: string[]): string | null {
  if (!name) return "Pick a name.";
  if (name.length < 3) return "At least 3 characters.";
  if (!NAME_RE.test(name)) return "Lowercase letters, numbers and dashes. Start with a letter.";
  if (taken.includes(name)) return "You already have an instance with this name.";
  return null;
}

/** New instance: size, region, name, order summary. States: loading, error, unknown app, app not installable. */
export function NewInstance({ appId }: { appId: string }) {
  const apps = useApps((s) => s.data);
  const appsStatus = useApps((s) => s.status);
  const loadApps = useApps((s) => s.load);
  const options = useOrderOptions((s) => s.data);
  const optStatus = useOrderOptions((s) => s.status);
  const optError = useOrderOptions((s) => s.error);
  const loadOptions = useOrderOptions((s) => s.load);
  const instances = useInstances((s) => s.data);
  const loadInstances = useInstances((s) => s.load);

  useEffect(() => {
    loadApps();
    loadOptions();
    loadInstances();
  }, [loadApps, loadOptions, loadInstances]);

  const back = (
    <Link href={`${BASE}/apps`} className="caps mb-6 inline-flex items-center gap-2 text-dim transition-colors hover:text-paper">
      <ArrowLeft strokeWidth={1.6} className="size-3.5" /> All apps
    </Link>
  );

  if (appsStatus === "error" || optStatus === "error")
    return (
      <>
        {back}
        <LoadError what="this page" message={optError} retry={() => (loadApps(), loadOptions())} />
      </>
    );
  if (!apps || !options || !instances) return <OrderSkeleton back={back} />;

  const app = apps.find((a) => a.id === appId);
  if (!app || !canInstall(app))
    return (
      <>
        {back}
        <div className="border border-line p-10">
          <h1 className="text-[28px] tracking-[-.03em]">{app ? `${app.name} is not available yet.` : "No such app."}</h1>
          <p className="mt-2 max-w-[520px] text-dim">
            {app ? "We only offer an app once its license allows hosting it for you." : `There is no app called “${appId}” in the catalog.`}
          </p>
          <Link href={`${BASE}/apps`} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "mt-6")}>
            Browse apps
          </Link>
        </div>
      </>
    );

  return (
    <>
      {back}
      <OrderForm app={app} options={options} taken={instances.map((i) => i.name)} />
    </>
  );
}

function OrderForm({ app, options, taken }: { app: CatalogApp; options: OrderOptions; taken: string[] }) {
  const router = useRouter();
  const create = useInstances((s) => s.create);
  const allowed = options.sizes.filter((s) => RANK[s.id] >= RANK[app.minSize]);
  const [size, setSize] = useState<SizeId>((allowed.find((s) => s.id === "medium") ?? allowed[0]).id);
  const [region, setRegion] = useState(options.regions[0].code);
  const firstFree = [app.id, ...[2, 3, 4, 5].map((n) => `${app.id}-${n}`)].find((n) => !taken.includes(n)) ?? "";
  const [name, setName] = useState(firstFree);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chosen = options.sizes.find((s) => s.id === size)!;
  const where = options.regions.find((r) => r.code === region)!;
  const problem = nameProblem(name, taken);

  const submit = async () => {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    setError(null);
    try {
      const inst = await create({ appId: app.id, name, size, region });
      toast(`${inst.name} is being set up. This takes about five minutes.`);
      router.push(`${BASE}/instances/${inst.id}`);
    } catch (e) {
      setError(errText(e));
      setBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_360px] items-start gap-8 max-[1180px]:grid-cols-1">
      <div className="min-w-0">
        <Reveal index={0} y={12} className="flex items-center gap-5">
          <AppGlyph glyph={app.glyph} color={app.color} size={56} />
          <div className="min-w-0">
            <h1 className="text-[32px] tracking-[-.035em]">New {app.name} instance</h1>
            <p className="mt-1 text-dim">
              {app.tagline} Version {app.version}.
            </p>
          </div>
        </Reveal>

        <Section n={1} title="Size" note={app.minSize !== "small" ? `${app.name} needs ${options.sizes.find((s) => s.id === app.minSize)?.name} or larger.` : "You can resize later."}>
          <div role="radiogroup" aria-label="Size" className="grid grid-cols-3 border-t border-l border-line max-[700px]:grid-cols-1">
            {options.sizes.map((s, n) => {
              const ok = RANK[s.id] >= RANK[app.minSize];
              const on = s.id === size;
              return (
                <CellReveal key={s.id} index={n} className="border-r border-b border-line">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={on}
                    disabled={!ok}
                    onClick={() => setSize(s.id)}
                    className={cn(
                      "block h-full w-full p-5 text-left transition-colors duration-300",
                      on ? "bg-paper text-ink" : ok ? "hover:bg-raised" : "cursor-not-allowed opacity-40",
                    )}
                  >
                    <span className={cn("caps", on ? "text-ink/60" : "text-dim")}>{s.name}</span>
                    <span className="mt-3 block text-[34px] leading-none font-bold tracking-[-.04em]">
                      {money(s.price, s.currency)}
                      <small className="ml-1 text-[.4em] font-normal tracking-normal opacity-60">/mo</small>
                    </span>
                    <span className={cn("mt-3 block text-sm", on ? "text-ink/70" : "text-dim")}>
                      {s.cpu} CPU, {s.memoryGb} GB memory, {s.diskGb} GB disk
                    </span>
                  </button>
                </CellReveal>
              );
            })}
          </div>
        </Section>

        <Section n={2} title="Region" note="Pick the one closest to your visitors.">
          <div role="radiogroup" aria-label="Region" className="grid grid-cols-5 border-t border-l border-line max-[1400px]:grid-cols-3 max-[700px]:grid-cols-2">
            {options.regions.map((r) => {
              const on = r.code === region;
              return (
                <button
                  key={r.code}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setRegion(r.code)}
                  className={cn("border-r border-b border-line p-4 text-left transition-colors duration-300", on ? "bg-paper text-ink" : "hover:bg-raised")}
                >
                  <span className="block font-semibold">{r.name}</span>
                  <span className={cn("block text-sm", on ? "text-ink/70" : "text-dim")}>{r.city}</span>
                </button>
              );
            })}
          </div>
        </Section>

        <Section n={3} title="Name" note="Used in the address. You can connect your own domain after setup.">
          <label className="flex h-12 max-w-[560px] items-center border border-line focus-within:border-paper">
            <input
              value={name}
              onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
              onBlur={() => setTouched(true)}
              maxLength={32}
              spellCheck={false}
              aria-invalid={touched && !!problem}
              aria-describedby="name-help"
              className="h-full min-w-0 flex-1 bg-transparent px-4 font-mono outline-none"
            />
            <span className="border-l border-line px-4 font-mono text-sm text-dim">.{options.baseDomain}</span>
          </label>
          <p id="name-help" className={cn("mt-2 text-sm", touched && problem ? "text-bad" : "text-dim")}>
            {touched && problem ? problem : "Lowercase letters, numbers and dashes."}
          </p>
        </Section>

        <Section n={4} title={`What you get with ${app.name}`}>
          <ul className="grid grid-cols-2 gap-x-8 gap-y-2.5 max-[700px]:grid-cols-1">
            {[...app.features, "Its own server, not shared", "Daily backups, kept 7 days", "Updates with automatic rollback", "SSL on every address"].map((f) => (
              <li key={f} className="flex items-center gap-2.5 text-sm">
                <Check strokeWidth={1.8} className="size-4 shrink-0 text-ok" />
                {f}
              </li>
            ))}
          </ul>
          <div className="mt-5 flex items-center gap-3 text-sm text-dim">
            <LicenseTag app={app} /> Open source.
          </div>
        </Section>
      </div>

      <Reveal index={2} y={12} className="sticky top-24 border border-line max-[1180px]:static">
        <p className="label border-b border-line px-6 py-4">Order summary</p>
        <dl className="px-6">
          <Row k="App">
            {app.name} {app.version}
          </Row>
          <Row k="Size">
            {chosen.name}, {chosen.cpu} CPU / {chosen.memoryGb} GB
          </Row>
          <Row k="Region">{where.name}</Row>
          <Row k="Address">
            <span className="font-mono text-sm break-all">
              {name || "…"}.{options.baseDomain}
            </span>
          </Row>
          <Row k="Backups">
            <span className="text-ok">Included</span>
          </Row>
          <Row k="Due today">{money(0, chosen.currency)}</Row>
        </dl>
        <div className="flex items-end justify-between px-6 pt-5">
          <span className="label">Then monthly</span>
          <span className="text-[34px] leading-none font-bold tracking-[-.04em]">{money(chosen.price, chosen.currency)}</span>
        </div>
        <div className="p-6">
          <Button variant="primary" className="w-full" disabled={busy} onClick={submit}>
            {busy ? "Starting" : `Start ${options.trialDays}-day free trial`} {!busy && <ArrowRight strokeWidth={1.6} />}
          </Button>
          {error && <p className="mt-3 text-sm text-bad">{error}</p>}
          <p className="mt-3 text-xs text-dim">
            Cancel before the trial ends and you pay nothing. Billed monthly after that; cancel any time before renewal.
          </p>
        </div>
      </Reveal>
    </div>
  );
}

function Section({ n, title, note, children }: { n: number; title: string; note?: string; children: React.ReactNode }) {
  return (
    <Reveal index={n} y={12} className="mt-10">
      <div className="mb-4 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <span className="font-mono text-sm text-highlight">0{n}</span>
        <h2 className="text-[19px]">{title}</h2>
        {note && <span className="text-sm text-dim">{note}</span>}
      </div>
      {children}
    </Reveal>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line py-3 text-sm">
      <dt className="shrink-0 text-dim">{k}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

function OrderSkeleton({ back }: { back: React.ReactNode }) {
  return (
    <>
      {back}
      <div className="grid grid-cols-[minmax(0,1fr)_360px] gap-8 max-[1180px]:grid-cols-1" aria-label="Loading">
        <div className="grid content-start gap-4">
          <div className="flex items-center gap-5">
            <Skeleton className="size-14" />
            <Skeleton className="h-9 w-72" />
          </div>
          <Skeleton className="mt-8 h-36 w-full" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-12 w-[min(560px,100%)]" />
        </div>
        <Skeleton className="h-[420px] w-full" />
      </div>
    </>
  );
}
