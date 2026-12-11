"use client";

import { Popover } from "@base-ui/react/popover";
import { Bell } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { buttonVariants } from "@/components/ui/button";
import { dayTime } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { useNotifications } from "@/stores";

const DOT = { ok: "bg-ok", warn: "bg-warn", bad: "bg-bad", info: "bg-info" } as const;

/** Bell in the top bar: unread dot, popover list, mark all read. Opening marks nothing; clicking an item marks it. */
export function Notifications() {
  const list = useNotifications((s) => s.data);
  const status = useNotifications((s) => s.status);
  const load = useNotifications((s) => s.load);
  const markRead = useNotifications((s) => s.markRead);
  const now = useNow();
  useEffect(() => void load(), [load]);
  const unread = list?.filter((n) => !n.read).length ?? 0;

  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        className={cn(buttonVariants({ variant: "icon", size: "icon" }), "relative size-10")}
      >
        <Bell strokeWidth={1.6} />
        {unread > 0 && <span className="absolute top-2 right-2 size-1.5 bg-watermelon" aria-hidden />}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={8} className="z-40">
          <Popover.Popup className="w-[min(400px,calc(100vw-2rem))] origin-(--transform-origin) border border-line bg-ink transition-[opacity,scale] duration-200 ease-[cubic-bezier(.16,1,.3,1)] data-ending-style:scale-[.98] data-ending-style:opacity-0 data-starting-style:scale-[.98] data-starting-style:opacity-0">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <Popover.Title className="text-[15px] font-semibold">Notifications</Popover.Title>
              <button
                type="button"
                disabled={!unread}
                onClick={() => markRead()}
                className="caps text-dim transition-colors hover:text-paper disabled:opacity-40 disabled:hover:text-dim"
              >
                Mark all read
              </button>
            </div>
            {!list ? (
              status === "error" ? (
                <p className="px-4 py-8 text-center text-sm text-dim">Could not load notifications.</p>
              ) : (
                <div className="grid gap-3 p-4" aria-label="Loading">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                </div>
              )
            ) : list.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-dim">Nothing yet. We tell you here when something needs a look.</p>
            ) : (
              <ul className="max-h-[min(420px,70vh)] overflow-y-auto">
                {list.map((n) => {
                  const body = (
                    <>
                      <span className={cn("mt-1.5 size-2 shrink-0", n.read ? "bg-line" : DOT[n.tone])} aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className={cn("block text-sm", !n.read && "font-semibold")}>{n.title}</span>
                        {n.detail && <span className="block text-xs text-dim">{n.detail}</span>}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-dim">{now ? dayTime(n.at, now) : ""}</span>
                    </>
                  );
                  const row = "flex gap-3 border-b border-line px-4 py-3 last:border-b-0";
                  return (
                    <li key={n.id}>
                      {n.href ? (
                        <Popover.Close
                          render={<Link href={n.href} />}
                          nativeButton={false}
                          onClick={() => !n.read && markRead([n.id])}
                          className={cn(row, "transition-colors hover:bg-raised")}
                        >
                          {body}
                          {!n.read && <span className="sr-only">(unread)</span>}
                        </Popover.Close>
                      ) : (
                        <div className={row}>{body}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="border-t border-line px-4 py-3 text-xs text-dim">
              Email alerts are set in{" "}
              <Popover.Close render={<Link href="/dashboard/settings" />} nativeButton={false} className="text-paper underline underline-offset-4">
                Settings
              </Popover.Close>
              .
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
