import { duration } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Instance } from "@vps/types";

export type Tone = "ok" | "warn" | "bad" | "info";

/** What a row shows and which action it offers. Single source of truth for instance status UI. */
export function describe(i: Instance, now: number | null): { tone: Tone; text: string; pulse?: boolean; attention: boolean } {
  const busy = { resize: "Resizing", stop: "Stopping", start: "Starting" } as const;
  const k = i.activeJob?.kind;
  if (k === "resize" || k === "stop" || k === "start") return { tone: "info", text: busy[k], pulse: true, attention: false };
  switch (i.status) {
    case "ordered":
    case "provisioning":
    case "deploying":
      return { tone: "info", text: "Setting up", pulse: true, attention: false };
    case "updating":
      return { tone: "info", text: "Updating", pulse: true, attention: false };
    case "failed":
      return { tone: "bad", text: "Failed", attention: true };
    case "suspended":
      return { tone: "bad", text: i.suspendedReason === "payment" ? "Paused, unpaid" : "Suspended", attention: true };
    case "stopped":
      return { tone: "info", text: "Stopped", attention: false };
    case "deleted":
      return { tone: "info", text: "Deleted", attention: false };
  }
  if (i.health === "down")
    return {
      tone: "bad",
      text: i.downSince && now ? `Down ${duration(i.downSince, now)}` : "Down",
      pulse: true,
      attention: true,
    };
  if (i.updateAvailable) return { tone: "warn", text: "Update ready", attention: false };
  return { tone: "ok", text: "Running", attention: false };
}

const TONE: Record<Tone, string> = { ok: "text-ok", warn: "text-warn", bad: "text-bad", info: "text-info" };

/** Outlined mono tag; ok/bad get a filled square. */
export function StatusTag({ tone, text, pulse }: { tone: Tone; text: string; pulse?: boolean }) {
  return (
    <span className={cn("caps inline-flex items-center gap-2 border border-current px-2.5 py-1.5 text-[10px]", TONE[tone])}>
      {(tone === "ok" || tone === "bad" || pulse) && (
        <span className={cn("size-2 bg-current", pulse && "pulse-soft")} aria-hidden />
      )}
      {text}
    </span>
  );
}
