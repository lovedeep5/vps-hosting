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
import { longDate, money, SIZE, SIZE_ORDER, TIER } from "@/lib/format";
import { cn } from "@/lib/utils";
import { errText, toast, useApps, useCredit, useInstances, useOrderOptions, useQuote } from "@/stores";
import { useNow } from "@/lib/use-now";
import { PERIODS } from "@vps/types/pricing";
import type { CatalogApp, Months, OrderOptions, SizeId, TierId } from "@vps/types";
import { BASE } from "./nav";

const TIERS: Record<TierId, { for: string; backupDays: number; support: string; stock: string }> = {
  standard: { for: "Testing and side projects", backupDays: 7, support: "Reply within 2 business days", stock: "Can sell out" },
  premium: { for: "Business use", backupDays: 30, support: "Reply the same business day", stock: "Normally in stock" },
};
const PERIOD: Record<Months, string> = { 1: "Monthly", 3: "3 months", 6: "6 months", 12: "Yearly" };
const NAME_RE = /^[a-z][a-z0-9-]{1,30}[a-z0-9]$/;

function nameProblem(name: string, taken: string[]): string | null {
  if (!name) return "Pick a name.";
  if (name.length < 3) return "At least 3 characters.";
  if (!NAME_RE.test(name)) return "Lowercase letters, numbers and dashes. Start with a letter.";
  if (taken.includes(name)) return "You already have an instance with this name.";
  return null;
}

/** New instance: tier, plan, location, billing period, name. States: loading, error, nothing on sale, sold out, unknown app, app not installable. */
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

  if (!options.plans.length)
    return (
      <>
        {back}
        <div className="border border-line p-10">
          <h1 className="text-[28px] tracking-[-.03em]">Nothing is on sale right now.</h1>
          <p className="mt-2 max-w-[520px] text-dim">Please check back shortly.</p>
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
  const credit = useCredit((s) => s.data);
  const loadCredit = useCredit((s) => s.load);
  const quote = useQuote((s) => s.quote);
  const quoteStatus = useQuote((s) => s.status);
  const ask = useQuote((s) => s.ask);
  const now = useNow();
  const [typed, setTyped] = useState("");
  const [applied, setApplied] = useState("");
  const [wantTier, setTier] = useState<TierId>("standard");
  const [wantSize, setSize] = useState<SizeId>("4gb");
  const [wantRegion, setRegion] = useState("");
  const [months, setMonths] = useState<Months>(1);
  const firstFree = [app.id, ...[2, 3, 4, 5].map((n) => `${app.id}-${n}`)].find((n) => !taken.includes(n)) ?? "";
  const [name, setName] = useState(firstFree);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // What is picked may stop being possible (other tier, sold out): fall back to the nearest thing that is.
  const tiers = (Object.keys(TIERS) as TierId[]).filter((t) => options.plans.some((p) => p.tier === t));
  const tier = tiers.includes(wantTier) ? wantTier : tiers[0];
  const inTier = options.plans.filter((p) => p.tier === tier);
  const bigEnough = (s: SizeId) => SIZE_ORDER.indexOf(s) >= SIZE_ORDER.indexOf(app.minSize);
  const buyable = inTier.filter((p) => bigEnough(p.size) && p.available[months].length > 0);
  const plan = buyable.find((p) => p.size === wantSize) ?? buyable[0];
  const region = plan && (plan.available[months].includes(wantRegion) ? wantRegion : plan.available[months][0]);
  const size = options.sizes.find((s) => s.id === plan?.size);
  const where = options.regions.find((r) => r.code === region);
  // only where the chosen plan can be bought; the rest are not shown
  const offered = options.regions.filter((r) => plan?.available[months].includes(r.code));
  const fewer = offered.length < options.regions.filter((r) => inTier.some((p) => p.locations.includes(r.code))).length;
  const info = TIERS[tier];
  const problem = nameProblem(name, taken);
  const price = (v: number) => money(Math.round(v), options.currency);

  useEffect(() => void loadCredit(), [loadCredit]);
  // the total follows the choice and the code that was applied
  const planSize = plan?.size;
  useEffect(() => {
    if (planSize) void ask({ appId: app.id, size: planSize, tier, months, coupon: applied || undefined });
  }, [ask, app.id, planSize, tier, months, applied]);
  const q = quote && quoteStatus !== "error" ? quote : null;
  const due = q ? q.total : plan?.prices[months];

  const submit = async () => {
    setTouched(true);
    if (problem || !plan || !region) return;
    setBusy(true);
    setError(null);
    try {
      const r = await create({ appId: app.id, name, size: plan.size, region, tier, months, coupon: applied || undefined });
      if (r.next === "checkout") return void router.push(r.url);
      toast(`${r.instance.name} is ordered.`);
      router.push(`${BASE}/instances/${r.instance.id}`);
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

        <Section n={1} title="Tier" note="Every instance gets its own server in both.">
          <div role="radiogroup" aria-label="Tier" className="grid grid-cols-2 border-t border-l border-line max-[700px]:grid-cols-1">
            {tiers.map((t) => (
              <Choice key={t} on={t === tier} onClick={() => setTier(t)}>
                <span className="block text-[19px] font-bold">{TIER[t]}</span>
                <span className="mt-1 block text-sm opacity-70">{TIERS[t].for}</span>
                <span className="mt-3 block text-sm">
                  {options.regions.filter((r) => options.plans.some((p) => p.tier === t && p.locations.includes(r.code))).map((r) => r.name).join(", ")}
                </span>
                <span className="mt-1 block text-sm">
                  Backups kept {TIERS[t].backupDays} days. {TIERS[t].support}. {TIERS[t].stock}.
                </span>
              </Choice>
            ))}
          </div>
        </Section>

        <Section n={2} title="Plan" note={app.minSize !== "1gb" ? `${app.name} needs ${SIZE[app.minSize]} or more.` : "You can resize later."}>
          <div role="radiogroup" aria-label="Plan" className="grid grid-cols-5 border-t border-l border-line max-[1400px]:grid-cols-3 max-[700px]:grid-cols-2">
            {inTier.map((p, n) => {
              const s = options.sizes.find((x) => x.id === p.size)!;
              const soldOut = p.available[months].length === 0;
              return (
                <CellReveal key={p.size} index={n} className="border-r border-b border-line">
                  <Choice bare on={p.size === plan?.size} disabled={!bigEnough(p.size) || soldOut} onClick={() => setSize(p.size)}>
                    <span className="caps block opacity-70">{s.name}</span>
                    <span className="mt-3 block text-[28px] leading-none font-bold tracking-[-.04em]">
                      {price(p.prices[months] / months)}
                      <small className="ml-1 text-[.45em] font-normal tracking-normal opacity-60">/mo</small>
                    </span>
                    <span className="mt-3 block text-sm opacity-70">
                      {s.cpu} CPU, {s.diskGb} GB disk
                    </span>
                    {soldOut && <span className="caps mt-2 block text-warn">Sold out</span>}
                  </Choice>
                </CellReveal>
              );
            })}
          </div>
          {!plan && <p className="mt-3 text-sm text-warn">Every {TIER[tier]} plan that fits {app.name} is sold out. Try the other tier or come back later.</p>}
        </Section>

        <Section n={3} title="Location" note={fewer && plan ? "Other plans are available in more locations." : "Pick the one closest to your visitors."}>
          <div role="radiogroup" aria-label="Location" className="grid grid-cols-5 border-t border-l border-line max-[1400px]:grid-cols-3 max-[700px]:grid-cols-2">
            {offered.map((r) => (
              <div key={r.code} className="border-r border-b border-line">
                <Choice on={r.code === region} onClick={() => setRegion(r.code)} bare>
                  <span className="block font-semibold">{r.name}</span>
                  <span className="block min-h-5 text-sm opacity-70">{r.city}</span>
                </Choice>
              </div>
            ))}
          </div>
        </Section>

        <Section n={4} title="Billing" note="Paid up front. Longer periods cost less per month.">
          <div role="radiogroup" aria-label="Billing period" className="grid grid-cols-4 border-t border-l border-line max-[700px]:grid-cols-2">
            {PERIODS.map((m) => {
              const p = plan ?? inTier[0];
              const saving = Math.round((1 - p.prices[m] / (p.prices[1] * m)) * 100);
              return (
                <div key={m} className="border-r border-b border-line">
                  <Choice on={m === months} onClick={() => setMonths(m)} bare>
                    <span className="block font-semibold">{PERIOD[m]}</span>
                    <span className="mt-1 block text-sm opacity-70">{price(p.prices[m])}</span>
                    <span className="block min-h-5 text-sm opacity-70">{saving > 0 ? `Save ${saving}%` : ""}</span>
                  </Choice>
                </div>
              );
            })}
          </div>
        </Section>

        <Section n={5} title="Name" note="Used in the address. You can connect your own domain after setup.">
          <label className="flex h-12 max-w-[560px] items-center border border-line focus-within:border-paper">
            <input
              value={name}
              onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
              onBlur={() => setTouched(true)}
              maxLength={32}
              spellCheck={false}
              aria-label="Instance name"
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

        <Section n={6} title={`What you get with ${app.name}`}>
          <ul className="grid grid-cols-2 gap-x-8 gap-y-2.5 max-[700px]:grid-cols-1">
            {[...app.features, "Its own server, not shared", `Daily backups, kept ${info.backupDays} days`, "Updates with automatic rollback", "SSL on every address"].map((f) => (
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
          <Row k="Plan">{size ? `${TIER[tier]}, ${size.name}` : "Sold out"}</Row>
          <Row k="Location">{where?.name ?? "None available"}</Row>
          <Row k="Billing">{PERIOD[months]}</Row>
          <Row k="Address">
            <span className="font-mono text-sm break-all">
              {name || "…"}.{options.baseDomain}
            </span>
          </Row>
          <Row k="Backups">
            <span className="text-ok">Kept {info.backupDays} days</span>
          </Row>
        </dl>
        <div className="px-6 pt-4">
          <form
            className="flex h-11 items-stretch border border-line focus-within:border-paper"
            onSubmit={(e) => {
              e.preventDefault();
              setApplied(typed.trim());
            }}
          >
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""))}
              placeholder="Promo code"
              aria-label="Promo code"
              maxLength={32}
              spellCheck={false}
              className="min-w-0 flex-1 bg-transparent px-3 font-mono text-sm outline-none placeholder:text-dim"
            />
            <button type="submit" className="caps border-l border-line px-4 text-dim transition-colors hover:text-paper">
              {applied && applied === typed.trim() ? "Applied" : "Apply"}
            </button>
          </form>
          {q?.couponError && applied && <p className="mt-2 text-sm text-warn">{q.couponError}</p>}
        </div>
        {plan && (
          <dl className="px-6 pt-3">
            <Row k="Price">{price(plan.prices[months])}</Row>
            {q && q.couponDiscount > 0 && (
              <Row k={`Code ${q.coupon?.code ?? ""}`}>
                <span className="text-ok">-{price(q.couponDiscount)}</span>
              </Row>
            )}
            {q && q.creditUsed > 0 && (
              <Row k="Welcome credit">
                <span className="text-ok">-{price(q.creditUsed)}</span>
              </Row>
            )}
          </dl>
        )}
        {credit && q && q.creditUsed > 0 && (
          <p className="px-6 pt-3 text-xs text-dim">
            {credit.kind === "welcome" ? "Welcome credit" : "Credit"} runs out {now ? timeLeft(credit.expiresAt, now) : ""}, on {longDate(credit.expiresAt)}.
          </p>
        )}
        {q?.creditNote && <p className="px-6 pt-3 text-xs text-dim">{q.creditNote}</p>}
        <div className="flex items-end justify-between px-6 pt-5">
          <span className="label">Due today</span>
          <span className={cn("text-[34px] leading-none font-bold tracking-[-.04em] transition-opacity duration-300", quoteStatus === "loading" && "opacity-40")}>{due != null ? price(due) : "n/a"}</span>
        </div>
        <div className="p-6">
          <Button variant="primary" className="w-full" disabled={busy || !plan} onClick={submit}>
            {busy ? "Starting" : "Place order"} {!busy && <ArrowRight strokeWidth={1.6} />}
          </Button>
          {error && <p className="mt-3 text-sm text-bad">{error}</p>}
          <p className="mt-3 text-xs text-dim">
            {months === 1 ? "Renews monthly" : `Renews every ${months} months`} at the same price. Cancel any time before renewal. No refunds.
          </p>
          {options.testPayments && <p className="mt-2 text-xs text-warn">Test payments: no money is taken.</p>}
        </div>
      </Reveal>
    </div>
  );
}

/** A selectable cell. `bare` leaves the borders to the wrapper (for cells that animate in on their own). */
function Choice({ on, disabled, onClick, bare, children }: { on: boolean; disabled?: boolean; onClick: () => void; bare?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "block h-full w-full p-4 text-left transition-colors duration-300",
        !bare && "border-r border-b border-line",
        on ? "bg-paper text-ink" : disabled ? "cursor-not-allowed text-dim" : "hover:bg-raised",
      )}
    >
      {children}
    </button>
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

/** "in 2 days" / "in 5 hours" / "in 12 minutes". */
function timeLeft(iso: string, now: number) {
  const ms = Date.parse(iso) - now;
  if (ms <= 0) return "now";
  const h = ms / 3_600_000;
  if (h >= 36) return `in ${Math.round(h / 24)} days`;
  if (h >= 1) return `in ${Math.round(h)} ${Math.round(h) === 1 ? "hour" : "hours"}`;
  return `in ${Math.max(1, Math.round(ms / 60_000))} minutes`;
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
