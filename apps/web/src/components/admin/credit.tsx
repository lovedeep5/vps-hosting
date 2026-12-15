"use client";

import { useEffect, useState } from "react";
import { PageTitle } from "@/components/console/parts";
import { LoadError } from "@/components/shell/load-error";
import { Button } from "@/components/ui/button";
import { Field, Switch } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { money, SIZE, SIZE_ORDER } from "@/lib/format";
import { errText, toast, useCreditSettings } from "@/stores";
import type { CreditSettings } from "@vps/types";
import { NumberInput } from "./ui";

/** Welcome credit settings, and giving credit to one customer. */
export function AdminCredit() {
  const data = useCreditSettings((s) => s.data);
  const status = useCreditSettings((s) => s.status);
  const error = useCreditSettings((s) => s.error);
  const load = useCreditSettings((s) => s.load);
  useEffect(() => void load(), [load]);

  const title = <PageTitle title="Credit" sub="Welcome credit for new customers, and credit you give to one customer." />;
  if (status === "error" && !data)
    return (
      <>
        {title}
        <LoadError what="credit settings" message={error} retry={load} />
      </>
    );
  if (!data)
    return (
      <>
        {title}
        <div className="grid gap-4" aria-label="Loading">
          <Skeleton className="h-64 w-full max-w-[720px]" />
          <Skeleton className="h-48 w-full max-w-[720px]" />
        </div>
      </>
    );
  return (
    <>
      {title}
      <div className="grid max-w-[720px] gap-6">
        <Settings key={JSON.stringify(data)} initial={data} />
        <Grant />
      </div>
    </>
  );
}

function Settings({ initial }: { initial: CreditSettings }) {
  const save = useCreditSettings((s) => s.save);
  const [c, setC] = useState(initial);
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(c) !== JSON.stringify(initial);
  const valid = c.amount >= 0 && c.days >= 1;

  const submit = async () => {
    setBusy(true);
    try {
      await save(c);
      toast("Credit settings saved. They apply to people who have not used their credit yet.");
    } catch (e) {
      toast(errText(e), "bad");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="border border-line" aria-label="Welcome credit">
      <p className="label border-b border-line px-6 py-4">Welcome credit</p>
      <div className="grid gap-6 p-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="font-semibold">Give new customers credit</p>
            <p className="text-sm text-dim">Money off the first order. Once per person and once per card. Used up only when a payment succeeds.</p>
          </div>
          <Switch label="Welcome credit" checked={c.enabled} onChange={(enabled) => setC({ ...c, enabled })} />
        </div>
        <div className="grid grid-cols-3 gap-6 max-[700px]:grid-cols-1">
          <div>
            <p className="label">Amount (USD)</p>
            <NumberInput label="Amount" value={c.amount} onChange={(amount) => setC({ ...c, amount })} className="mt-2 h-12 w-full" />
            <p className="mt-1.5 text-sm text-dim">{valid ? `${money(c.amount)} off.` : "Enter an amount."}</p>
          </div>
          <div>
            <p className="label">Lasts (days)</p>
            <NumberInput label="Days" value={c.days} scale={1} onChange={(days) => setC({ ...c, days })} className="mt-2 h-12 w-full" />
            <p className="mt-1.5 text-sm text-dim">From the day they sign up.</p>
          </div>
          <div>
            <p className="label">Plans of at least</p>
            <select
              aria-label="Smallest plan the credit applies to"
              value={c.minMemoryGb}
              onChange={(e) => setC({ ...c, minMemoryGb: Number(e.target.value) })}
              className="mt-2 h-12 w-full border border-line bg-ink px-3 outline-none focus:border-paper"
            >
              {SIZE_ORDER.map((s) => (
                <option key={s} value={Number(s.replace("gb", ""))}>
                  {SIZE[s]}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-sm text-dim">Smaller plans get no welcome credit.</p>
          </div>
        </div>
      </div>
      <div className="border-t border-line p-6">
        <Button variant="primary" size="sm" disabled={busy || !dirty || !valid} onClick={submit}>
          {busy ? "Saving" : "Save settings"}
        </Button>
      </div>
    </section>
  );
}

function Grant() {
  const grant = useCreditSettings((s) => s.grant);
  const [email, setEmail] = useState("");
  const [amount, setAmount] = useState(1000);
  const [days, setDays] = useState(30);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await grant(email.trim(), amount, days);
      toast(`${money(amount)} credit given to ${email.trim()}.`);
      setEmail("");
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="border border-line" aria-label="Give credit">
      <p className="label border-b border-line px-6 py-4">Give credit to a customer</p>
      <div className="grid grid-cols-[1fr_120px_120px] items-start gap-6 p-6 max-[700px]:grid-cols-1">
        <Field label="Customer email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" autoComplete="off" error={error} />
        <div>
          <p className="label">Amount (USD)</p>
          <NumberInput label="Credit amount" value={amount} onChange={setAmount} className="mt-2 h-12 w-full" />
        </div>
        <div>
          <p className="label">Lasts (days)</p>
          <NumberInput label="Credit days" value={days} scale={1} onChange={setDays} className="mt-2 h-12 w-full" />
        </div>
      </div>
      <div className="border-t border-line p-6">
        <Button variant="primary" size="sm" disabled={busy || !email.includes("@") || !(amount > 0) || !(days >= 1)} onClick={submit}>
          {busy ? "Giving" : "Give credit"}
        </Button>
        <p className="mt-3 text-sm text-dim">Given credit works on any plan, like welcome credit, and runs out after the days you set.</p>
      </div>
    </section>
  );
}
