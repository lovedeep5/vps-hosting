"use client";

import { ArrowUpRight, CreditCard, Download } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { StatusTag, type Tone } from "@/components/dashboard/status";
import { CellReveal } from "@/components/motion";
import { LoadError } from "@/components/shell/load-error";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { longDate, money, shortDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { errText, toast, useBillingDetails } from "@/stores";
import type { BillingDetails, Invoice } from "@vps/types";
import { BASE } from "./nav";
import { PageTitle, SIZE } from "./parts";

const STATUS: Record<Invoice["status"], [Tone, string]> = { paid: ["ok", "Paid"], open: ["warn", "Due"], failed: ["bad", "Failed"] };
const th = "caps pb-3 pr-4 text-left font-normal whitespace-nowrap text-dim";
const td = "border-t border-line py-3.5 pr-4 whitespace-nowrap";

const portal = () => toast("This opens the payment provider's portal once billing is live.", "info");

/** Billing: totals, payment method, per-instance lines, invoices. States: loading, error, empty, ready. */
export function BillingPage() {
  const data = useBillingDetails((s) => s.data);
  const status = useBillingDetails((s) => s.status);
  const error = useBillingDetails((s) => s.error);
  const load = useBillingDetails((s) => s.load);
  useEffect(() => void load(), [load]);

  const title = (
    <PageTitle
      title="Billing"
      sub="Each instance is billed monthly. Cancel any time before it renews; no refunds for part months."
      actions={
        <Button variant="ghost" size="sm" onClick={portal}>
          Payment portal <ArrowUpRight strokeWidth={1.6} />
        </Button>
      }
    />
  );

  if (status === "error" && !data)
    return (
      <>
        {title}
        <LoadError what="billing" message={error} retry={load} />
      </>
    );
  if (data && data.lines.length === 0 && data.invoices.length === 0)
    return (
      <>
        {title}
        <div className="border border-line p-10">
          <h2>Nothing to bill yet</h2>
          <p className="mt-2 max-w-[520px] text-dim">Start an instance and its first {7} days are free. Invoices appear here after that.</p>
          <Link href={`${BASE}/apps`} className={cn(buttonVariants({ variant: "primary", size: "sm" }), "mt-6")}>
            Browse apps
          </Link>
        </div>
      </>
    );

  return (
    <>
      {title}
      {data?.pastDue && <PastDue data={data} />}
      <Summary data={data} />
      <Lines data={data} />
      <Invoices data={data} />
    </>
  );
}

/** What is charged on `date`: each instance's full period price (or its monthly price when the period is not known). */
const dueOn = (lines: BillingDetails["lines"], date: string) => lines.filter((l) => l.renewsAt === date).reduce((sum, l) => sum + (l.periodPrice ?? l.price), 0);
const every = (m?: number) => (!m || m === 1 ? "Monthly" : m === 12 ? "Yearly" : `Every ${m} months`);

function Summary({ data }: { data: BillingDetails | null }) {
  const paying = data?.lines.filter((l) => !l.cancelAt) ?? [];
  const total = paying.reduce((s, l) => s + l.price, 0);
  const next = paying.map((l) => l.renewsAt).sort()[0];
  const pm = data?.paymentMethod;
  const cells = data
    ? [
        {
          label: "Per month",
          value: money(total, data.currency),
          note: `${paying.length} paid ${paying.length === 1 ? "instance" : "instances"}${data.lines.length > paying.length ? `, ${data.lines.length - paying.length} ending` : ""}`,
        },
        { label: "Next charge", value: next ? shortDate(next) : "None", note: next ? `${money(dueOn(paying, next), data.currency)} to ${pm ? `${pm.brand} ${pm.last4}` : "your card"}` : "No paid instances yet" },
      ]
    : null;

  return (
    <div className="grid grid-cols-3 border-t border-l border-line max-[980px]:grid-cols-1">
      {cells
        ? cells.map((c, n) => (
            <CellReveal key={c.label} index={n} className="border-r border-b border-line p-5">
              <p className="label">{c.label}</p>
              <p className="mt-4 text-[36px] leading-none font-bold tracking-[-.04em]">{c.value}</p>
              <p className="mt-2.5 text-sm text-dim">{c.note}</p>
            </CellReveal>
          ))
        : [0, 1].map((n) => (
            <div key={n} className="border-r border-b border-line p-5" aria-hidden>
              <Skeleton className="h-3 w-20" />
              <Skeleton className="mt-4 h-9 w-28" />
              <Skeleton className="mt-2.5 h-4 w-40" />
            </div>
          ))}
      <CellReveal index={2} className="flex flex-col border-r border-b border-line p-5">
        <p className="label">Payment method</p>
        {!data ? (
          <Skeleton className="mt-4 h-9 w-40" />
        ) : pm ? (
          <>
            <p className="mt-4 flex items-center gap-3 text-[20px] font-semibold">
              <CreditCard strokeWidth={1.6} className="size-6 text-dim" />
              {pm.brand} ending {pm.last4}
            </p>
            <p className="mt-2.5 text-sm text-dim">
              Expires {String(pm.expMonth).padStart(2, "0")}/{String(pm.expYear).slice(-2)}
            </p>
          </>
        ) : (
          <p className="mt-4 text-dim">No card yet. You add one with your first order.</p>
        )}
        <Button variant="ghost" size="sm" className="mt-4 self-start" onClick={portal} disabled={!data}>
          {pm ? "Change card" : "Add card"}
        </Button>
      </CellReveal>
    </div>
  );
}

function Lines({ data }: { data: BillingDetails | null }) {
  const total = data?.lines.filter((l) => !l.cancelAt).reduce((s, l) => s + l.price, 0) ?? 0;
  return (
    <section className="mt-6 border border-line p-6 max-[640px]:p-4">
      <h2 className="mb-4 text-[17px]">Instances</h2>
      <div className="relative overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th className={th}>Instance</th>
              <th className={th}>App</th>
              <th className={th}>Size</th>
              <th className={th}>Billing</th>
              <th className={th}>Renews</th>
              <th className={`${th} text-right`}>Each period</th>
              <th className={`${th} pr-0 text-right`}>Per month</th>
            </tr>
          </thead>
          <tbody>
            {data
              ? data.lines.map((l) => (
                  <tr key={l.instanceId} className="hover:bg-raised">
                    <td className={td}>
                      <Link href={`${BASE}/instances/${l.instanceId}`} className="font-semibold hover:underline">
                        {l.name}
                      </Link>
                    </td>
                    <td className={td}>{l.appName}</td>
                    <td className={td}>{SIZE[l.size]}</td>
                    <td className={td}>{every(l.months)}</td>
                    <td className={cn(td, l.cancelAt ? "text-warn" : "text-dim")}>{l.cancelAt ? `Ends ${shortDate(l.cancelAt)}` : shortDate(l.renewsAt)}</td>
                    <td className={`${td} text-right font-mono tabular-nums`}>{money(l.periodPrice ?? l.price, data.currency)}</td>
                    <td className={`${td} pr-0 text-right font-mono tabular-nums`}>{money(l.price, data.currency)}</td>
                  </tr>
                ))
              : [0, 1, 2].map((n) => (
                  <tr key={n} aria-hidden>
                    <td colSpan={7} className={td}>
                      <Skeleton className="h-5 w-full" />
                    </td>
                  </tr>
                ))}
          </tbody>
          {data && (
            <tfoot>
              <tr>
                <td colSpan={6} className={cn(td, "caps text-dim")}>
                  Total per month
                </td>
                <td className={`${td} pr-0 text-right font-mono font-semibold tabular-nums`}>{money(total, data.currency)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </section>
  );
}

function Invoices({ data }: { data: BillingDetails | null }) {
  return (
    <section className="mt-6 border border-line p-6 max-[640px]:p-4">
      <h2 className="mb-4 text-[17px]">Invoices</h2>
      {data && data.invoices.length === 0 ? (
        <p className="text-dim">No invoices yet.</p>
      ) : (
        <div className="relative overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className={th}>Invoice</th>
                <th className={th}>Date</th>
                <th className={th}>For</th>
                <th className={`${th} text-right`}>Amount</th>
                <th className={th}>Status</th>
                <th className={th}>
                  <span className="sr-only">Download</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data
                ? data.invoices.map((inv) => {
                    const [tone, text] = STATUS[inv.status];
                    return (
                      <tr key={inv.id} className="hover:bg-raised">
                        <td className={`${td} font-mono`}>{inv.number}</td>
                        <td className={td}>{longDate(inv.issuedAt)}</td>
                        <td className={cn(td, "text-dim")}>
                          {inv.description ?? ""}
                          {inv.discount ? ` (${money(inv.discount, data.currency)} off)` : ""}
                        </td>
                        <td className={`${td} text-right font-mono tabular-nums`}>{money(inv.amount, data.currency)}</td>
                        <td className={td}>
                          <StatusTag tone={tone} text={text} />
                        </td>
                        <td className={`${td} pr-0 text-right`}>
                          {inv.pdfUrl ? (
                            <button type="button" onClick={portal} className="caps inline-flex items-center gap-1.5 text-dim hover:text-paper">
                              <Download strokeWidth={1.6} className="size-3.5" /> PDF
                            </button>
                          ) : (
                            <span className="text-dim">Retried</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                : [0, 1, 2].map((n) => (
                    <tr key={n} aria-hidden>
                      <td colSpan={6} className={td}>
                        <Skeleton className="h-5 w-full" />
                      </td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Failed charge: what happened, what pauses when, and the two ways out (retry, change card). */
function PastDue({ data }: { data: BillingDetails }) {
  const retry = useBillingDetails((s) => s.retryPayment);
  const [busy, setBusy] = useState(false);
  const p = data.pastDue!;
  const suspended = data.state === "suspended";
  return (
    <div className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-4 border border-bad/60 bg-bad/[.07] px-6 py-5">
      <div className="min-w-[min(100%,280px)] flex-1">
        <p className="label text-bad">{suspended ? "Instances paused" : "Payment failed"}</p>
        <p className="mt-1.5 text-[20px] font-bold tracking-[-.02em]">
          {money(p.amount, data.currency)} for {p.number} {suspended ? "is still unpaid." : "did not go through."}
        </p>
        <p className="mt-1 text-sm text-dim">
          {p.reason}{" "}
          {suspended
            ? "Your instances are paused and their data is safe. Pay now and they start again within a minute."
            : `We retry automatically. If it is still unpaid on ${longDate(p.suspendAt)}, your instances pause until it is paid.`}
        </p>
      </div>
      <div className="flex flex-wrap gap-2.5">
        <Button variant="ghost" size="sm" onClick={portal}>
          Change card
        </Button>
        <Button
          variant="primary"
          size="sm"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            retry()
              .then(() => toast(suspended ? "Paid. Your instances are starting." : "Paid. Thank you."), (e) => toast(errText(e), "bad"))
              .finally(() => setBusy(false));
          }}
        >
          {busy ? "Charging" : `Pay ${money(p.amount, data.currency)} now`}
        </Button>
      </div>
    </div>
  );
}
