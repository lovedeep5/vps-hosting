"use client";

import { useEffect, useState } from "react";
import { PageTitle, PanelHead } from "@/components/console/parts";
import { LoadError } from "@/components/shell/load-error";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { inputClass, Switch } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { errText, toast, usePricing } from "@/stores";
import type { PricingConfig } from "@/types";
import { td, th } from "./ui";

/** Draft prices are edited as dollar strings so typing "7." doesn't fight the input. */
type Draft = Omit<PricingConfig, "sizes"> & {
  sizes: (PricingConfig["sizes"][number] & { text: string })[];
};
const toDraft = (p: PricingConfig): Draft => ({
  ...structuredClone(p),
  sizes: p.sizes.map((s) => ({ ...s, text: (s.price / 100).toFixed(2) })),
});
const fromDraft = (d: Draft): PricingConfig => ({
  ...d,
  sizes: d.sizes.map(({ text, ...s }) => ({
    ...s,
    price: Math.round(parseFloat(text) * 100),
  })),
});

export function AdminPricing() {
  const data = usePricing((s) => s.data);
  const status = usePricing((s) => s.status);
  const error = usePricing((s) => s.error);
  const load = usePricing((s) => s.load);
  const save = usePricing((s) => s.save);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => void load(), [load]);

  const title = (
    <PageTitle title="Pricing" sub="Server sizes, regions and the free trial. Changes apply to new orders only; existing instances keep their price." />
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

  const d = draft ?? toDraft(data);
  const edit = (fn: (d: Draft) => void) => {
    const next = structuredClone(d);
    fn(next);
    setDraft(next);
  };
  const dirty = !!draft && JSON.stringify(fromDraft(draft)) !== JSON.stringify(data);
  const changes = draft
    ? [
        ...draft.sizes.flatMap((s, i) => {
          const was = data.sizes[i];
          const out: string[] = [];
          const price = Math.round(parseFloat(s.text) * 100);
          if (price !== was.price) out.push(`${s.name}: $${(was.price / 100).toFixed(2)} to $${s.text}`);
          if (s.enabled !== was.enabled) out.push(`${s.name}: ${s.enabled ? "back on sale" : "off sale"}`);
          return out;
        }),
        ...draft.regions.filter((r, i) => r.enabled !== data.regions[i].enabled).map((r) => `${r.name}: ${r.enabled ? "open" : "closed"}`),
        ...(draft.trialDays !== data.trialDays ? [`Trial: ${data.trialDays} to ${draft.trialDays} days`] : []),
      ]
    : [];

  return (
    <>
      {title}
      <div className="grid gap-px border border-line bg-line lg:grid-cols-[3fr_2fr]">
        <section className="min-w-0 bg-ink p-5">
          <PanelHead title="Server sizes" />
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>
                  <th className={th}>Size</th>
                  <th className={th}>Resources</th>
                  <th className={th}>Price / month</th>
                  <th className={`${th} text-right`}>On sale</th>
                </tr>
              </thead>
              <tbody>
                {d.sizes.map((s, i) => {
                  const bad = !(parseFloat(s.text) >= 1);
                  return (
                    <tr key={s.id}>
                      <td className={`${td} font-semibold`}>{s.name}</td>
                      <td className={`${td} text-dim`}>
                        {s.cpu} CPU, {s.memoryGb} GB, {s.diskGb} GB disk
                      </td>
                      <td className={td}>
                        <label className={cn(inputClass, "flex h-9 w-28 items-center gap-1 px-2", bad && "border-bad")}>
                          <span className="text-dim">$</span>
                          <input
                            aria-label={`${s.name} price`}
                            inputMode="decimal"
                            value={s.text}
                            onChange={(e) => edit((x) => void (x.sizes[i].text = e.target.value.replace(/[^\d.]/g, "")))}
                            className="w-full bg-transparent font-mono outline-none"
                          />
                        </label>
                      </td>
                      <td className={`${td} text-right`}>
                        <Switch label={`${s.name} on sale`} checked={s.enabled} onChange={(on) => edit((x) => void (x.sizes[i].enabled = on))} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-4 border-t border-line pt-5">
            <label htmlFor="trial" className="text-sm">
              Free trial
            </label>
            <input
              id="trial"
              type="number"
              min={0}
              max={30}
              value={d.trialDays}
              onChange={(e) => edit((x) => void (x.trialDays = Math.max(0, Math.min(30, Number(e.target.value) || 0))))}
              className={cn(inputClass, "h-9 w-20 px-2 font-mono")}
            />
            <span className="text-sm text-dim">days, card required. 0 turns the trial off.</span>
          </div>
        </section>

        <section className="min-w-0 bg-ink p-5">
          <PanelHead title="Regions" />
          <ul>
            {d.regions.map((r, i) => (
              <li key={r.code} className="flex items-center justify-between gap-4 border-t border-line py-3 first:border-t-0">
                <span>
                  <span className="block">{r.name}</span>
                  <span className="block font-mono text-xs text-dim">
                    {r.code}
                    {r.city ? `, ${r.city}` : ""}
                  </span>
                </span>
                <Switch label={`${r.name} open`} checked={r.enabled} onChange={(on) => edit((x) => void (x.regions[i].enabled = on))} />
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button variant="primary" disabled={!dirty} onClick={() => setConfirm(true)}>
          Save changes
        </Button>
        <Button variant="ghost" disabled={!draft} onClick={() => setDraft(null)}>
          Discard
        </Button>
        {dirty && (
          <span className="text-sm text-dim">
            {changes.length} unsaved {changes.length === 1 ? "change" : "changes"}
          </span>
        )}
      </div>

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Save pricing?"
        confirmText="Save"
        onConfirm={async () => {
          try {
            await save(fromDraft(d));
          } catch (e) {
            throw new Error(errText(e));
          }
          setDraft(null);
          toast("Pricing saved. New orders use it from now.");
        }}
      >
        <ul className="list-inside list-disc space-y-1">
          {changes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <p className="mt-3">Existing instances keep their price.</p>
      </ConfirmDialog>
    </>
  );
}
