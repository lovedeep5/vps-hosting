"use client";

import { Archive, History } from "lucide-react";
import { useEffect, useState } from "react";
import { StatusTag, type Tone } from "@/components/dashboard/status";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { dayTime, dayTimeInline } from "@/lib/format";
import { errText, IDLE, instanceActions, toast, useBackups } from "@/stores";
import type { Backup, Instance } from "@/types";
import { LoadError } from "@/components/shell/load-error";

const KIND: Record<Backup["kind"], [Tone, string]> = {
  automatic: ["info", "Nightly"],
  manual: ["ok", "Manual"],
  "before-update": ["warn", "Before update"],
  "before-restore": ["warn", "Before restore"],
};
const th = "caps pb-3 pr-4 text-left font-normal whitespace-nowrap text-dim";
const td = "border-t border-line py-3.5 pr-4 whitespace-nowrap";

const size = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`);

export function BackupsTab({ i, now }: { i: Instance; now: number | null }) {
  const entry = useBackups((s) => s.byKey[i.id] ?? IDLE);
  const load = useBackups((s) => s.load);
  const [restoring, setRestoring] = useState<Backup | null>(null);
  const [starting, setStarting] = useState(false);
  useEffect(() => void load(i.id), [load, i.id]);

  const busy = !!i.activeJob;
  const list = entry.data;

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-[17px]">Backups</h2>
          <p className="mt-1 text-sm text-dim">Taken every night at 03:00 and before every update or restore. Kept for 7 days.</p>
        </div>
        <Button
          variant="primary"
          size="sm"
          disabled={busy || starting}
          onClick={async () => {
            setStarting(true);
            try {
              await instanceActions.backup(i.id);
              toast("Backup started. Your app keeps running.", "info");
            } catch (e) {
              toast(errText(e), "bad");
            }
            setStarting(false);
          }}
        >
          <Archive strokeWidth={1.6} /> {i.activeJob?.kind === "backup" ? "Backing up" : "Back up now"}
        </Button>
      </div>

      {entry.status === "error" && !list ? (
        <LoadError what="backups" message={entry.error} retry={() => load(i.id)} />
      ) : list && list.length === 0 ? (
        <div className="border border-line p-10 text-center text-dim">
          No backups yet. The first one runs tonight at 03:00, or start one now.
        </div>
      ) : (
        <div className="relative overflow-x-auto border border-line px-5 pt-4">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className={th}>Taken</th>
                <th className={th}>Size</th>
                <th className={th}>Version</th>
                <th className={th}>Type</th>
                <th className={th}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list
                ? list.map((b) => {
                    const [tone, text] = KIND[b.kind];
                    return (
                      <tr key={b.id} className="hover:bg-raised">
                        <td className={td}>{now ? dayTime(b.at, now) : ""}</td>
                        <td className={`${td} font-mono tabular-nums`}>{size(b.sizeMb)}</td>
                        <td className={`${td} text-dim`}>
                          {i.appName} {b.appVersion}
                        </td>
                        <td className={td}>
                          <StatusTag tone={tone} text={text} />
                        </td>
                        <td className={`${td} pr-0 text-right`}>
                          <Button variant="ghost" size="sm" disabled={busy} onClick={() => setRestoring(b)}>
                            <History strokeWidth={1.6} /> Restore
                          </Button>
                        </td>
                      </tr>
                    );
                  })
                : [0, 1, 2, 3].map((n) => (
                    <tr key={n} aria-hidden>
                      <td colSpan={5} className={td}>
                        <Skeleton className="h-6 w-full" />
                      </td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={!!restoring}
        onOpenChange={(o) => !o && setRestoring(null)}
        title="Restore this backup?"
        confirmText="Restore"
        danger
        onConfirm={async () => {
          await instanceActions.restore(i.id, restoring!.id);
          toast("Restoring. Usually takes a few minutes.", "info");
        }}
      >
        {restoring && (
          <>
            <p>
              {i.name} goes back to how it was {now ? dayTimeInline(restoring.at, now) : ""} ({i.appName} {restoring.appVersion}). Anything
              changed since then is replaced.
            </p>
            <p>We back up the current state first, so you can undo this. The app is offline for a few minutes.</p>
          </>
        )}
      </ConfirmDialog>
    </div>
  );
}
