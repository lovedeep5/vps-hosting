"use client";

import { ArrowLeft, Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AppGlyph } from "@/components/apps/app-glyph";
import { PageTitle, SIZE } from "@/components/console/parts";
import { StatusTag, type Tone } from "@/components/dashboard/status";
import { LoadError } from "@/components/shell/load-error";
import { Button, buttonVariants } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { longDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { errText, IDLE, templateActions, toast, useAdminApp } from "@/stores";
import type { TemplateStatus, TemplateVersion } from "@vps/types";
import { EmptyRow, SkeletonRows, TableCard, td, th } from "./ui";

export const VERSION: Record<TemplateStatus, [Tone, string]> = {
  draft: ["warn", "Draft"],
  tested: ["info", "Tested"],
  published: ["ok", "Published"],
  retired: ["info", "Retired"],
};

/** One app: what is on sale and every template version. States: loading, not found, error, ready. */
export function AdminAppPage({ id }: { id: string }) {
  const entry = useAdminApp((s) => s.byKey[id] ?? IDLE);
  const load = useAdminApp((s) => s.load);
  useEffect(() => void load(id), [load, id]);

  const back = (
    <Link href="/admin/catalog" className="caps mb-6 inline-flex items-center gap-2 text-dim transition-colors hover:text-paper">
      <ArrowLeft strokeWidth={1.6} className="size-3.5" /> Catalog
    </Link>
  );
  if (entry.status === "error" && !entry.data)
    return (
      <>
        {back}
        {/does not exist/i.test(entry.error ?? "") ? (
          <div className="border border-line p-10">
            <h1 className="text-[28px] tracking-[-.03em]">No such app.</h1>
          </div>
        ) : (
          <LoadError what="this app" message={entry.error} retry={() => load(id)} />
        )}
      </>
    );

  const data = entry.data;
  const app = data?.app;
  // a new version starts from the newest one
  const latest = data?.versions[0];
  return (
    <>
      {back}
      {app ? (
        <PageTitle
          title={app.name}
          sub={`${app.published ? `Version ${app.published} is published` : "Nothing is published"}. ${app.enabled && app.published ? "On sale." : "Not on sale."} Smallest plan ${SIZE[app.minSize]}, ${app.installs} ${app.installs === 1 ? "instance" : "instances"}.`}
          actions={
            latest && (
              <Link href={`/admin/catalog/${id}/new`} className={buttonVariants({ variant: "primary", size: "sm" })}>
                <Plus strokeWidth={1.6} /> New version
              </Link>
            )
          }
        />
      ) : (
        <Skeleton className="mb-8 h-16 w-96 max-w-full" />
      )}
      {app && (
        <div className="mb-6 flex items-center gap-4 border border-line p-5">
          <AppGlyph glyph={app.glyph} color={app.color} size={40} />
          <div className="min-w-0">
            <p className="font-semibold">{app.tagline}</p>
            <p className="text-sm text-dim">
              {app.category}. {app.license.name}: {app.license.commercialHosting === "yes" ? "hosting allowed" : app.license.commercialHosting === "pending" ? "approval pending" : "hosting not allowed"}.
            </p>
          </div>
        </div>
      )}
      <TableCard>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th className={th}>Version</th>
              <th className={th}>Status</th>
              <th className={th}>Saved</th>
              <th className={th}>By</th>
              <th className={`${th} pr-0 text-right`}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {!data ? (
              <SkeletonRows cols={5} rows={3} />
            ) : data.versions.length === 0 ? (
              <EmptyRow cols={5}>No template yet. Add one so this app can be ordered.</EmptyRow>
            ) : (
              data.versions.map((v) => <Row key={v.id} appId={id} v={v} />)
            )}
          </tbody>
        </table>
      </TableCard>
      {data && data.versions.length === 0 && (
        <Link href={`/admin/catalog/${id}/new`} className={cn(buttonVariants({ variant: "primary", size: "sm" }), "mt-4")}>
          <Plus strokeWidth={1.6} /> Write a template
        </Link>
      )}
    </>
  );
}

function Row({ appId, v }: { appId: string; v: TemplateVersion }) {
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<"published" | "retired" | null>(null);
  const [tone, text] = VERSION[v.status];
  const move = async (to: TemplateStatus) => {
    await templateActions.setStatus(appId, v.id, to);
    toast(`Version ${v.number} is ${to}.`);
  };
  const t = v.test;
  const testing = t?.status === "queued" || t?.status === "running";
  const test = () => {
    setBusy(true);
    templateActions
      .test(appId, v.id)
      .catch((e) => toast(errText(e), "bad"))
      .finally(() => setBusy(false));
  };
  // while a test runs the page asks again
  const reload = useAdminApp((s) => s.load);
  useEffect(() => {
    if (!testing) return;
    const timer = setInterval(() => void reload(appId), 5000);
    return () => clearInterval(timer);
  }, [testing, reload, appId]);
  return (
    <tr className="hover:bg-raised">
      <td className={`${td} font-mono`}>{v.number}</td>
      <td className={td}>
        <StatusTag tone={tone} text={text} />
        {t && <TestInfo t={t} />}
      </td>
      <td className={td}>{longDate(v.updatedAt)}</td>
      <td className={cn(td, "text-dim")}>{v.by}</td>
      <td className={`${td} pr-0`}>
        <span className="flex justify-end gap-2">
          <Link href={`/admin/catalog/${appId}/${v.number}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
            {v.status === "draft" ? "Edit" : "View"}
          </Link>
          {v.status !== "retired" && (
            <Button variant="ghost" size="sm" disabled={busy || testing} onClick={test}>
              {testing ? "Testing" : t ? "Test again" : "Run test"}
            </Button>
          )}
          {v.status === "tested" && (
            <Button variant="primary" size="sm" onClick={() => setConfirm("published")}>
              Publish
            </Button>
          )}
          {v.status !== "retired" && (
            <Button variant="ghost" size="sm" onClick={() => setConfirm("retired")}>
              Retire
            </Button>
          )}
        </span>
        <ConfirmDialog
          open={!!confirm}
          onOpenChange={(open) => !open && setConfirm(null)}
          title={confirm === "published" ? `Publish version ${v.number}?` : `Retire version ${v.number}?`}
          confirmText={confirm === "published" ? "Publish" : "Retire"}
          onConfirm={() => move(confirm!)}
        >
          {confirm === "published" ? (
            <p>New orders use this version. The one published now is retired, and existing instances keep the version they have.</p>
          ) : (
            <p>It cannot be brought back. Existing instances keep running.{v.status === "published" ? " The app cannot be ordered until another version is published." : ""}</p>
          )}
        </ConfirmDialog>
      </td>
    </tr>
  );
}

/** What the newest test of a version found, under its status. */
function TestInfo({ t }: { t: NonNullable<TemplateVersion["test"]> }) {
  const r = t.result;
  const step = t.steps.find((s) => s.state === "running");
  return (
    <div className="mt-2 max-w-[340px] text-[13px] leading-snug text-dim">
      {t.simulated && <p className="caps text-warn">Simulated, no server used</p>}
      {(t.status === "queued" || t.status === "running") && <p>{t.note ?? (step ? `${step.label}…` : "Waiting to start.")}</p>}
      {t.status === "failed" && <p className="text-bad">{t.error ?? "The test failed."}</p>}
      {r && (
        <p>
          Passed on {r.size.toUpperCase()}. Answered after {Math.floor(r.secondsToHealthy / 60)} min {r.secondsToHealthy % 60} s. {r.memoryAvailableMb} of {r.memoryTotalMb} MB memory free, {r.swapUsedMb} MB swap used, {r.diskFreeGb} GB disk free.
        </p>
      )}
    </div>
  );
}
