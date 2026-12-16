"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AppGlyph } from "@/components/apps/app-glyph";
import { PageTitle, SIZE } from "@/components/console/parts";
import { StatusTag, type Tone } from "@/components/dashboard/status";
import { LoadError } from "@/components/shell/load-error";
import { buttonVariants } from "@/components/ui/button";
import { Switch } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { errText, toast, useAdminApps } from "@/stores";
import type { CommercialHosting } from "@vps/types";
import { EmptyRow, SkeletonRows, TableCard, td, th } from "./ui";

const LICENSE: Record<CommercialHosting, [Tone, string]> = {
  yes: ["ok", "Hosting allowed"],
  pending: ["warn", "Approval pending"],
  no: ["bad", "Not allowed"],
};

export function AdminCatalog() {
  const apps = useAdminApps((s) => s.data);
  const status = useAdminApps((s) => s.status);
  const error = useAdminApps((s) => s.error);
  const load = useAdminApps((s) => s.load);
  const setEnabled = useAdminApps((s) => s.setEnabled);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => void load(), [load]);

  const title = (
    <PageTitle
      title="Catalog"
      sub={
        apps
          ? `${apps.filter((a) => a.enabled && a.published).length} of ${apps.length} apps on sale. An app needs a published template and a license that allows commercial hosting.`
          : " "
      }
      actions={
        <Link href="/admin/catalog/new" className={buttonVariants({ variant: "primary", size: "sm" })}>
          <Plus strokeWidth={1.6} /> New app
        </Link>
      }
    />
  );
  if (status === "error" && !apps)
    return (
      <>
        {title}
        <LoadError what="the catalog" message={error} retry={load} />
      </>
    );

  const toggle = async (id: string, name: string, on: boolean) => {
    setBusy(id);
    try {
      await setEnabled(id, on);
      toast(on ? `${name} is on sale.` : `${name} is hidden from new orders. Running instances are not affected.`);
    } catch (e) {
      toast(errText(e), "bad");
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      {title}
      <TableCard>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th className={th}>App</th>
              <th className={th}>Version</th>
              <th className={th}>Template</th>
              <th className={th}>Smallest size</th>
              <th className={th}>License</th>
              <th className={`${th} text-right`}>Installs</th>
              <th className={`${th} text-right`}>On sale</th>
            </tr>
          </thead>
          <tbody>
            {!apps ? (
              <SkeletonRows cols={7} />
            ) : apps.length === 0 ? (
              <EmptyRow cols={7}>No apps yet.</EmptyRow>
            ) : (
              apps.map((a) => {
                const [tone, text] = LICENSE[a.license.commercialHosting];
                const allowed = a.license.commercialHosting === "yes" && !!a.published;
                return (
                  <tr key={a.id} className="hover:bg-raised">
                    <td className={td}>
                      <span className="flex items-center gap-3">
                        <AppGlyph glyph={a.glyph} color={a.color} size={32} />
                        <Link href={`/admin/catalog/${a.id}`} className="group">
                          <span className="block font-semibold group-hover:underline">{a.name}</span>
                          <span className="block text-xs text-dim">{a.category}</span>
                        </Link>
                      </span>
                    </td>
                    <td className={`${td} font-mono text-xs`}>{a.version}</td>
                    <td className={cn(td, !a.published && "text-dim")}>{a.published ? `v${a.published} published` : a.versions ? "Draft only" : "None"}</td>
                    <td className={td}>{SIZE[a.minSize]}</td>
                    <td className={td}>
                      <span className="flex items-center gap-3">
                        <StatusTag tone={tone} text={text} />
                        <a
                          href={a.license.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs text-dim underline-offset-4 hover:text-paper hover:underline"
                        >
                          {a.license.name}
                        </a>
                      </span>
                    </td>
                    <td className={`${td} text-right font-mono`}>{a.installs}</td>
                    <td className={`${td} text-right`}>
                      <span className="inline-flex items-center gap-3">
                        {!allowed && (
                          <span className="text-xs text-dim">{a.license.commercialHosting === "pending" ? "Waiting on approval" : a.license.commercialHosting === "no" ? "License blocks it" : "No template"}</span>
                        )}
                        <Switch
                          label={`${a.name} on sale`}
                          checked={a.enabled && allowed}
                          disabled={!allowed || busy === a.id}
                          onChange={(on) => toggle(a.id, a.name, on)}
                        />
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </TableCard>
    </>
  );
}
