"use client";

import { ArrowLeft, Check, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ADMIN } from "@/components/console/nav";
import { PanelHead, SIZE } from "@/components/console/parts";
import { StatusTag, type Tone } from "@/components/dashboard/status";
import { LoadError } from "@/components/shell/load-error";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { dayTime, duration, longDate, money } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { adminActions, errText, IDLE, toast, useAdminInstance, useAdminJob, useAdminJobs, useAdminUser, useAdminUsers, type Entry } from "@/stores";
import type { AdminInstance, AdminJob, AdminUser } from "@vps/types";
import { AuditHead, AuditRows } from "./audit";
import { td, th } from "./ui";

// ---- shared ------------------------------------------------------------------------

const USER: Record<AdminUser["status"], [Tone, string]> = {
  active: ["ok", "Active"],
  trial: ["info", "Trial"],
  past_due: ["warn", "Past due"],
  suspended: ["bad", "Suspended"],
};
const JOB: Record<AdminJob["status"], [Tone, string, boolean?]> = {
  queued: ["info", "Queued"],
  running: ["info", "Running", true],
  done: ["ok", "Done"],
  failed: ["bad", "Failed"],
};

export function instanceTag(i: AdminInstance): [Tone, string] {
  if (i.status === "running") return i.health === "down" ? ["bad", "Down"] : ["ok", "Running"];
  if (i.status === "failed") return ["bad", "Failed"];
  if (i.status === "suspended") return ["warn", "Suspended"];
  return ["info", "Setting up"];
}

/** Back link + the loading / not found / error states every detail page shares. */
function Frame<T>({
  entry,
  back,
  backLabel,
  what,
  retry,
  children,
}: {
  entry: Entry<T>;
  back: string;
  backLabel: string;
  what: string;
  retry: () => void;
  children: (d: T) => React.ReactNode;
}) {
  const link = (
    <Link href={back} className="caps mb-6 inline-flex items-center gap-2 text-dim transition-colors hover:text-paper">
      <ArrowLeft strokeWidth={1.6} className="size-3.5" /> {backLabel}
    </Link>
  );
  if (entry.status === "error" && !entry.data)
    return (
      <>
        {link}
        {/does not exist/i.test(entry.error ?? "") ? (
          <div className="border border-line p-10">
            <h1 className="text-[28px] tracking-[-.03em]">No such {what}.</h1>
            <p className="mt-2 text-dim">It may have been deleted, or the link is wrong.</p>
          </div>
        ) : (
          <LoadError what={`this ${what}`} message={entry.error} retry={retry} />
        )}
      </>
    );
  if (!entry.data)
    return (
      <>
        {link}
        <div className="grid gap-4" aria-label="Loading">
          <Skeleton className="h-9 w-72" />
          <Skeleton className="h-5 w-96 max-w-full" />
          <Skeleton className="mt-6 h-28 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </>
    );
  return (
    <>
      {link}
      {children(entry.data)}
    </>
  );
}

function Facts({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-4 border-t border-l border-line max-[1100px]:grid-cols-2 max-[560px]:grid-cols-1">
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0 border-r border-b border-line p-4">
          <dt className="label">{k}</dt>
          <dd className="mt-2 truncate text-sm">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Panel({ title, extra, children }: { title: string; extra?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mt-6 border border-line p-5">
      <PanelHead title={title} extra={extra} />
      <div className="relative overflow-x-auto" role="region" aria-label={title} tabIndex={0}>
        {children}
      </div>
    </section>
  );
}

function JobRows({ jobs, now }: { jobs: AdminJob[]; now: number | null }) {
  return (
    <table className="w-full border-collapse text-sm">
      <thead>
        <tr>
          <th className={th}>Job</th>
          <th className={th}>Started</th>
          <th className={th}>Tries</th>
          <th className={th}>Status</th>
        </tr>
      </thead>
      <tbody>
        {jobs.length === 0 ? (
          <tr>
            <td colSpan={4} className={cn(td, "py-6 text-center text-dim")}>
              No jobs.
            </td>
          </tr>
        ) : (
          jobs.map((j) => {
            const [tone, text, pulse] = JOB[j.status];
            return (
              <tr key={j.id} className="hover:bg-raised">
                <td className={td}>
                  <Link href={`${ADMIN}/jobs/${j.id}`} className="font-semibold hover:underline">
                    {j.kind}
                  </Link>{" "}
                  <span className="font-mono text-xs text-dim">{j.id}</span>
                </td>
                <td className={`${td} text-dim`}>{now ? dayTime(j.createdAt, now) : ""}</td>
                <td className={`${td} font-mono text-xs`}>
                  {j.attempts}/{j.maxAttempts}
                </td>
                <td className={td}>
                  <StatusTag tone={tone} text={text} pulse={pulse} />
                </td>
              </tr>
            );
          })
        )}
      </tbody>
    </table>
  );
}

// ---- user ------------------------------------------------------------------------------

export function AdminUserPage({ id }: { id: string }) {
  const entry = useAdminUser((s) => s.byKey[id] ?? IDLE);
  const load = useAdminUser((s) => s.load);
  const setSuspended = useAdminUsers((s) => s.setSuspended);
  const now = useNow();
  const [confirm, setConfirm] = useState(false);
  useEffect(() => void load(id), [load, id]);

  return (
    <Frame entry={entry} back={`${ADMIN}/users`} backLabel="Users" what="user" retry={() => load(id)}>
      {({ user: u, instances, invoices, audit, sessions }) => {
        const [tone, text] = USER[u.status];
        const suspending = u.status !== "suspended";
        return (
          <>
            <div className="mb-8 flex flex-wrap items-end justify-between gap-5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-4">
                  <h1 className="text-[32px] tracking-[-.035em]">{u.name}</h1>
                  <StatusTag tone={tone} text={text} />
                </div>
                <p className="mt-1.5 text-dim">
                  {u.email} · {u.country}
                </p>
              </div>
              <div className="flex flex-wrap gap-2.5">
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
                <Button variant="ghost" size="sm" className={suspending ? "hover:border-bad hover:text-bad" : undefined} onClick={() => setConfirm(true)}>
                  {suspending ? "Suspend" : "Unsuspend"}
                </Button>
              </div>
            </div>

            <Facts
              items={[
                [
                  "Monthly revenue",
                  <span key="m" className="font-mono">
                    {money(u.mrr)}
                  </span>,
                ],
                [
                  "Instances",
                  <span key="i" className="font-mono">
                    {u.instances}
                  </span>,
                ],
                ["Joined", longDate(u.createdAt)],
                ["Last seen", now ? `${duration(u.lastSeenAt, now)} ago` : ""],
              ]}
            />

            <Panel title="Instances">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr>
                    <th className={th}>Instance</th>
                    <th className={th}>App</th>
                    <th className={th}>Size</th>
                    <th className={th}>Region</th>
                    <th className={`${th} text-right`}>Per month</th>
                    <th className={th}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {instances.length === 0 ? (
                    <tr>
                      <td colSpan={6} className={cn(td, "py-6 text-center text-dim")}>
                        No instances.
                      </td>
                    </tr>
                  ) : (
                    instances.map((i) => {
                      const [t2, x2] = instanceTag(i);
                      return (
                        <tr key={i.id} className="hover:bg-raised">
                          <td className={td}>
                            <Link href={`${ADMIN}/instances/${i.id}`} className="font-semibold hover:underline">
                              {i.name}
                            </Link>
                          </td>
                          <td className={td}>
                            {i.appName} <span className="text-dim">{i.appVersion}</span>
                          </td>
                          <td className={td}>{SIZE[i.size]}</td>
                          <td className={`${td} font-mono text-xs`}>{i.region}</td>
                          <td className={`${td} text-right font-mono`}>{money(i.monthlyPrice)}</td>
                          <td className={td}>
                            <StatusTag tone={t2} text={x2} />
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </Panel>

            <div className="grid grid-cols-2 gap-x-6 max-[1100px]:grid-cols-1">
              <Panel title="Invoices">
                <table className="w-full border-collapse text-sm">
                  <tbody>
                    {invoices.length === 0 ? (
                      <tr>
                        <td className={cn(td, "py-6 text-center text-dim")}>No invoices yet.</td>
                      </tr>
                    ) : (
                      invoices.map((inv) => (
                        <tr key={inv.id}>
                          <td className={`${td} font-mono text-xs`}>{inv.number}</td>
                          <td className={`${td} text-dim`}>{longDate(inv.issuedAt)}</td>
                          <td className={`${td} text-right font-mono`}>{money(inv.amount)}</td>
                          <td className={`${td} pr-0 text-right`}>
                            <StatusTag
                              tone={inv.status === "paid" ? "ok" : inv.status === "failed" ? "bad" : "warn"}
                              text={inv.status === "open" ? "Due" : inv.status}
                            />
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </Panel>
              <Panel title="Signed-in devices">
                <table className="w-full border-collapse text-sm">
                  <tbody>
                    {sessions.map((s) => (
                      <tr key={s.device}>
                        <td className={td}>{s.device}</td>
                        <td className={`${td} text-dim`}>{s.location}</td>
                        <td className={`${td} pr-0 text-right text-dim`}>{now ? `${duration(s.lastActiveAt, now)} ago` : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Panel>
            </div>

            <Panel
              title="Activity"
              extra={
                <Link href={`${ADMIN}/audit`} className="caps text-dim hover:text-paper">
                  Full audit log
                </Link>
              }
            >
              <table className="w-full border-collapse text-sm">
                <AuditHead />
                <tbody>
                  {audit.length === 0 ? (
                    <tr>
                      <td colSpan={6} className={cn(td, "py-6 text-center text-dim")}>
                        Nothing logged.
                      </td>
                    </tr>
                  ) : (
                    <AuditRows rows={audit} now={now} />
                  )}
                </tbody>
              </table>
            </Panel>

            <ConfirmDialog
              open={confirm}
              onOpenChange={setConfirm}
              title={suspending ? `Suspend ${u.name}?` : `Unsuspend ${u.name}?`}
              confirmText={suspending ? "Suspend" : "Unsuspend"}
              danger={suspending}
              onConfirm={async () => {
                await setSuspended(u.id, suspending);
                await load(u.id);
                toast(suspending ? `${u.name} suspended.` : `${u.name} is active again.`);
              }}
            >
              {suspending ? (
                <p>Their {u.instances} instances stop serving and they cannot sign in. Data and backups are kept. They get an email with the reason.</p>
              ) : (
                <p>Their instances start again and they can sign in.</p>
              )}
            </ConfirmDialog>
          </>
        );
      }}
    </Frame>
  );
}

// ---- instance ---------------------------------------------------------------------------

export function AdminInstancePage({ id }: { id: string }) {
  const entry = useAdminInstance((s) => s.byKey[id] ?? IDLE);
  const load = useAdminInstance((s) => s.load);
  const now = useNow();
  const [ask, setAsk] = useState<"suspend" | "unsuspend" | "reboot" | null>(null);
  useEffect(() => void load(id), [load, id]);

  return (
    <Frame entry={entry} back={`${ADMIN}/instances`} backLabel="Instances" what="instance" retry={() => load(id)}>
      {({ instance: i, owner, provider, jobs, audit, backups }) => {
        const [tone, text] = instanceTag(i);
        const stale = !!now && i.status === "running" && now - Date.parse(i.agentSeenAt) > 5 * 60_000;
        const margin = i.monthlyPrice ? Math.round(((i.monthlyPrice - provider.cost) / i.monthlyPrice) * 100) : 0;
        return (
          <>
            <div className="mb-8 flex flex-wrap items-end justify-between gap-5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-4">
                  <h1 className="text-[32px] tracking-[-.035em]">{i.name}</h1>
                  <StatusTag tone={tone} text={text} />
                </div>
                <p className="mt-1.5 text-dim">
                  {i.appName} {i.appVersion} for{" "}
                  <Link href={`${ADMIN}/users/${owner.id}`} className="text-paper underline underline-offset-4">
                    {owner.email}
                  </Link>
                </p>
              </div>
              <div className="flex flex-wrap gap-2.5">
                <Button variant="ghost" size="sm" disabled={i.status === "suspended"} onClick={() => setAsk("reboot")}>
                  Reboot server
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setAsk(i.status === "suspended" ? "unsuspend" : "suspend")}>
                  {i.status === "suspended" ? "Unsuspend" : "Suspend"}
                </Button>
              </div>
            </div>

            <Facts
              items={[
                ["Provider", `${provider.name}, ${provider.sku}`],
                [
                  "Server",
                  <span key="s" className="font-mono">
                    {i.serverId}
                  </span>,
                ],
                [
                  "IPv4",
                  <span key="ip" className="font-mono">
                    {i.ipv4}
                  </span>,
                ],
                [
                  "Region",
                  <span key="r" className="font-mono">
                    {i.region}
                  </span>,
                ],
                ["Size", SIZE[i.size]],
                ["Price / cost", <span key="p" className="font-mono">{`${money(i.monthlyPrice)} / ${money(provider.cost)} (${margin}%)`}</span>],
                [
                  "Agent",
                  <span key="a" className={cn("font-mono", i.agentVersion !== "0.9.4" && "text-warn")}>
                    {i.agentVersion}
                    {i.agentVersion !== "0.9.4" && " (outdated)"}
                  </span>,
                ],
                [
                  "Heartbeat",
                  <span key="h" className={cn(stale && "text-bad")}>
                    {now ? `${duration(i.agentSeenAt, now)} ago` : ""}
                  </span>,
                ],
              ]}
            />

            <div className="grid grid-cols-[1.4fr_1fr] gap-x-6 max-[1100px]:grid-cols-1">
              <Panel title="Jobs">
                <JobRows jobs={jobs} now={now} />
              </Panel>
              <Panel title="Backups" extra={<span className="label">Nightly, 7 days</span>}>
                {backups.length === 0 ? (
                  <p className="py-4 text-sm text-dim">No backups.</p>
                ) : (
                  <table className="w-full border-collapse text-sm">
                    <tbody>
                      {backups.map((b) => (
                        <tr key={b.at}>
                          <td className={`${td} text-dim`}>{now ? dayTime(b.at, now) : ""}</td>
                          <td className={`${td} font-mono text-xs`}>{b.sizeMb} MB</td>
                          <td className={`${td} pr-0 text-right text-dim`}>{b.kind}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Panel>
            </div>

            <Panel title="Activity">
              <table className="w-full border-collapse text-sm">
                <AuditHead showTarget={false} />
                <tbody>
                  {audit.length === 0 ? (
                    <tr>
                      <td colSpan={5} className={cn(td, "py-6 text-center text-dim")}>
                        Nothing logged.
                      </td>
                    </tr>
                  ) : (
                    <AuditRows rows={audit} now={now} showTarget={false} />
                  )}
                </tbody>
              </table>
            </Panel>

            <ConfirmDialog
              open={!!ask}
              onOpenChange={(o) => !o && setAsk(null)}
              title={ask === "reboot" ? `Reboot ${i.serverId}?` : ask === "suspend" ? `Suspend ${i.name}?` : `Unsuspend ${i.name}?`}
              confirmText={ask === "reboot" ? "Reboot" : ask === "suspend" ? "Suspend" : "Unsuspend"}
              danger={ask !== "unsuspend"}
              onConfirm={async () => {
                if (ask === "reboot") await adminActions.rebootServer(i.id);
                else await adminActions.setInstanceSuspended(i.id, ask === "suspend");
                toast(ask === "reboot" ? "Reboot sent to the provider." : ask === "suspend" ? `${i.name} suspended.` : `${i.name} is running again.`);
              }}
            >
              {ask === "reboot" ? (
                <p>
                  A hard reboot through the provider API, for when the agent does not answer. The app is offline for a minute or two. The customer is not
                  emailed.
                </p>
              ) : ask === "suspend" ? (
                <p>The app stops serving; data and backups are kept. Use this for abuse. For unpaid bills, billing pauses instances on its own.</p>
              ) : (
                <p>The app starts again.</p>
              )}
            </ConfirmDialog>
          </>
        );
      }}
    </Frame>
  );
}

// ---- job ----------------------------------------------------------------------------------

export function AdminJobPage({ id }: { id: string }) {
  const entry = useAdminJob((s) => s.byKey[id] ?? IDLE);
  const load = useAdminJob((s) => s.load);
  const retry = useAdminJobs((s) => s.retry);
  const cancel = useAdminJobs((s) => s.cancel);
  const now = useNow();
  const [busy, setBusy] = useState(false);
  useEffect(() => void load(id), [load, id]);

  const act = (p: Promise<void>, ok: string) => {
    setBusy(true);
    p.then(
      () => (toast(ok), load(id)),
      (e) => toast(errText(e), "bad"),
    ).finally(() => setBusy(false));
  };

  return (
    <Frame entry={entry} back={`${ADMIN}/jobs`} backLabel="Jobs" what="job" retry={() => load(id)}>
      {({ job: j, steps, attempts, payload, log }) => {
        const [tone, text, pulse] = JOB[j.status];
        return (
          <>
            <div className="mb-8 flex flex-wrap items-end justify-between gap-5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-4">
                  <h1 className="text-[32px] tracking-[-.035em]">{j.kind}</h1>
                  <StatusTag tone={tone} text={text} pulse={pulse} />
                </div>
                <p className="mt-1.5 text-dim">
                  <span className="font-mono">{j.id}</span>
                  {j.instanceId && (
                    <>
                      {" "}
                      on{" "}
                      <Link href={`${ADMIN}/instances/${j.instanceId}`} className="text-paper underline underline-offset-4">
                        {j.instanceName}
                      </Link>
                    </>
                  )}
                  {j.ownerId && (
                    <>
                      {" "}
                      for{" "}
                      <Link href={`${ADMIN}/users/${j.ownerId}`} className="text-paper underline underline-offset-4">
                        {j.ownerEmail}
                      </Link>
                    </>
                  )}
                </p>
              </div>
              <div className="flex gap-2.5">
                {j.status === "failed" && !j.error?.endsWith("(retried)") && (
                  <Button variant="primary" size="sm" disabled={busy} onClick={() => act(retry(j.id), "Queued again.")}>
                    Retry
                  </Button>
                )}
                {j.status === "queued" && (
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => act(cancel(j.id), "Job cancelled.")}>
                    Cancel
                  </Button>
                )}
              </div>
            </div>

            {j.error && (
              <div className="mb-6 border border-bad/60 bg-bad/[.07] px-5 py-4">
                <p className="label text-bad">Last error</p>
                <p className="mt-1.5 font-mono text-sm">{j.error}</p>
              </div>
            )}

            <div className="grid grid-cols-2 gap-x-6 max-[1100px]:grid-cols-1">
              <Panel title="Steps">
                <ol>
                  {steps.map((s) => (
                    <li key={s.label} className="flex items-center gap-3 border-t border-line py-2.5 text-sm first:border-t-0">
                      <span
                        className={cn(
                          "grid size-5 shrink-0 place-items-center border",
                          s.state === "done" && "border-ok text-ok",
                          s.state === "failed" && "border-bad text-bad",
                          s.state === "running" && "pulse-soft border-info",
                          s.state === "pending" && "border-line",
                        )}
                        aria-hidden
                      >
                        {s.state === "done" && <Check strokeWidth={2} className="size-3" />}
                        {s.state === "failed" && <X strokeWidth={2} className="size-3" />}
                      </span>
                      <span className={cn("flex-1", s.state === "pending" && "text-dim")}>{s.label}</span>
                      <span className="sr-only">{s.state}</span>
                      {s.ms !== undefined && <span className="font-mono text-xs text-dim">{(s.ms / 1000).toFixed(1)}s</span>}
                    </li>
                  ))}
                </ol>
              </Panel>
              <Panel title="Attempts" extra={<span className="label">Max {j.maxAttempts}, backoff 30s x2</span>}>
                {attempts.length === 0 ? (
                  <p className="py-4 text-sm text-dim">Not started yet.</p>
                ) : (
                  <table className="w-full border-collapse text-sm">
                    <tbody>
                      {attempts.map((a) => (
                        <tr key={a.n} className="align-top">
                          <td className={`${td} font-mono text-xs`}>#{a.n}</td>
                          <td className={`${td} text-dim`}>{now ? dayTime(a.at, now) : ""}</td>
                          <td className={`${td} max-w-[280px] whitespace-normal`}>
                            {a.error ? <span className="text-bad">{a.error}</span> : <span className="text-ok">Succeeded</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Panel>
            </div>

            <div className="grid grid-cols-2 gap-x-6 max-[1100px]:grid-cols-1">
              <Panel title="Log">
                <pre className="max-h-[320px] overflow-auto bg-raised/40 p-4 font-mono text-xs leading-6 whitespace-pre-wrap" tabIndex={0} aria-label="Job log">
                  {log.length ? log.join("\n") : "No output yet."}
                </pre>
              </Panel>
              <Panel title="Payload">
                <pre className="max-h-[320px] overflow-auto bg-raised/40 p-4 font-mono text-xs leading-6" tabIndex={0} aria-label="Job payload">
                  {JSON.stringify(payload, null, 2)}
                </pre>
              </Panel>
            </div>
          </>
        );
      }}
    </Frame>
  );
}
