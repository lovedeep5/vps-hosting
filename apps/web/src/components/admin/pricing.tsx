"use client";

import { useEffect, useState } from "react";
import { PageTitle, PanelHead } from "@/components/console/parts";
import { LoadError } from "@/components/shell/load-error";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { inputClass, Switch } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { longDate, money, SIZE, TIER } from "@/lib/format";
import { cn } from "@/lib/utils";
import { errText, toast, usePricing } from "@/stores";
import { PERIODS, pickOffer, profitPerMonth, suggestPrice } from "@vps/types/pricing";
import type { Months, Offer, PlanPricing, PricingConfig, TierId } from "@vps/types";
import { FilterTabs, td, th } from "./ui";

const PERIOD: Record<Months, string> = { 1: "Monthly", 3: "3 months", 6: "6 months", 12: "Yearly" };
const PROVIDER: Record<Offer["provider"], string> = { digitalocean: "DigitalOcean", hetzner: "Hetzner", interserver: "InterServer", lightsail: "Lightsail" };

/** The server we would buy, ignoring the minimum profit: what profit is worked out from. */
const cheapest = (d: PricingConfig, p: PlanPricing, region: string, months: Months) => pickOffer(d, { ...p, minProfit: -Infinity }, region, months);

const invalid = (d: PricingConfig) =>
  d.plans.some((p) => !Number.isInteger(p.minProfit) || p.minProfit < 0 || PERIODS.some((m) => !(p.prices[m] >= 100))) ||
  d.offers.some((o) => !(o.cost >= 0)) ||
  !(d.fees.percent >= 0 && d.fees.percent <= 20) ||
  !(d.fees.fixed >= 0) ||
  !(d.fees.storage >= 0);

/** Plans and their prices, the servers behind them with cost and stock, and the assumed fees. */
export function AdminPricing() {
  const data = usePricing((s) => s.data);
  const status = usePricing((s) => s.status);
  const error = usePricing((s) => s.error);
  const load = usePricing((s) => s.load);
  const save = usePricing((s) => s.save);
  const [draft, setDraft] = useState<PricingConfig | null>(null);
  const [tier, setTier] = useState<TierId>("standard");
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    load();
  }, [load]);

  const title = (
    <PageTitle
      title="Plans and pricing"
      sub="You set the price for each plan and period. We buy the cheapest server in stock that leaves the minimum profit; with none, customers see “Sold out”. New orders only."
    />
  );
  if (status === "error" && !data)
    return (
      <>
        {title}
        <LoadError what="pricing" message={error} retry={load} />
      </>
    );
  if (!data)
    return (
      <>
        {title}
        <Skeleton className="h-80 w-full" />
      </>
    );
  if (!data.plans.length)
    return (
      <>
        {title}
        <p className="border border-line p-10 text-center text-dim">No plans yet.</p>
      </>
    );

  const d = draft ?? data;
  const edit = (fn: (x: PricingConfig) => void) => {
    const next = structuredClone(d);
    fn(next);
    setDraft(next);
  };
  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(data);
  const bad = invalid(d);
  const priceChanges = d.plans.flatMap((p) => {
    const was = data.plans.find((x) => x.tier === p.tier && x.size === p.size)!;
    return PERIODS.filter((m) => p.prices[m] !== was.prices[m]).map(
      (m) => `${TIER[p.tier]} ${SIZE[p.size]}, ${PERIOD[m].toLowerCase()}: ${money(was.prices[m])} to ${money(p.prices[m])}`,
    );
  });
  const offerChanges = d.offers.filter((o) => JSON.stringify(o) !== JSON.stringify(data.offers.find((x) => x.id === o.id))).length;

  return (
    <>
      {title}

      <div className="mb-5 border-b border-line">
        <FilterTabs id="pricing-tier" tabs={(["standard", "premium"] as TierId[]).map((t) => ({ id: t, label: TIER[t] }))} value={tier} onChange={setTier} />
      </div>

      <Prices d={d} tier={tier} edit={edit} />
      <Servers d={d} tier={tier} edit={edit} />

      <section className="mt-6 border border-line p-5">
        <PanelHead title="Costs on every order" extra={<span className="label">Used to work out profit</span>} />
        <div className="flex flex-wrap gap-6 text-sm">
          <Labelled label="Payment fee, %">
            <NumberInput label="Payment fee percent" value={d.fees.percent} scale={1} onChange={(v) => edit((x) => void (x.fees.percent = v))} />
          </Labelled>
          <Labelled label="Payment fee per charge, $">
            <NumberInput label="Payment fee per charge" value={d.fees.fixed} onChange={(v) => edit((x) => void (x.fees.fixed = v))} />
          </Labelled>
          <Labelled label="Backup storage a month, $">
            <NumberInput label="Backup storage a month" value={d.fees.storage} onChange={(v) => edit((x) => void (x.fees.storage = v))} />
          </Labelled>
        </div>
      </section>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button variant="primary" disabled={!dirty || bad} onClick={() => setConfirm(true)}>
          Save changes
        </Button>
        <Button variant="ghost" disabled={!draft} onClick={() => setDraft(null)}>
          Discard
        </Button>
        {bad && <span className="text-sm text-bad">Prices must be at least $1, and nothing can be empty or negative.</span>}
        {dirty && !bad && <span className="text-sm text-dim">Unsaved changes</span>}
      </div>

      <History data={data} />

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Save pricing?"
        confirmText="Save"
        onConfirm={async () => {
          try {
            await save(d);
          } catch (e) {
            throw new Error(errText(e));
          }
          setDraft(null);
          toast("Pricing saved. New orders use it from now.");
        }}
      >
        {priceChanges.length > 0 ? (
          <ul className="max-h-48 list-inside list-disc space-y-1 overflow-y-auto">
            {priceChanges.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        ) : (
          <p>No customer price changes.</p>
        )}
        {offerChanges > 0 && <p>{offerChanges === 1 ? "1 server option changes." : `${offerChanges} server options change.`}</p>}
        <p className="mt-1">Existing instances keep their price.</p>
      </ConfirmDialog>
    </>
  );
}

type Edit = (fn: (x: PricingConfig) => void) => void;

function Prices({ d, tier, edit }: { d: PricingConfig; tier: TierId; edit: Edit }) {
  return (
    <section className="border border-line p-5">
      <PanelHead title="Prices" extra={<span className="label">US dollars, total per period</span>} />
      <div className="overflow-x-auto" role="region" aria-label="Prices" tabIndex={0}>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th className={th}>Plan</th>
              {PERIODS.map((m) => (
                <th key={m} className={th}>
                  {PERIOD[m]}
                </th>
              ))}
              <th className={th}>Min profit / mo</th>
              <th className={th}>Profit / mo (monthly, yearly)</th>
              <th className={`${th} text-right`}>On sale</th>
            </tr>
          </thead>
          <tbody>
            {d.plans.map((p, n) => {
              if (p.tier !== tier) return null;
              const size = d.sizes.find((s) => s.id === p.size)!;
              const name = `${TIER[p.tier]} ${size.name}`;
              const regions = d.regions.filter((r) => d.offers.some((o) => o.tier === p.tier && o.size === p.size && o.region === r.code));
              return (
                <tr key={p.size}>
                  <td className={td}>
                    <span className="block font-semibold">{size.name}</span>
                    <span className="block text-xs text-dim">
                      {size.cpu} CPU, {size.diskGb} GB disk
                    </span>
                    <button
                      type="button"
                      className="mt-1 text-xs text-dim underline hover:text-paper"
                      onClick={() => edit((x) => PERIODS.forEach((m) => (x.plans[n].prices[m] = suggestPrice(p.prices[1], m))))}
                    >
                      Suggest from monthly
                    </button>
                  </td>
                  {PERIODS.map((m) => (
                    <td key={m} className={td}>
                      <NumberInput label={`${name} price, ${PERIOD[m]}`} value={p.prices[m]} onChange={(v) => edit((x) => void (x.plans[n].prices[m] = v))} />
                    </td>
                  ))}
                  <td className={td}>
                    <NumberInput label={`${name} minimum profit`} value={p.minProfit} onChange={(v) => edit((x) => void (x.plans[n].minProfit = v))} />
                  </td>
                  <td className={`${td} font-mono text-xs`}>
                    {regions.map((r) => (
                      <span key={r.code} className="flex justify-between gap-3">
                        <span className="text-dim">{r.name}</span>
                        <span>
                          {([1, 12] as Months[]).map((m, k) => {
                            const o = cheapest(d, p, r.code, m);
                            const v = o ? profitPerMonth(p.prices[m], m, o.cost, d.fees) : null;
                            return (
                              <span key={m} className={cn(v === null ? "text-warn" : v < p.minProfit && "text-bad")}>
                                {k > 0 && <span className="text-dim">, </span>}
                                {v === null ? "no stock" : money(v)}
                              </span>
                            );
                          })}
                        </span>
                      </span>
                    ))}
                  </td>
                  <td className={`${td} text-right`}>
                    <Switch label={`${name} on sale`} checked={p.onSale} onChange={(on) => edit((x) => void (x.plans[n].onSale = on))} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-dim">
        Profit is price less server, payment fee and backup storage. Red is below the minimum: that location shows “Sold out” for that period.
      </p>
    </section>
  );
}

function Servers({ d, tier, edit }: { d: PricingConfig; tier: TierId; edit: Edit }) {
  const sizeAt = (o: Offer) => d.sizes.findIndex((s) => s.id === o.size);
  const regionAt = (o: Offer) => d.regions.findIndex((r) => r.code === o.region);
  const rows = d.offers
    .map((o, n) => ({ o, n }))
    .filter(({ o }) => o.tier === tier)
    .sort((a, b) => sizeAt(a.o) - sizeAt(b.o) || regionAt(a.o) - regionAt(b.o) || a.o.cost - b.o.cost);
  return (
    <section className="mt-6 border border-line p-5">
      <PanelHead title="Servers we buy" extra={<span className="label">Customers never see these</span>} />
      <div className="max-h-[520px] overflow-auto" role="region" aria-label="Servers we buy" tabIndex={0}>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th className={th}>Plan</th>
              <th className={th}>Location</th>
              <th className={th}>Server</th>
              <th className={th}>Cost / mo, $</th>
              <th className={th}>Profit / mo</th>
              <th className={th}>In stock</th>
              <th className={`${th} text-right`}>Use it</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ o, n }) => {
              const plan = d.plans.find((p) => p.tier === o.tier && p.size === o.size)!;
              const where = d.regions.find((r) => r.code === o.region)!;
              const profit = profitPerMonth(plan.prices[1], 1, o.cost, d.fees);
              const buying = pickOffer(d, plan, o.region, 1)?.id === o.id;
              const label = `${SIZE[o.size]} ${where.name} ${PROVIDER[o.provider]}`;
              return (
                <tr key={o.id} className={cn(!o.enabled && "text-dim")}>
                  <td className={td}>{SIZE[o.size]}</td>
                  <td className={td}>{where.name}</td>
                  <td className={td}>
                    <span className="block">
                      {PROVIDER[o.provider]} <span className="font-mono text-xs">{o.sku}</span>
                      {buying && <span className="caps ml-2 text-ok">Buying</span>}
                    </span>
                    <span className="block text-xs text-dim">
                      {o.cpu} CPU, {o.memoryGb} GB, {o.diskGb} GB disk
                    </span>
                  </td>
                  <td className={td}>
                    <NumberInput label={`${label} cost`} value={o.cost} onChange={(v) => edit((x) => void (x.offers[n].cost = v))} />
                  </td>
                  <td className={cn(td, "font-mono text-xs", profit < plan.minProfit && "text-bad")}>{money(profit)}</td>
                  <td className={td}>
                    <Switch label={`${label} in stock`} checked={o.inStock} onChange={(on) => edit((x) => void (x.offers[n].inStock = on))} />
                  </td>
                  <td className={`${td} text-right`}>
                    <Switch label={`Use ${label}`} checked={o.enabled} onChange={(on) => edit((x) => void (x.offers[n].enabled = on))} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-dim">Stock is set by hand until the providers are connected. Profit here is on the monthly price.</p>
    </section>
  );
}

function History({ data }: { data: PricingConfig }) {
  return (
    <section className="mt-8 border border-line p-5">
      <PanelHead title="Price history" />
      {data.history.length === 0 ? (
        <p className="text-sm text-dim">No price changes yet.</p>
      ) : (
        <div className="overflow-x-auto" role="region" aria-label="Price history" tabIndex={0}>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className={th}>Date</th>
                <th className={th}>Plan</th>
                <th className={th}>Period</th>
                <th className={th}>Change</th>
                <th className={th}>By</th>
              </tr>
            </thead>
            <tbody>
              {data.history.map((h) => (
                <tr key={h.id}>
                  <td className={`${td} text-dim`}>{longDate(h.at)}</td>
                  <td className={td}>
                    {TIER[h.tier]} {SIZE[h.size]}
                  </td>
                  <td className={td}>{PERIOD[h.months]}</td>
                  <td className={`${td} font-mono text-xs`}>
                    {money(h.from)} to {money(h.to)}
                  </td>
                  <td className={td}>{h.by}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Labelled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="text-dim">{label}</span>
      {children}
    </div>
  );
}

/** Number box that keeps what is being typed ("9." or empty) while storing minor units (scale 100). */
function NumberInput({ label, value, scale = 100, onChange }: { label: string; value: number; scale?: number; onChange: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      aria-label={label}
      aria-invalid={!(value >= 0) || undefined}
      inputMode="decimal"
      value={text ?? (Number.isFinite(value) ? String(value / scale) : "")}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value);
        onChange(e.target.value.trim() === "" || !Number.isFinite(n) ? NaN : scale === 1 ? n : Math.round(n * scale));
      }}
      onBlur={() => setText(null)}
      className={cn(inputClass, "h-9 w-20 px-2 font-mono text-sm")}
    />
  );
}
