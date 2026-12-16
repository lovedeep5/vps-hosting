"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Reveal } from "@/components/motion";
import { LoadError } from "@/components/shell/load-error";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { money, SIZE, TIER } from "@/lib/format";
import { cn } from "@/lib/utils";
import { checkoutActions, errText, IDLE, toast, useCheckout, useOrderOptions } from "@/stores";
import type { Months, TestCard } from "@vps/types";
import { BASE } from "./nav";

const PERIOD: Record<Months, string> = { 1: "Monthly", 3: "3 months", 6: "6 months", 12: "Yearly" };
const CARDS: { id: TestCard; title: string; note: string }[] = [
  { id: "works", title: "Card that works", note: "Visa ending 4242. The payment goes through." },
  { id: "declined", title: "Card that is declined", note: "Nothing is ordered and no credit or code is used up." },
  { id: "fails_at_renewal", title: "Works now, fails at renewal", note: "Visa ending 0341. Pays today, is declined when it renews." },
];

/** The test checkout (fake payments): pick what the card does, then pay. States: loading, not found, error, open, paid, cancelled. */
export function Checkout({ id }: { id: string }) {
  const router = useRouter();
  const entry = useCheckout((s) => s.byKey[id] ?? IDLE);
  const load = useCheckout((s) => s.load);
  const options = useOrderOptions((s) => s.data);
  const loadOptions = useOrderOptions((s) => s.load);
  const [card, setCard] = useState<TestCard>("works");
  const [cardId, setCardId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void load(id);
    void loadOptions();
  }, [load, loadOptions, id]);

  const back = (
    <Link href={`${BASE}/apps`} className="caps mb-6 inline-flex items-center gap-2 text-dim transition-colors hover:text-paper">
      <ArrowLeft strokeWidth={1.6} className="size-3.5" /> All apps
    </Link>
  );

  if (entry.status === "error" && !entry.data) {
    const missing = /does not exist/i.test(entry.error ?? "");
    return (
      <>
        {back}
        {missing ? (
          <div className="border border-line p-10">
            <h1 className="text-[28px] tracking-[-.03em]">No such checkout.</h1>
            <p className="mt-2 max-w-[520px] text-dim">It may belong to another team, or it has been removed. Start the order again.</p>
            <Link href={`${BASE}/apps`} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "mt-6")}>
              Browse apps
            </Link>
          </div>
        ) : (
          <LoadError what="this checkout" message={entry.error} retry={() => load(id)} />
        )}
      </>
    );
  }
  const s = entry.data;
  if (!s)
    return (
      <>
        {back}
        <div className="grid grid-cols-[minmax(0,1fr)_380px] gap-8 max-[1100px]:grid-cols-1" aria-label="Loading">
          <Skeleton className="h-72 w-full" />
          <Skeleton className="h-72 w-full" />
        </div>
      </>
    );

  const price = (v: number) => money(v, options?.currency ?? "USD");
  const where = options?.regions.find((r) => r.code === s.region)?.name ?? s.region;
  const q = s.quote;
  const shownError = error ?? s.error ?? null;

  if (s.status !== "open")
    return (
      <>
        {back}
        <div className="border border-line p-10">
          <h1 className="text-[28px] tracking-[-.03em]">{s.status === "paid" ? `${s.name} is ordered.` : "This checkout was cancelled."}</h1>
          <p className="mt-2 max-w-[520px] text-dim">
            {s.status === "paid" ? "It is being set up. Real servers are not connected yet, so nothing is created." : "Nothing was ordered and nothing was charged."}
          </p>
          <Link href={s.instanceId ? `${BASE}/instances/${s.instanceId}` : `${BASE}/apps`} className={cn(buttonVariants({ variant: "primary", size: "sm" }), "mt-6")}>
            {s.instanceId ? "Open the instance" : "Browse apps"}
          </Link>
        </div>
      </>
    );

  const pay = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await checkoutActions.pay(id, { card, cardId: cardId.trim() || undefined });
      toast(`${s.name} is ordered.`);
      router.push(`${BASE}/instances/${r.instanceId}`);
    } catch (e) {
      setError(errText(e));
      setBusy(false);
    }
  };
  const cancel = async () => {
    setBusy(true);
    try {
      await checkoutActions.cancel(id);
      router.push(`${BASE}/apps`);
    } catch (e) {
      setError(errText(e));
      setBusy(false);
    }
  };

  return (
    <>
      {back}
      <Reveal index={0} y={12}>
        <h1 className="text-[32px] tracking-[-.035em]">Checkout</h1>
        <p className="mt-1 text-warn">Test payments: no money is taken.</p>
      </Reveal>

      <div className="mt-8 grid grid-cols-[minmax(0,1fr)_380px] items-start gap-8 max-[1100px]:grid-cols-1">
        <Reveal index={1} y={12} className="border border-line">
          <CardPicker card={card} onCard={setCard} cardId={cardId} onCardId={setCardId} />
        </Reveal>

        <Reveal index={2} y={12} className="sticky top-24 border border-line max-[1100px]:static">
          <p className="label border-b border-line px-6 py-4">Order summary</p>
          <dl className="px-6">
            <Line k="App">{s.appName}</Line>
            <Line k="Plan">
              {TIER[s.tier]}, {SIZE[s.size]}
            </Line>
            <Line k="Location">{where}</Line>
            <Line k="Billing">{PERIOD[s.months]}</Line>
            <Line k="Name">
              <span className="font-mono text-sm">{s.name}</span>
            </Line>
            <Line k="Price">{price(q.price)}</Line>
            {q.couponDiscount > 0 && (
              <Line k={`Code ${q.coupon?.code ?? ""}`}>
                <span className="text-ok">-{price(q.couponDiscount)}</span>
              </Line>
            )}
            {q.creditUsed > 0 && (
              <Line k="Welcome credit">
                <span className="text-ok">-{price(q.creditUsed)}</span>
              </Line>
            )}
          </dl>
          <div className="flex items-end justify-between px-6 pt-5">
            <span className="label">Due today</span>
            <span className="text-[34px] leading-none font-bold tracking-[-.04em]">{price(q.total)}</span>
          </div>
          <div className="p-6">
            <Button variant="primary" className="w-full" disabled={busy} onClick={pay}>
              {busy ? "Paying" : `Pay ${price(q.total)}`} {!busy && <ArrowRight strokeWidth={1.6} />}
            </Button>
            {shownError && (
              <p role="alert" className="mt-3 text-sm text-bad">
                {shownError}
              </p>
            )}
            <button type="button" disabled={busy} onClick={cancel} className="caps mt-4 text-dim transition-colors hover:text-paper disabled:opacity-40">
              Cancel order
            </button>
            <p className="mt-3 text-xs text-dim">
              {s.months === 1 ? "Renews monthly" : `Renews every ${s.months} months`} at {price(q.price)}. Cancel any time before renewal. No refunds.
            </p>
          </div>
        </Reveal>
      </div>
    </>
  );
}

/** The fake card: what it does when charged, and an optional ID to reuse the same "card". */
export function CardPicker({ card, onCard, cardId, onCardId }: { card: TestCard; onCard: (c: TestCard) => void; cardId: string; onCardId: (v: string) => void }) {
  return (
    <>
      <p className="label border-b border-line px-6 py-4">Test card</p>
      <div role="radiogroup" aria-label="Test card" className="grid">
        {CARDS.map((c) => (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={card === c.id}
            onClick={() => onCard(c.id)}
            className={cn("border-b border-line px-6 py-4 text-left transition-colors duration-300", card === c.id ? "bg-paper text-ink" : "hover:bg-raised")}
          >
            <span className="block font-semibold">{c.title}</span>
            <span className="mt-0.5 block text-sm opacity-70">{c.note}</span>
          </button>
        ))}
      </div>
      <div className="p-6">
        <label htmlFor="card-id" className="label block">
          Card ID (optional)
        </label>
        <input
          id="card-id"
          value={cardId}
          onChange={(e) => onCardId(e.target.value.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40))}
          placeholder="e.g. my-card"
          spellCheck={false}
          className="mt-2 h-11 w-full max-w-[360px] border border-line bg-transparent px-3 font-mono text-sm outline-none placeholder:text-dim focus:border-paper"
        />
        <p className="mt-2 max-w-[520px] text-sm text-dim">Use the same ID on two orders to act as the same card. A welcome credit can be used once per card.</p>
      </div>
    </>
  );
}

function Line({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line py-3 text-sm">
      <dt className="shrink-0 text-dim">{k}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}
