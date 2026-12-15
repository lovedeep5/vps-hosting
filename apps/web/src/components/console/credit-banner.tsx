"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { longDate, money } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { useCredit } from "@/stores";
import { BASE } from "./nav";

/** "in 2 days 4 hours", "in 5 hours 10 minutes", "in 12 minutes". */
function left(ms: number) {
  const m = Math.max(1, Math.floor(ms / 60_000));
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), n = m % 60;
  if (d) return `${d} ${d === 1 ? "day" : "days"}${h ? ` ${h} ${h === 1 ? "hour" : "hours"}` : ""}`;
  if (h) return `${h} ${h === 1 ? "hour" : "hours"}${n ? ` ${n} min` : ""}`;
  return `${n} min`;
}

/** Strip above every console page while the person has credit to spend, with a countdown. Hidden while ordering. */
export function CreditBanner() {
  const credit = useCredit((s) => s.data);
  const load = useCredit((s) => s.load);
  const now = useNow();
  const path = usePathname();
  useEffect(() => void load(), [load]);
  if (!credit || !now || path?.startsWith(`${BASE}/new`) || path?.startsWith(`${BASE}/checkout`)) return null;
  const ms = Date.parse(credit.expiresAt) - now;
  if (ms <= 0) return null;
  const welcome = credit.kind === "welcome";
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-ok/60 bg-ok/[.08] px-8 py-2.5 text-sm max-[640px]:px-4">
      <span className="size-2 bg-ok" aria-hidden />
      <span className="min-w-0 flex-1">
        {welcome ? "Welcome credit" : "Credit"}: {money(credit.amount)} off your first order{credit.minMemoryGb > 1 ? ` on any plan of ${credit.minMemoryGb} GB or more` : ""}. It runs out in {left(ms)} ({longDate(credit.expiresAt)}).
      </span>
      <Link href={`${BASE}/apps`} className="caps text-paper underline underline-offset-4">
        Order now
      </Link>
    </div>
  );
}
