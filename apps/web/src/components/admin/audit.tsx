"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ADMIN } from "@/components/console/nav";
import { PageTitle } from "@/components/console/parts";
import { LoadError } from "@/components/shell/load-error";
import { dayTime } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { useAudit } from "@/stores";
import type { AuditEntry } from "@vps/types";
import { EmptyRow, FilterTabs, SearchBox, SkeletonRows, TableCard, td, th } from "./ui";

type F = "all" | AuditEntry["actor"]["kind"];

/** Link for an audit target, when it has an admin page. */
export function targetHref(t: AuditEntry["target"]): string | null {
  if (t.type === "user" || t.type === "account") return `${ADMIN}/users/${t.id}`;
  if (t.type === "instance") return `${ADMIN}/instances/${t.id}`;
  if (t.type === "job") return `${ADMIN}/jobs/${t.id}`;
  if (t.type === "pricing") return `${ADMIN}/pricing`;
  if (t.type === "provider") return `${ADMIN}/providers`;
  if (t.type === "app") return `${ADMIN}/catalog`;
  return null;
}

/** Table body shared by the audit page and the user/instance detail pages. */
export function AuditRows({ rows, now, showTarget = true }: { rows: AuditEntry[]; now: number | null; showTarget?: boolean }) {
  return (
    <>
      {rows.map((a) => {
        const href = targetHref(a.target);
        return (
          <tr key={a.id} className="align-top hover:bg-raised">
            <td className={`${td} text-dim`}>{now ? dayTime(a.at, now) : ""}</td>
            <td className={td}>
              <span className={cn("block", a.actor.kind === "staff" && "text-highlight")}>{a.actor.name}</span>
              <span className="block text-xs text-dim">{a.actor.kind === "system" ? "automatic" : a.actor.kind}</span>
            </td>
            <td className={`${td} font-mono text-xs`}>{a.action}</td>
            {showTarget && (
              <td className={td}>
                {href ? (
                  <Link href={href} className="hover:underline">
                    {a.target.label}
                  </Link>
                ) : (
                  a.target.label
                )}
              </td>
            )}
            <td className={`${td} max-w-[360px] whitespace-normal text-dim`}>{a.detail ?? ""}</td>
            <td className={`${td} font-mono text-xs text-dim`}>{a.ip ?? ""}</td>
          </tr>
        );
      })}
    </>
  );
}

export function AuditHead({ showTarget = true }: { showTarget?: boolean }) {
  return (
    <thead>
      <tr>
        <th className={th}>When</th>
        <th className={th}>Who</th>
        <th className={th}>Action</th>
        {showTarget && <th className={th}>Target</th>}
        <th className={th}>Detail</th>
        <th className={th}>IP</th>
      </tr>
    </thead>
  );
}

export function AdminAudit() {
  const list = useAudit((s) => s.data);
  const status = useAudit((s) => s.status);
  const error = useAudit((s) => s.error);
  const load = useAudit((s) => s.load);
  const now = useNow();
  const [f, setF] = useState<F>("all");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(50);
  useEffect(() => void load(), [load]);

  const title = <PageTitle title="Audit log" sub="Every change by customers, staff and the system. Kept for two years; nobody can edit or delete entries." />;
  if (status === "error" && !list)
    return (
      <>
        {title}
        <LoadError what="the audit log" message={error} retry={load} />
      </>
    );

  const needle = q.trim().toLowerCase();
  const shown = list?.filter(
    (a) =>
      (f === "all" || a.actor.kind === f) &&
      (!needle || `${a.action} ${a.actor.name} ${a.actor.email ?? ""} ${a.target.label} ${a.detail ?? ""}`.toLowerCase().includes(needle)),
  );
  const LABEL: Record<F, string> = { all: "All", staff: "Staff", user: "Customers", system: "System" };

  return (
    <>
      {title}
      <TableCard
        toolbar={
          <>
            <FilterTabs
              id="admin-audit"
              value={f}
              onChange={(v) => (setF(v), setLimit(50))}
              tabs={(Object.keys(LABEL) as F[]).map((k) => ({ id: k, label: LABEL[k], count: list?.filter((a) => k === "all" || a.actor.kind === k).length }))}
            />
            <SearchBox value={q} onChange={(v) => (setQ(v), setLimit(50))} placeholder="Action, person, target" />
          </>
        }
      >
        <table className="w-full border-collapse text-sm">
          <AuditHead />
          <tbody>
            {!shown ? (
              <SkeletonRows cols={6} />
            ) : shown.length === 0 ? (
              <EmptyRow cols={6}>{list?.length ? "Nothing matches." : "Nothing logged yet."}</EmptyRow>
            ) : (
              <AuditRows rows={shown.slice(0, limit)} now={now} />
            )}
          </tbody>
        </table>
        {shown && shown.length > limit && (
          <div className="border-t border-line py-3 text-center">
            <button type="button" onClick={() => setLimit(limit + 50)} className="caps text-dim hover:text-paper">
              Show more ({shown.length - limit} left)
            </button>
          </div>
        )}
      </TableCard>
    </>
  );
}
