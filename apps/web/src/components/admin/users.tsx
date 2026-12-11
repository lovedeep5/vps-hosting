"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ADMIN } from "@/components/console/nav";
import { PageTitle } from "@/components/console/parts";
import { StatusTag, type Tone } from "@/components/dashboard/status";
import { LoadError } from "@/components/shell/load-error";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { duration, longDate, money } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { adminActions, errText, toast, useAdminUsers } from "@/stores";
import type { AdminUser } from "@vps/types";
import { EmptyRow, FilterTabs, SearchBox, SkeletonRows, TableCard, td, th } from "./ui";

type F = "all" | AdminUser["status"];
const STATUS: Record<AdminUser["status"], [Tone, string]> = {
  active: ["ok", "Active"],
  trial: ["info", "Trial"],
  past_due: ["warn", "Past due"],
  suspended: ["bad", "Suspended"],
};

export function AdminUsers() {
  const users = useAdminUsers((s) => s.data);
  const status = useAdminUsers((s) => s.status);
  const error = useAdminUsers((s) => s.error);
  const load = useAdminUsers((s) => s.load);
  const setSuspended = useAdminUsers((s) => s.setSuspended);
  const now = useNow();
  const [f, setF] = useState<F>("all");
  const [q, setQ] = useState("");
  const [target, setTarget] = useState<AdminUser | null>(null);
  useEffect(() => void load(), [load]);

  const title = <PageTitle title="Users" sub={users ? `${users.length} accounts, ${money(users.reduce((s, u) => s + u.mrr, 0))} MRR.` : " "} />;
  if (status === "error" && !users)
    return (
      <>
        {title}
        <LoadError what="users" message={error} retry={load} />
      </>
    );

  const needle = q.trim().toLowerCase();
  const count = (s: F) => users?.filter((u) => s === "all" || u.status === s).length;
  const shown = users?.filter((u) => (f === "all" || u.status === f) && (!needle || `${u.name} ${u.email} ${u.country}`.toLowerCase().includes(needle)));
  const suspending = target && target.status !== "suspended";

  return (
    <>
      {title}
      <TableCard
        toolbar={
          <>
            <FilterTabs
              id="admin-users"
              value={f}
              onChange={setF}
              tabs={(["all", "active", "trial", "past_due", "suspended"] as F[]).map((s) => ({
                id: s,
                label: s === "all" ? "All" : STATUS[s as AdminUser["status"]][1],
                count: count(s),
              }))}
            />
            <SearchBox value={q} onChange={setQ} placeholder="Name, email or country" />
          </>
        }
      >
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th className={th}>User</th>
              <th className={th}>Country</th>
              <th className={th}>Joined</th>
              <th className={th}>Last seen</th>
              <th className={`${th} text-right`}>Instances</th>
              <th className={`${th} text-right`}>MRR</th>
              <th className={th}>Status</th>
              <th className={th}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {!shown ? (
              <SkeletonRows cols={8} />
            ) : shown.length === 0 ? (
              <EmptyRow cols={8}>{users?.length ? "No users match." : "No users yet."}</EmptyRow>
            ) : (
              shown.map((u) => {
                const [tone, text] = STATUS[u.status];
                return (
                  <tr key={u.id} className="hover:bg-raised">
                    <td className={td}>
                      <Link href={`${ADMIN}/users/${u.id}`} className="block font-semibold hover:underline">
                        {u.name}
                      </Link>
                      <span className="block text-xs text-dim">{u.email}</span>
                    </td>
                    <td className={td}>{u.country}</td>
                    <td className={`${td} text-dim`}>{longDate(u.createdAt)}</td>
                    <td className={`${td} text-dim`}>{now ? `${duration(u.lastSeenAt, now)} ago` : ""}</td>
                    <td className={`${td} text-right font-mono`}>{u.instances}</td>
                    <td className={`${td} text-right font-mono`}>{money(u.mrr)}</td>
                    <td className={td}>
                      <StatusTag tone={tone} text={text} />
                    </td>
                    <td className={`${td} pr-0 text-right`}>
                      <span className="inline-flex gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            adminActions.viewAs(u.id).then(
                              () => toast(`Read-only view as ${u.email} starts here once auth is live. Logged in the audit log.`, "info"),
                              (e) => toast(errText(e), "bad"),
                            )
                          }
                        >
                          View as
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className={u.status === "suspended" ? undefined : "hover:border-bad hover:text-bad"}
                          onClick={() => setTarget(u)}
                        >
                          {u.status === "suspended" ? "Unsuspend" : "Suspend"}
                        </Button>
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </TableCard>

      <ConfirmDialog
        open={!!target}
        onOpenChange={(o) => !o && setTarget(null)}
        title={suspending ? `Suspend ${target?.name}?` : `Unsuspend ${target?.name}?`}
        confirmText={suspending ? "Suspend" : "Unsuspend"}
        danger={!!suspending}
        onConfirm={async () => {
          try {
            await setSuspended(target!.id, !!suspending);
            toast(suspending ? `${target!.name} suspended.` : `${target!.name} is active again.`);
          } catch (e) {
            throw new Error(errText(e));
          }
        }}
      >
        {suspending ? (
          <p>Their {target?.instances} instances stop serving and they cannot sign in. Data and backups are kept. They get an email with the reason.</p>
        ) : (
          <p>Their instances start again and they can sign in.</p>
        )}
      </ConfirmDialog>
    </>
  );
}
