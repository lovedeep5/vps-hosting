"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Reveal } from "@/components/motion";
import { LoadError } from "@/components/shell/load-error";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { money } from "@/lib/format";
import { errText, toast, useBillingDetails } from "@/stores";
import type { TestCard } from "@vps/types";
import { CardPicker } from "./checkout";
import { BASE } from "./nav";

/** Add or change the card (test payments), and pay anything owed with it. States: loading, error, ready. */
export function CardPage() {
  const router = useRouter();
  const data = useBillingDetails((s) => s.data);
  const status = useBillingDetails((s) => s.status);
  const error = useBillingDetails((s) => s.error);
  const load = useBillingDetails((s) => s.load);
  const save = useBillingDetails((s) => s.saveCard);
  useEffect(() => void load(), [load]);
  const [card, setCard] = useState<TestCard>("works");
  const [cardId, setCardId] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const owed = data?.pastDue;
  const submit = async () => {
    setBusy(true);
    setFailure(null);
    try {
      await save({ card, cardId: cardId.trim() || undefined });
      toast(owed ? "Card saved and paid." : "Card saved.");
      router.push(`${BASE}/billing`);
    } catch (e) {
      setFailure(errText(e));
      setBusy(false);
    }
  };

  return (
    <>
      <Link href={`${BASE}/billing`} className="caps mb-6 inline-flex items-center gap-2 text-dim transition-colors hover:text-paper">
        <ArrowLeft strokeWidth={1.6} className="size-3.5" /> Billing
      </Link>
      <Reveal index={0} y={12}>
        <h1 className="text-[32px] tracking-[-.035em]">{owed ? "Pay what is owed" : "Card"}</h1>
        <p className="mt-1 text-warn">Test payments: no money is taken.</p>
      </Reveal>

      <div className="mt-8 max-w-[720px]">
        {status === "error" && !data ? (
          <LoadError what="billing" message={error} retry={load} />
        ) : !data ? (
          <Skeleton className="h-72 w-full" aria-label="Loading" />
        ) : (
          <Reveal index={1} y={12} className="border border-line">
            <CardPicker card={card} onCard={setCard} cardId={cardId} onCardId={setCardId} />
            <div className="border-t border-line p-6">
              <Button variant="primary" disabled={busy} onClick={submit}>
                {busy ? "Saving" : owed ? `Save card and pay ${money(owed.amount, data.currency)}` : "Save card"}
              </Button>
              {failure && (
                <p role="alert" className="mt-3 text-sm text-bad">
                  {failure}
                </p>
              )}
            </div>
          </Reveal>
        )}
      </div>
    </>
  );
}
