"use client";

import { Archive, Download, History } from "lucide-react";
import { useEffect, useState } from "react";
import { StatusTag, type Tone } from "@/components/dashboard/status";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { dayTime, dayTimeInline, duration } from "@/lib/format";
import { cn } from "@/lib/utils";
import { inputClass, Switch } from "@/components/ui/field";
import { errText, IDLE, instanceActions, ORDERS_ONLY, toast, useBackups, useBackupSchedule, useSettings } from "@/stores";
import type { Backup, BackupSchedule, Instance } from "@vps/types";
import { LoadError } from "@/components/shell/load-error";

const KIND: Record<Backup["kind"], [Tone, string]> = {
  automatic: ["info", "Daily"],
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
  const ready = useBackupSchedule((s) => s.byKey[i.id]?.data?.storageReady);

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-[17px]">Backups</h2>
          <p className="mt-1 text-sm text-dim">One backup a day, kept for as long as you choose. Stored off the server, included in your plan.</p>
        </div>
        <Button
          variant="primary"
          size="sm"
          disabled={busy || starting || ready === false}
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

      <Schedule i={i} />

      {entry.status === "error" && !list ? (
        <LoadError what="backups" message={entry.error} retry={() => load(i.id)} />
      ) : list && list.length === 0 ? (
        <div className="border border-line p-10 text-center text-dim">
          {ready === false ? "Backups are not set up yet. They start as soon as we connect the storage." : "No backups yet. The first one runs at your backup hour, or start one now."}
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
                        <td className={`${td} font-mono tabular-nums`}>{b.status === "done" ? size(b.sizeMb) : "-"}</td>
                        <td className={`${td} text-dim`}>
                          {i.appName} {b.appVersion}
                        </td>
                        <td className={td}>
                          {b.status === "done" ? <StatusTag tone={tone} text={text} /> : b.status === "failed" ? <StatusTag tone="bad" text="Failed" /> : <StatusTag tone="info" text="Running" />}
                          {b.error && <span className="ml-3 whitespace-normal text-dim">{b.error}</span>}
                        </td>
                        <td className={`${td} pr-0 text-right`}>
                          {b.status === "done" && (
                            <span className="inline-flex gap-2">
                              {!ORDERS_ONLY && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  aria-label={`Download backup from ${now ? dayTimeInline(b.at, now) : b.at}`}
                                  onClick={() =>
                                    instanceActions.downloadBackup(i.id, b.id).then(
                                      () => toast(`Downloading ${size(b.sizeMb)} archive (.tar.gz). The link works for 15 minutes.`, "info"),
                                      (e) => toast(errText(e), "bad"),
                                    )
                                  }
                                >
                                  <Download strokeWidth={1.6} /> Download
                                </Button>
                              )}
                              <Button variant="ghost" size="sm" disabled={busy || i.status === "suspended"} onClick={() => setRestoring(b)}>
                                <History strokeWidth={1.6} /> Restore
                              </Button>
                            </span>
                          )}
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
              {i.name} goes back to how it was {now ? dayTimeInline(restoring.at, now) : ""}.
            </p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 border-y border-line py-3 text-sm">
              <dt className="text-dim">Replaced</dt>
              <dd>Database and uploaded files{now ? `, losing ${duration(restoring.at, now)} of changes` : ""}</dd>
              <dt className="text-dim">Version</dt>
              <dd className={cn(restoring.appVersion !== i.appVersion && "text-warn")}>
                {restoring.appVersion === i.appVersion ? `Stays ${i.appName} ${i.appVersion}` : `${i.appName} ${i.appVersion} goes back to ${restoring.appVersion}`}
              </dd>
              <dt className="text-dim">Kept</dt>
              <dd>Environment variables, domains, size and other backups</dd>
            </dl>
            <p>We back up the current state first, so you can undo this. The app is offline for a few minutes.</p>
          </>
        )}
      </ConfirmDialog>
    </div>
  );
}

const HOURS = Array.from({ length: 24 }, (_, h) => h);

/** Nightly time and retention. Saved separately from the list. */
function Schedule({ i }: { i: Instance }) {
  const entry = useBackupSchedule((s) => s.byKey[i.id] ?? IDLE);
  const load = useBackupSchedule((s) => s.load);
  const tz = useSettings((s) => s.data?.timezone);
  const loadSettings = useSettings((s) => s.load);
  const [draft, setDraft] = useState<BackupSchedule | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    load(i.id);
    loadSettings();
  }, [load, loadSettings, i.id]);

  if (!entry.data) return entry.status === "error" ? null : <Skeleton className="mb-5 h-16 w-full" />;
  const v = draft ?? entry.data;
  const dirty = !!draft && (draft.enabled !== entry.data.enabled || draft.hour !== entry.data.hour || draft.keepDays !== entry.data.keepDays);
  const select = cn(inputClass, "h-9 w-auto bg-ink px-2 font-mono text-sm");

  return (
    <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-3 border border-line px-5 py-4 text-sm">
      <span className="label">Schedule</span>
      <label className="flex items-center gap-2">
        <Switch label="Daily backups" checked={v.enabled} onChange={(enabled) => setDraft({ ...v, enabled })} />
        {v.enabled ? "Every day at" : "Daily backups are off"}
      </label>
      <label className={cn("flex items-center gap-2", !v.enabled && "hidden")}>
        <select aria-label="Backup hour" className={select} value={v.hour} onChange={(e) => setDraft({ ...v, hour: Number(e.target.value) })}>
          {HOURS.map((h) => (
            <option key={h} value={h}>
              {String(h).padStart(2, "0")}:00
            </option>
          ))}
        </select>
      </label>
      <span className={cn("text-dim", !v.enabled && "hidden")}>{tz ? tz.replace("_", " ") : "your time zone"}</span>
      <label className="flex items-center gap-2">
        keep for
        <select
          aria-label="Keep backups for"
          className={select}
          value={v.keepDays}
          onChange={(e) => setDraft({ ...v, keepDays: Number(e.target.value) })}
        >
          {Array.from({ length: 30 }, (_, n) => n + 1).map((n) => (
            <option key={n} value={n}>
              {n} {n === 1 ? "day" : "days"}
            </option>
          ))}
        </select>
      </label>
      {v.keepDays > 7 && <span className="text-dim">Stored in backup storage, not on your server&apos;s disk.</span>}
      {dirty && (
        <span className="ml-auto flex gap-2">
          <Button variant="ghost" size="sm" onClick={() => setDraft(null)}>
            Discard
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={saving}
            onClick={() => {
              setSaving(true);
              instanceActions
                .saveSchedule(i.id, draft!)
                .then(() => (setDraft(null), toast("Backup schedule saved.")), (e) => toast(errText(e), "bad"))
                .finally(() => setSaving(false));
            }}
          >
            Save
          </Button>
        </span>
      )}
    </div>
  );
}
