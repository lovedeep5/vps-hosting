"use client";

import { useEffect, useState } from "react";
import { PageTitle } from "@/components/console/parts";
import { StatusTag } from "@/components/dashboard/status";
import { LoadError } from "@/components/shell/load-error";
import { Button } from "@/components/ui/button";
import { PasswordField, Field } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { dayTime } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { errText, toast, useAdminBackups } from "@/stores";
import type { BackupStorage, BackupStorageInput } from "@vps/types";
import { td, th } from "./ui";

const size = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`);

/** Where backups are stored (any S3-compatible storage, such as Cloudflare R2 or AWS S3) and what was backed up lately. */
export function AdminBackups() {
  const data = useAdminBackups((s) => s.data);
  const status = useAdminBackups((s) => s.status);
  const error = useAdminBackups((s) => s.error);
  const load = useAdminBackups((s) => s.load);
  const now = useNow();
  useEffect(() => void load(), [load]);

  const title = <PageTitle title="Backups" sub="Where customer backups are kept, and the latest ones. We pay for this storage; backups are included in every plan." />;
  if (status === "error" && !data)
    return (
      <>
        {title}
        <LoadError what="backups" message={error} retry={load} />
      </>
    );
  if (!data)
    return (
      <>
        {title}
        <div className="grid gap-6" aria-label="Loading">
          <Skeleton className="h-96 w-full max-w-[720px]" />
          <Skeleton className="h-64 w-full" />
        </div>
      </>
    );
  return (
    <>
      {title}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <Storage key={JSON.stringify(data.storage)} initial={data.storage} />
        <section className="border border-line" aria-label="Recent backups">
          <p className="label flex justify-between border-b border-line px-6 py-4">
            <span>Recent backups</span>
            <span>{size(data.totalMb)} stored</span>
          </p>
          {data.recent.length === 0 ? (
            <p className="p-10 text-center text-dim">No backups yet. They start once storage is set and an app has been running.</p>
          ) : (
            <div className="overflow-x-auto px-6 pt-4">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr>
                    <th className={th}>Instance</th>
                    <th className={th}>Taken</th>
                    <th className={th}>Size</th>
                    <th className={th}>Type</th>
                    <th className={th}>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recent.map((b) => (
                    <tr key={b.id} className="hover:bg-raised">
                      <td className={td}>{b.instanceName}</td>
                      <td className={td}>{now ? dayTime(b.at, now) : ""}</td>
                      <td className={`${td} font-mono tabular-nums`}>{b.status === "done" ? size(b.sizeMb) : "-"}</td>
                      <td className={`${td} text-dim`}>{b.kind === "manual" ? "Manual" : b.kind === "before-restore" ? "Before restore" : "Daily"}</td>
                      <td className={cn(td, "whitespace-normal")}>
                        <StatusTag tone={b.status === "done" ? "ok" : b.status === "failed" ? "bad" : "info"} text={b.status === "done" ? "Done" : b.status === "failed" ? "Failed" : "Running"} />
                        {b.error && <span className="ml-3 text-dim">{b.error}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </>
  );
}

function Storage({ initial }: { initial: BackupStorage }) {
  const save = useAdminBackups((s) => s.save);
  const test = useAdminBackups((s) => s.test);
  const [f, setF] = useState<BackupStorageInput>({ endpoint: initial.endpoint, region: initial.region, bucket: initial.bucket, accessKeyId: initial.accessKeyId, folder: initial.folder, secretKey: "" });
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const set = (p: Partial<BackupStorageInput>) => (setF({ ...f, ...p }), setResult(null));
  const body = (): BackupStorageInput => ({ ...f, secretKey: f.secretKey || undefined });
  const dirty = JSON.stringify({ ...f, secretKey: "" }) !== JSON.stringify({ endpoint: initial.endpoint, region: initial.region, bucket: initial.bucket, accessKeyId: initial.accessKeyId, folder: initial.folder, secretKey: "" }) || !!f.secretKey;
  const complete = !!f.bucket.trim() && !!f.accessKeyId.trim() && (!!f.secretKey || initial.secretKeySet);

  return (
    <section className="max-w-[720px] border border-line" aria-label="Backup storage">
      <p className="label flex items-center justify-between border-b border-line px-6 py-4">
        <span>Storage</span>
        <StatusTag tone={initial.configured ? "ok" : "warn"} text={initial.configured ? "Set" : "Not set"} />
      </p>
      <div className="grid gap-5 p-6">
        {!initial.configured && <p className="text-sm text-dim">Backups do not run until storage is set. Customers see &ldquo;Backups are not set up yet&rdquo;.</p>}
        <Field label="Endpoint" value={f.endpoint} onChange={(e) => set({ endpoint: e.target.value })} placeholder="https://<account>.r2.cloudflarestorage.com" hint="Leave empty for AWS S3. For R2 or any other S3-compatible storage, paste its S3 address." />
        <div className="grid grid-cols-2 gap-5 max-[600px]:grid-cols-1">
          <Field label="Bucket" value={f.bucket} onChange={(e) => set({ bucket: e.target.value })} placeholder="vps-backups" />
          <Field label="Region" value={f.region} onChange={(e) => set({ region: e.target.value })} placeholder="auto" hint="R2 uses auto. AWS needs the bucket's region, such as eu-west-1." />
        </div>
        <Field label="Folder" value={f.folder} onChange={(e) => set({ folder: e.target.value })} placeholder="vps-backups" hint="Each instance gets its own folder inside this one." />
        <Field label="Access key id" value={f.accessKeyId} onChange={(e) => set({ accessKeyId: e.target.value })} autoComplete="off" />
        <PasswordField
          label="Secret key"
          value={f.secretKey ?? ""}
          onChange={(e) => set({ secretKey: e.target.value })}
          autoComplete="new-password"
          placeholder={initial.secretKeySet ? "Saved. Type to replace it." : ""}
          hint="Kept encrypted. It is never shown again."
        />
        {result && (
          <p role="status" className={cn("border px-4 py-3 text-sm", result.ok ? "border-ok text-ok" : "border-bad text-bad")}>
            {result.message}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-3 border-t border-line p-6">
        <Button
          variant="ghost"
          size="sm"
          disabled={!!busy || !complete}
          onClick={async () => {
            setBusy("test");
            try {
              setResult(await test(body()));
            } catch (e) {
              setResult({ ok: false, message: errText(e) });
            } finally {
              setBusy(null);
            }
          }}
        >
          {busy === "test" ? "Testing" : "Test connection"}
        </Button>
        <Button
          variant="primary"
          size="sm"
          disabled={!!busy || !complete || !dirty}
          onClick={async () => {
            setBusy("save");
            try {
              await save(body());
              toast("Backup storage saved.");
            } catch (e) {
              setResult({ ok: false, message: errText(e) });
            } finally {
              setBusy(null);
            }
          }}
        >
          {busy === "save" ? "Saving" : "Save storage"}
        </Button>
      </div>
    </section>
  );
}
