"use client";

import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { PageTitle } from "@/components/console/parts";
import { StatusTag } from "@/components/dashboard/status";
import { LoadError } from "@/components/shell/load-error";
import { Button } from "@/components/ui/button";
import { Field, Switch } from "@/components/ui/field";
import { longDate, money, SIZE, SIZE_ORDER, TIER } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { errText, toast, useCoupons, usePricing } from "@/stores";
import { couponDiscount, couponLabel, PERIODS, profitPerMonth } from "@vps/types/pricing";
import type { Coupon, CouponApplies, CouponInput, CouponKind, Months, PricingConfig, SizeId, TierId } from "@vps/types";
import { EmptyRow, NumberInput, SkeletonRows, TableCard, td, th } from "./ui";

const PERIOD: Record<Months, string> = { 1: "Monthly", 3: "3 months", 6: "6 months", 12: "Yearly" };
const BLANK: CouponInput = { code: "", kind: "percent", value: 20, applies: "first", oncePerCustomer: false, newCustomersOnly: false, allowStacking: false, enabled: true };

const toDate = (iso?: string) => (iso ? iso.slice(0, 10) : "");
const startOf = (d: string) => (d ? `${d}T00:00:00.000Z` : undefined);
const endOf = (d: string) => (d ? `${d}T23:59:59.000Z` : undefined);

/** The plans where this code, as set, would sell below what the cheapest server costs us. */
function belowCost(c: CouponInput, p: PricingConfig): string[] {
  if (!(c.value > 0)) return [];
  const out: string[] = [];
  for (const plan of p.plans) {
    if (c.tiers?.length && !c.tiers.includes(plan.tier)) continue;
    if (c.sizes?.length && !c.sizes.includes(plan.size)) continue;
    const costs = p.offers.filter((o) => o.tier === plan.tier && o.size === plan.size && o.enabled).map((o) => o.cost);
    if (!costs.length) continue;
    const cost = Math.min(...costs);
    for (const m of PERIODS) {
      if (c.periods?.length && !c.periods.includes(m)) continue;
      const off = couponDiscount(c, plan.prices[m]);
      if (profitPerMonth(plan.prices[m] - off, m, cost, p.fees) < 0) {
        out.push(`${TIER[plan.tier]} ${SIZE[plan.size]} ${PERIOD[m].toLowerCase()}`);
        break;
      }
    }
  }
  return out;
}

function toInput(c: Coupon): CouponInput {
  const i: Partial<Coupon> = { ...c };
  delete i.id;
  delete i.uses;
  delete i.discountGiven;
  return i as CouponInput;
}

function limits(c: Coupon): string {
  const parts: string[] = [];
  if (c.tiers?.length) parts.push(c.tiers.map((t) => TIER[t]).join(" and "));
  if (c.sizes?.length) parts.push(c.sizes.map((s) => SIZE[s]).join(", "));
  if (c.periods?.length) parts.push(c.periods.map((m) => PERIOD[m]).join(", "));
  if (c.startsAt) parts.push(`from ${longDate(c.startsAt)}`);
  if (c.endsAt) parts.push(`until ${longDate(c.endsAt)}`);
  if (c.oncePerCustomer) parts.push("once per customer");
  if (c.newCustomersOnly) parts.push("new customers");
  if (c.allowStacking) parts.push("stacks with credit");
  return parts.join(", ") || "No limits";
}

export function AdminCoupons() {
  const coupons = useCoupons((s) => s.data);
  const status = useCoupons((s) => s.status);
  const error = useCoupons((s) => s.error);
  const load = useCoupons((s) => s.load);
  const save = useCoupons((s) => s.save);
  const loadPricing = usePricing((s) => s.load);
  const [editing, setEditing] = useState<{ id: string | null; input: CouponInput } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const now = useNow();
  useEffect(() => {
    void load();
    void loadPricing();
  }, [load, loadPricing]);

  const title = (
    <PageTitle
      title="Coupons"
      sub="Promo codes for advertising. A code is not combined with welcome credit unless you allow it; the customer gets whichever is bigger."
      actions={
        <Button variant="primary" size="sm" onClick={() => setEditing({ id: null, input: BLANK })}>
          <Plus strokeWidth={1.8} /> New coupon
        </Button>
      }
    />
  );
  if (status === "error" && !coupons)
    return (
      <>
        {title}
        <LoadError what="coupons" message={error} retry={load} />
      </>
    );

  const toggle = async (c: Coupon, enabled: boolean) => {
    setBusy(c.id);
    try {
      await save(c.id, { ...toInput(c), enabled });
      toast(enabled ? `${c.code} is on.` : `${c.code} is off. It cannot be used until you switch it on.`);
    } catch (e) {
      toast(errText(e), "bad");
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      {title}
      {editing && (
        <CouponForm
          key={editing.id ?? "new"}
          initial={editing.input}
          id={editing.id}
          onDone={() => setEditing(null)}
        />
      )}
      <TableCard>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th className={th}>Code</th>
              <th className={th}>Gives</th>
              <th className={th}>Limits</th>
              <th className={`${th} text-right`}>Used</th>
              <th className={`${th} text-right`}>Taken off</th>
              <th className={`${th} text-right`}>On</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody>
            {!coupons ? (
              <SkeletonRows cols={7} />
            ) : coupons.length === 0 ? (
              <EmptyRow cols={7}>No coupons yet. Create one for your next advert.</EmptyRow>
            ) : (
              coupons.map((c) => {
                const ended = now != null && c.endsAt && Date.parse(c.endsAt) < now;
                return (
                  <tr key={c.id} className="hover:bg-raised">
                    <td className={`${td} font-mono font-semibold`}>
                      {c.code} {ended && <StatusTag tone="warn" text="Ended" />}
                    </td>
                    <td className={td}>{couponLabel(c)}</td>
                    <td className={cn(td, "max-w-[360px] whitespace-normal text-dim")}>{limits(c)}</td>
                    <td className={`${td} text-right font-mono`}>
                      {c.uses}
                      {c.maxUses != null ? ` / ${c.maxUses}` : ""}
                    </td>
                    <td className={`${td} text-right font-mono`}>{money(c.discountGiven)}</td>
                    <td className={`${td} text-right`}>
                      <Switch label={`${c.code} on`} checked={c.enabled} disabled={busy === c.id} onChange={(on) => toggle(c, on)} />
                    </td>
                    <td className={`${td} text-right`}>
                      <button
                        type="button"
                        className="caps text-dim transition-colors hover:text-paper"
                        onClick={() => {
                          setEditing({ id: c.id, input: toInput(c) });
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }}
                      >
                        Edit
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </TableCard>
    </>
  );
}

function CouponForm({ initial, id, onDone }: { initial: CouponInput; id: string | null; onDone: () => void }) {
  const save = useCoupons((s) => s.save);
  const pricing = usePricing((s) => s.data);
  const [c, setC] = useState<CouponInput>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<CouponInput>) => setC((x) => ({ ...x, ...patch }));
  const below = pricing ? belowCost(c, pricing) : [];

  const pick = <T,>(list: T[] | undefined, v: T): T[] => (list?.includes(v) ? list.filter((x) => x !== v) : [...(list ?? []), v]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await save(id, { ...c, code: c.code.trim().toUpperCase() });
      toast(id ? `${c.code.toUpperCase()} saved.` : `${c.code.toUpperCase()} created.`);
      onDone();
    } catch (e) {
      setError(errText(e));
      setBusy(false);
    }
  };

  return (
    <section className="mb-6 border border-line" aria-label={id ? "Edit coupon" : "New coupon"}>
      <p className="label border-b border-line px-6 py-4">{id ? `Edit ${initial.code}` : "New coupon"}</p>
      <div className="grid grid-cols-3 gap-x-8 gap-y-6 p-6 max-[1100px]:grid-cols-2 max-[700px]:grid-cols-1">
        <Field label="Code" value={c.code} onChange={(e) => set({ code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, "") })} maxLength={32} spellCheck={false} placeholder="SPRING20" className="font-mono" />

        <div>
          <p className="label">Takes off</p>
          <div className="mt-2 flex items-center gap-3">
            <Segment<CouponKind> value={c.kind} onChange={(kind) => set({ kind, value: kind === "percent" ? 20 : 500 })} options={[["percent", "Percent"], ["fixed", "Amount"]]} />
            <NumberInput label="Value" value={c.value} scale={c.kind === "percent" ? 1 : 100} onChange={(v) => set({ value: v })} />
            <span className="text-dim">{c.kind === "percent" ? "%" : "USD"}</span>
          </div>
        </div>

        <Field
          label="Total uses"
          inputMode="numeric"
          value={c.maxUses ?? ""}
          placeholder="No limit"
          onChange={(e) => set({ maxUses: e.target.value.trim() === "" ? undefined : Math.max(1, Math.floor(Number(e.target.value.replace(/\D/g, "")) || 1)) })}
        />

        <div className="col-span-full">
          <p className="label">Applies to</p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <Segment<CouponApplies> value={c.applies} onChange={(applies) => set({ applies, count: applies === "count" ? (c.count ?? 3) : undefined })} options={[["first", "First payment"], ["count", "First N payments"], ["every", "Every payment"]]} />
            {c.applies === "count" && <NumberInput label="Payments" value={c.count ?? 1} scale={1} onChange={(v) => set({ count: v })} className="w-16" />}
          </div>
        </div>

        <Checks label="Tiers" note="None ticked = all" items={(["standard", "premium"] as TierId[]).map((t) => [t, TIER[t]])} value={c.tiers} onToggle={(t) => set({ tiers: pick(c.tiers, t) })} />
        <Checks label="Plans" note="None ticked = all" items={SIZE_ORDER.map((s) => [s, SIZE[s]])} value={c.sizes} onToggle={(s: SizeId) => set({ sizes: pick(c.sizes, s) })} />
        <Checks label="Billing periods" note="None ticked = all" items={PERIODS.map((m) => [m, PERIOD[m]])} value={c.periods} onToggle={(m: Months) => set({ periods: pick(c.periods, m) })} />

        <Field label="Starts" type="date" value={toDate(c.startsAt)} onChange={(e) => set({ startsAt: startOf(e.target.value) })} />
        <Field label="Ends" type="date" value={toDate(c.endsAt)} onChange={(e) => set({ endsAt: endOf(e.target.value) })} />
        <div className="col-span-full grid grid-cols-4 gap-6 max-[1100px]:grid-cols-2 max-[700px]:grid-cols-1">
          <Toggle label="Once per customer" on={c.oncePerCustomer} onChange={(v) => set({ oncePerCustomer: v })} />
          <Toggle label="New customers only" on={c.newCustomersOnly} onChange={(v) => set({ newCustomersOnly: v })} />
          <Toggle label="Can be used with welcome credit" on={c.allowStacking} onChange={(v) => set({ allowStacking: v })} />
          <Toggle label="On" on={c.enabled} onChange={(v) => set({ enabled: v })} />
        </div>
      </div>

      {below.length > 0 && (
        <p role="status" className="mx-6 mb-4 border border-warn/60 bg-warn/[.07] px-4 py-3 text-sm">
          Careful: this code sells below what the server costs us for {below.slice(0, 4).join(", ")}
          {below.length > 4 ? ` and ${below.length - 4} more` : ""}.
        </p>
      )}
      {error && (
        <p role="alert" className="mx-6 mb-4 text-sm text-bad">
          {error}
        </p>
      )}
      <div className="flex gap-3 border-t border-line p-6">
        <Button variant="primary" size="sm" disabled={busy} onClick={submit}>
          {busy ? "Saving" : "Save coupon"}
        </Button>
        <Button variant="ghost" size="sm" disabled={busy} onClick={onDone}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

function Segment<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div role="radiogroup" className="flex border border-line">
      {options.map(([id, label]) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          onClick={() => onChange(id)}
          className={cn("h-9 px-3 text-sm whitespace-nowrap transition-colors duration-300", value === id ? "bg-paper text-ink" : "text-dim hover:text-paper")}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Checks<T extends string | number>({ label, note, items, value, onToggle }: { label: string; note: string; items: [T, string][]; value?: T[]; onToggle: (v: T) => void }) {
  return (
    <fieldset>
      <legend className="label">{label}</legend>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5">
        {items.map(([id, text]) => (
          <label key={String(id)} className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={!!value?.includes(id)} onChange={() => onToggle(id)} className="size-4 accent-[var(--yellow)]" />
            {text}
          </label>
        ))}
      </div>
      <p className="mt-1.5 text-xs text-dim">{note}</p>
    </fieldset>
  );
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 border border-line px-4 py-3 text-sm">
      <span>{label}</span>
      <Switch label={label} checked={on} onChange={onChange} />
    </div>
  );
}
