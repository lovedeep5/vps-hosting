"use client";

import { Popover } from "@base-ui/react/popover";
import { Check, ChevronsUpDown, Plus, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { errText, teams, toast, useTeams } from "@/stores";
import { BASE } from "./nav";

/** Top of the console sidebar: the active team, a list to switch, and links to create or manage teams. */
export function TeamSwitcher({ onNavigate }: { onNavigate?: () => void }) {
  const router = useRouter();
  const list = useTeams((s) => s.data);
  const status = useTeams((s) => s.status);
  const load = useTeams((s) => s.load);
  const [open, setOpen] = useState(false);
  useEffect(() => void load(), [load]);
  const active = list?.find((t) => t.active);

  if (!list)
    return status === "error" ? null : (
      <div className="px-4 pt-4">
        <Skeleton className="h-12 w-full" />
      </div>
    );

  return (
    <div className="px-4 pt-4">
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger className="flex h-12 w-full items-center gap-3 border border-line px-3 text-left transition-colors hover:bg-raised data-popup-open:bg-raised">
          <span className="grid size-7 shrink-0 place-items-center bg-blueberry font-mono text-[11px] font-semibold text-on" aria-hidden>
            {(active?.name ?? "?").slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">{active?.name ?? "No team"}</span>
            <span className="label block text-[10px]">{active ? (active.role === "admin" ? "Admin" : "Member") : "Pick a team"}</span>
          </span>
          <ChevronsUpDown strokeWidth={1.6} className="size-4 shrink-0 text-dim" />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner side="bottom" align="start" sideOffset={6} className="z-50">
            <Popover.Popup className="w-[var(--anchor-width)] min-w-[216px] origin-(--transform-origin) border border-line bg-ink transition-[opacity,scale] duration-200 ease-[cubic-bezier(.16,1,.3,1)] data-ending-style:scale-[.98] data-ending-style:opacity-0 data-starting-style:scale-[.98] data-starting-style:opacity-0">
              <Popover.Title className="label border-b border-line px-3 py-2.5">Teams</Popover.Title>
              <ul className="max-h-[50vh] overflow-y-auto py-1">
                {list.map((t) => (
                  <li key={t.id}>
                    <button
                      type="button"
                      aria-current={t.active ? "true" : undefined}
                      onClick={async () => {
                        setOpen(false);
                        if (t.active) return;
                        try {
                          await teams.switchTo(t.id);
                          onNavigate?.();
                          router.push(BASE);
                          toast(`Switched to ${t.name}.`, "info");
                        } catch (e) {
                          toast(errText(e), "bad");
                        }
                      }}
                      className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm transition-colors hover:bg-raised"
                    >
                      <span className="min-w-0 flex-1 truncate">{t.name}</span>
                      <span className="caps text-[10px] text-dim">{t.role}</span>
                      <Check strokeWidth={1.8} className={cn("size-4 shrink-0", t.active ? "text-ok" : "invisible")} />
                    </button>
                  </li>
                ))}
              </ul>
              <div className="grid border-t border-line py-1">
                {[
                  { href: `${BASE}/team`, icon: Users, label: "Manage team" },
                  { href: "/onboarding?new=1", icon: Plus, label: "Create team" },
                ].map(({ href, icon: Icon, label }) => (
                  <Popover.Close
                    key={href}
                    render={<Link href={href} />}
                    nativeButton={false}
                    onClick={onNavigate}
                    className="flex items-center gap-3 px-3 py-2 text-sm text-dim transition-colors hover:bg-raised hover:text-paper"
                  >
                    <Icon strokeWidth={1.6} className="size-4" /> {label}
                  </Popover.Close>
                ))}
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}
