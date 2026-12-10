"use client";

import { useSyncExternalStore } from "react";
import { getMockScenario, MOCK_SCENARIOS, setMockScenario, USE_MOCKS, type MockScenario } from "@/api/client";
import { cn } from "@/lib/utils";
import { reloadAll } from "@/stores";

// Tiny external store so the panel re-renders when the scenario changes.
const subs = new Set<() => void>();
const subscribe = (fn: () => void) => (subs.add(fn), () => subs.delete(fn));

/** Dev-only: switch mock data between normal / empty / error / slow to check every UI state. Hidden when mocks are off. */
export function MockPanel() {
  const scenario = useSyncExternalStore<MockScenario | null>(subscribe, getMockScenario, () => null);
  if (!USE_MOCKS || !scenario) return null;

  const pick = (s: MockScenario) => {
    setMockScenario(s);
    subs.forEach((fn) => fn());
    reloadAll({ reset: true });
  };

  return (
    <div className="fixed right-4 bottom-4 z-50 flex items-center border border-line bg-ink/90 backdrop-blur-md">
      <span className="caps px-3 text-dim">Mock</span>
      {MOCK_SCENARIOS.map((s) => (
        <button
          key={s}
          type="button"
          aria-pressed={scenario === s}
          onClick={() => pick(s)}
          className={cn("caps h-8 border-l border-line px-3", scenario === s ? "bg-paper text-ink" : "text-dim hover:text-paper")}
        >
          {s}
        </button>
      ))}
    </div>
  );
}
