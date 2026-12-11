"use client";

import { useEffect, useState } from "react";
import { PageTitle, PanelHead } from "@/components/console/parts";
import { LoadError } from "@/components/shell/load-error";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { inputClass, Switch } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { longDate, money } from "@/lib/format";
import { mappingOpen, tierMargin, tierPrice } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import { errText, toast, usePricing, useProviders } from "@/stores";
import type { PricingConfig, Provider } from "@vps/types";
import { td, th } from "./ui";

/**
 * Tiers, markup per provider, the server type behind each tier in each region, trial length and price history.
 * The customer price is computed (lib/pricing.ts), never typed in.
 */
export function AdminPricing() {
  const data = usePricing((s) => s.data);
  const status = usePricing((s) => s.status);
  const error = usePricing((s) => s.error);
  const load = usePricing((s) => s.load);
  const save = usePricing((s) => s.save);
  const providers = useProviders((s) => s.data);
  const loadProviders = useProviders((s) => s.load);
  const [draft, setDraft] = useState<PricingConfig | null>(null);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    load();
    loadProviders();
  }, [load, loadProviders]);

  const title = (
    <PageTitle
      title="Pricing"
      sub="Customer price = provider cost x (1 + markup), rounded up to a whole dollar. It uses the most expensive open region, so every region keeps at least the markup. New orders only; existing instances keep their price."
    />
  );
  if (status === "error" && !data)
    return (
      <>
        {title}
        <LoadError what="pricing" message={error} retry={load} />
      </>
    );
  if (!data || !providers)
    return (
      <>
        {title}
        <Skeleton className="h-80 w-full" />
      </>
    );

  const d = draft ?? data;
  const edit = (fn: (x: PricingConfig) => void) => {
    const next = structuredClone(d);
    fn(next);
    setDraft(next);
  };
  const billable = providers.filter((p) => p.status !== "planned");
  const priceChanges = d.tiers
    .map((t, n) => ({ name: t.name, from: tierPrice(data.tiers[n], providers), to: tierPrice(t, providers) }))
    .filter((c) => c.from !== c.to);
  const other = [
    ...d.tiers.filter((t, n) => t.enabled !== data.tiers[n].enabled).map((t) => `${t.name}: ${t.enabled ? "back on sale" : "off sale"}`),
    ...(d.trialDays !== data.trialDays ? [`Trial: ${data.trialDays} to ${d.trialDays} days`] : []),
  ];
  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(data);
  const badMarkup = d.tiers.some((t) => Object.values(t.markup).some((v) => !Number.isFinite(v) || v < 0 || v > 300));

  return (
    <>
      {title}

      <section className="border border-line p-5">
        <PanelHead title="Tiers" extra={<span className="label">Price is computed</span>} />
        <div className="overflow-x-auto" role="region" aria-label="Tiers" tabIndex={0}>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className={th}>Tier</th>
                <th className={th}>Our cost / month</th>
                {billable.map((p) => (
                  <th key={p.id} className={th}>
                    Markup, {p.name}
                  </th>
                ))}
                <th className={`${th} text-right`}>Customer price</th>
                <th className={`${th} text-right`}>Lowest margin</th>
                <th className={`${th} text-right`}>On sale</th>
              </tr>
            </thead>
            <tbody>
              {d.tiers.map((t, n) => {
                const costs = t.mappings.filter((m) => mappingOpen(m, providers)).map((m) => m.cost);
                const price = tierPrice(t, providers);
                const was = tierPrice(data.tiers[n], providers);
                const margin = tierMargin(t, providers);
                return (
                  <tr key={t.id}>
                    <td className={td}>
                      <span className="block font-semibold">{t.name}</span>
                      <span className="block text-xs text-dim">
                        {t.cpu} CPU, {t.memoryGb} GB, {t.diskGb} GB disk
                      </span>
                    </td>
                    <td className={`${td} font-mono text-xs`}>
                      {costs.length ? `${money(Math.min(...costs))} to ${money(Math.max(...costs))}` : <span className="text-dim">No open region</span>}
                    </td>
                    {billable.map((p) => {
                      const v = t.markup[p.id] ?? 0;
                      const bad = !Number.isFinite(v) || v < 0 || v > 300;
                      return (
                        <td key={p.id} className={td}>
                          <label className={cn(inputClass, "flex h-9 w-24 items-center gap-1 px-2", bad && "border-bad")}>
                            <input
                              aria-label={`${t.name} markup for ${p.name}`}
                              inputMode="decimal"
                              value={Number.isFinite(v) ? v : ""}
                              onChange={(e) => edit((x) => void (x.tiers[n].markup[p.id] = e.target.value === "" ? NaN : Number(e.target.value)))}
                              className="w-full bg-transparent font-mono outline-none"
                            />
                            <span className="text-dim">%</span>
                          </label>
                        </td>
                      );
                    })}
                    <td className={`${td} text-right`}>
                      <span className="font-mono text-[15px] font-semibold">{price ? money(price) : "n/a"}</span>
                      {price !== was && <span className="block font-mono text-xs text-warn">was {money(was)}</span>}
                    </td>
                    <td className={cn(td, "text-right font-mono text-xs", margin !== null && margin < 20 ? "text-bad" : "text-dim")}>
                      {margin === null ? "" : `${margin.toFixed(1)}%`}
                    </td>
                    <td className={`${td} text-right`}>
                      <Switch label={`${t.name} on sale`} checked={t.enabled} onChange={(on) => edit((x) => void (x.tiers[n].enabled = on))} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-dim">
          Margin is before payment fees, backup storage, bandwidth and support. Below 20% shows in red. Planned providers get a markup once they are integrated.
        </p>
      </section>

      <Mapping d={d} providers={providers} edit={edit} />

      <section className="mt-6 flex flex-wrap items-center gap-4 border border-line p-5">
        <label htmlFor="trial" className="text-sm font-semibold">
          Free trial
        </label>
        <input
          id="trial"
          type="number"
          min={0}
          max={30}
          value={d.trialDays}
          onChange={(e) => edit((x) => void (x.trialDays = Math.max(0, Math.min(30, Math.round(Number(e.target.value) || 0)))))}
          className={cn(inputClass, "h-9 w-20 px-2 font-mono")}
        />
        <span className="text-sm text-dim">days on every new instance. Card required at order. 0 turns the trial off.</span>
      </section>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button variant="primary" disabled={!dirty || badMarkup} onClick={() => setConfirm(true)}>
          Save changes
        </Button>
        <Button variant="ghost" disabled={!draft} onClick={() => setDraft(null)}>
          Discard
        </Button>
        {badMarkup && <span className="text-sm text-bad">Markup must be between 0 and 300%.</span>}
        {dirty && !badMarkup && <span className="text-sm text-dim">Unsaved changes</span>}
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
          <ul className="list-inside list-disc space-y-1">
            {priceChanges.map((c) => (
              <li key={c.name}>
                {c.name}: {money(c.from)} to {money(c.to)} a month
              </li>
            ))}
          </ul>
        ) : (
          <p>No customer price changes.</p>
        )}
        {other.length > 0 && (
          <ul className="list-inside list-disc space-y-1">
            {other.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        )}
        <p className="mt-1">Existing instances keep their price. Price changes are logged in the history and the audit log.</p>
      </ConfirmDialog>
    </>
  );
}

/** Region x tier grid: which provider server type backs each tier, and what it costs us. */
function Mapping({ d, providers, edit }: { d: PricingConfig; providers: Provider[]; edit: (fn: (x: PricingConfig) => void) => void }) {
  const regions = providers.flatMap((p) =>
    p.regions.filter((rg) => d.tiers.some((t) => t.mappings.some((m) => m.region === rg.code))).map((rg) => ({ ...rg, provider: p })),
  );
  return (
    <section className="mt-6 border border-line p-5">
      <PanelHead title="Server types" extra={<span className="label">Per region</span>} />
      <div className="overflow-x-auto" role="region" aria-label="Server types" tabIndex={0}>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th className={th}>Region</th>
              {d.tiers.map((t) => (
                <th key={t.id} className={th}>
                  {t.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {regions.map((rg) => (
              <tr key={rg.code} className={cn(!(rg.provider.status === "live" && rg.enabled) && "text-dim")}>
                <td className={td}>
                  <span className="block">
                    {rg.name} <span className="text-dim">{rg.city}</span>
                  </span>
                  <span className="block font-mono text-xs text-dim">
                    {rg.provider.name}, {rg.code}
                    {!rg.enabled && ", closed"}
                  </span>
                </td>
                {d.tiers.map((t, n) => {
                  const k = t.mappings.findIndex((m) => m.region === rg.code);
                  const m = t.mappings[k];
                  if (!m) return <td key={t.id} className={td} />;
                  return (
                    <td key={t.id} className={td}>
                      <select
                        aria-label={`${t.name} server type in ${rg.name}`}
                        value={m.sku}
                        onChange={(e) =>
                          edit((x) => {
                            const st = rg.provider.serverTypes.find((s) => s.sku === e.target.value)!;
                            x.tiers[n].mappings[k] = { ...m, sku: st.sku, cost: st.cost };
                          })
                        }
                        className={cn(inputClass, "h-9 w-auto bg-ink px-2 font-mono text-xs")}
                      >
                        {rg.provider.serverTypes.map((s) => (
                          <option key={s.sku} value={s.sku}>
                            {s.sku} ({s.cpu} CPU, {s.memoryGb} GB)
                          </option>
                        ))}
                      </select>
                      <span className="ml-2 font-mono text-xs text-dim">{money(m.cost)}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-dim">Changing a server type applies to new servers only. Open and close regions on the Providers page.</p>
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
                <th className={th}>Tier</th>
                <th className={th}>Change</th>
                <th className={th}>By</th>
                <th className={th}>Note</th>
              </tr>
            </thead>
            <tbody>
              {data.history.map((h) => (
                <tr key={h.id}>
                  <td className={`${td} text-dim`}>{longDate(h.at)}</td>
                  <td className={`${td} capitalize`}>{h.tier}</td>
                  <td className={`${td} font-mono text-xs`}>
                    {money(h.from)} to {money(h.to)}
                  </td>
                  <td className={td}>{h.by}</td>
                  <td className={`${td} text-dim`}>{h.note ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
