"use client";

import { longDate, money } from "@/lib/format";
import { TIER } from "@/lib/format";
import type { Instance } from "@vps/types";
import { SIZE } from "../parts";

/** What a tab shows while orders are real but servers are not (until Phase 3). */
export function NoServer({ i, what }: { i: Instance; what?: string }) {
  return (
    <div className="grid gap-6">
      <div className="border border-info/60 px-6 py-5">
        <p className="label">No server yet</p>
        <p className="mt-1.5 text-[19px] tracking-[-.02em]">{what ? `${what} are` : "This is"} available when real servers are connected.</p>
        <p className="mt-1 max-w-[620px] text-sm text-dim">
          Your order for {i.name} is saved and paid. Until servers are connected, nothing runs and there is nothing to show here.
        </p>
      </div>
      <dl className="max-w-[560px] border-t border-line text-sm">
        <Fact k="Address">
          <span className="font-mono">{i.domain}</span>
        </Fact>
        <Fact k="Plan">
          {TIER[i.tier]}, {SIZE[i.size]}
        </Fact>
        <Fact k="Location">{i.region.name}</Fact>
        <Fact k="Price">{money(i.monthlyPrice)} a month</Fact>
        <Fact k="Ordered">{longDate(i.createdAt)}</Fact>
      </dl>
    </div>
  );
}

function Fact({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line py-3">
      <dt className="text-dim">{k}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}
