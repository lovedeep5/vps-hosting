"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { longDate, money } from "@/lib/format";
import { useBillingDetails } from "@/stores";
import { BASE } from "./nav";

/** Thin strip above every console page while a payment is failing. Hidden on the billing page, which shows the full panel. */
export function BillingBanner() {
  const data = useBillingDetails((s) => s.data);
  const load = useBillingDetails((s) => s.load);
  const path = usePathname();
  useEffect(() => void load(), [load]);
  if (!data?.pastDue || path?.startsWith(`${BASE}/billing`)) return null;
  const p = data.pastDue;
  const suspended = data.state === "suspended";
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-bad/60 bg-bad/[.08] px-8 py-2.5 text-sm max-[640px]:px-4">
      <span className="size-2 bg-bad" aria-hidden />
      <span className="min-w-0 flex-1">
        {suspended
          ? `Your instances are paused: ${money(p.amount, data.currency)} is unpaid.`
          : `Payment of ${money(p.amount, data.currency)} failed. Instances pause on ${longDate(p.suspendAt)} if it stays unpaid.`}
      </span>
      <Link href={`${BASE}/billing`} className="caps text-paper underline underline-offset-4">
        Fix payment
      </Link>
    </div>
  );
}
