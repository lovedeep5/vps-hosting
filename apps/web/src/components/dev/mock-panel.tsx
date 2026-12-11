"use client";

import { useSyncExternalStore } from "react";
import {
  getMockBilling,
  getMockScenario,
  MOCK_BILLING,
  MOCK_SCENARIOS,
  setMockBilling,
  setMockScenario,
  USE_MOCKS,
  type MockBilling,
  type MockScenario,
} from "@/api/client";
import { cn } from "@/lib/utils";
import { reloadAll } from "@/stores";

// Tiny external store so the panel re-renders when a switch changes.
const subs = new Set<() => void>();
const subscribe = (fn: () => void) => (subs.add(fn), () => subs.delete(fn));
const snapshot = () => `${getMockScenario()}|${getMockBilling()}`;
const LABEL: Record<MockBilling, string> = { ok: "paid", past_due: "past due", suspended: "paused" };

/**
 * Dev-only: switch mock data between normal / empty / error / slow, and the billing state between paid / past due / paused,
 * to check every UI state. Hidden when mocks are off.
 */
export function MockPanel() {
  const snap = useSyncExternalStore<string | null>(subscribe, snapshot, () => null);
  if (!USE_MOCKS || !snap) return null;
  const [scenario, billing] = snap.split("|") as [MockScenario, MockBilling];

  const apply = (fn: () => void) => {
    fn();
    subs.forEach((f) => f());
    reloadAll({ reset: true });
  };
  const btn = (on: boolean) => cn("caps h-8 border-l border-line px-3", on ? "bg-paper text-ink" : "text-dim hover:text-paper");

  return (
    <div className="fixed right-4 bottom-4 z-50 grid border border-line bg-ink/90 backdrop-blur-md">
      <div className="flex items-center border-b border-line">
        <span className="caps w-[72px] px-3 text-dim">Billing</span>
        {MOCK_BILLING.map((s) => (
          <button key={s} type="button" aria-pressed={billing === s} onClick={() => apply(() => setMockBilling(s))} className={btn(billing === s)}>
            {LABEL[s]}
          </button>
        ))}
      </div>
      <div className="flex items-center">
        <span className="caps w-[72px] px-3 text-dim">Mock</span>
        {MOCK_SCENARIOS.map((s) => (
          <button key={s} type="button" aria-pressed={scenario === s} onClick={() => apply(() => setMockScenario(s))} className={btn(scenario === s)}>
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}
