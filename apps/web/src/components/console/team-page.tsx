"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { StatusTag } from "@/components/dashboard/status";
import { LoadError } from "@/components/shell/load-error";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, inputClass } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { dayTimeInline } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { errText, teams, toast, useTeam } from "@/stores";
import type { Team, TeamMember, TeamRole } from "@vps/types";
import { PageTitle } from "./parts";

const ROLE_TEXT: Record<TeamRole, string> = {
  admin: "Admins manage the team, billing, and can create or delete instances.",
  member: "Members open and use the team's instances.",
};

/** The active team: name, people, pending invitations, invite form, leave. States: loading, error, ready. */
export function TeamPage() {
  const data = useTeam((s) => s.data);
  const status = useTeam((s) => s.status);
  const error = useTeam((s) => s.error);
  const load = useTeam((s) => s.load);
  useEffect(() => void load(), [load]);

  const title = <PageTitle title="Team" sub="People who share this team's instances and billing." />;
  if (status === "error" && !data)
    return (
      <>
        {title}
        <LoadError what="your team" message={error} retry={load} />
      </>
    );
  if (!data)
    return (
      <>
        {title}
        <div className="grid gap-6" aria-label="Loading">
          {[0, 1].map((n) => (
            <Skeleton key={n} className="h-48 w-full" />
          ))}
        </div>
      </>
    );

  const admin = data.yourRole === "admin";
  return (
    <>
      {title}
      <div className="border-t border-line">
        <TeamName t={data} admin={admin} key={data.name} />
        <People t={data} admin={admin} />
        {admin && <Invite t={data} />}
        <Leave t={data} />
      </div>
    </>
  );
}

function Section({ title, text, children, danger }: { title: string; text: string; children: React.ReactNode; danger?: boolean }) {
  return (
    <section className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-10 border-b border-line py-9 max-[980px]:grid-cols-1 max-[980px]:gap-5">
      <div>
        <h2 className={cn("text-[17px]", danger && "text-bad")}>{title}</h2>
        <p className="mt-1.5 max-w-[340px] text-sm text-dim">{text}</p>
      </div>
      <div className="min-w-0 max-w-[640px]">{children}</div>
    </section>
  );
}

function TeamName({ t, admin }: { t: Team; admin: boolean }) {
  const rename = useTeam((s) => s.rename);
  const [name, setName] = useState(t.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Section title="Team name" text={admin ? "Shown in the team switcher and on invoices." : "Only admins can rename the team."}>
      <form
        className="flex flex-wrap items-end gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await rename(name);
            toast("Team renamed.");
          } catch (err) {
            setError(errText(err));
          }
          setBusy(false);
        }}
      >
        <div className="min-w-[240px] flex-1">
          <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} disabled={!admin} error={error} />
        </div>
        {admin && (
          <Button variant="primary" size="sm" type="submit" disabled={busy || !name.trim() || name.trim() === t.name}>
            {busy ? "Saving" : "Save"}
          </Button>
        )}
      </form>
    </Section>
  );
}

function People({ t, admin }: { t: Team; admin: boolean }) {
  const setRole = useTeam((s) => s.setRole);
  const remove = useTeam((s) => s.remove);
  const revokeInvite = useTeam((s) => s.revokeInvite);
  const now = useNow();
  const [removing, setRemoving] = useState<TeamMember | null>(null);
  const count = t.members.length + t.invites.length;

  return (
    <Section
      title="People"
      text={`${ROLE_TEXT.admin} ${ROLE_TEXT.member}${t.memberLimit ? ` This team can have ${t.memberLimit} people, invitations included.` : ""}`}
    >
      <ul className="border border-line">
        {t.members.map((m) => (
          <li key={m.userId} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-5 py-4 last:border-b-0">
            <span className="grid size-9 shrink-0 place-items-center bg-raised-2 font-mono text-xs font-semibold" aria-hidden>
              {initials(m.name)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">
                {m.name} {m.you && <span className="font-normal text-dim">(you)</span>}
              </p>
              <p className="truncate text-sm text-dim">
                {m.email}
                {now ? ` · joined ${dayTimeInline(m.joinedAt, now)}` : ""}
              </p>
            </div>
            {admin && !m.you ? (
              <>
                <select
                  aria-label={`Role for ${m.name}`}
                  value={m.role}
                  onChange={(e) => setRole(m.userId, e.target.value as TeamRole).then(() => toast(`${m.name} is now ${e.target.value === "admin" ? "an admin" : "a member"}.`), (err) => toast(errText(err), "bad"))}
                  className={cn(inputClass, "h-9 w-auto bg-ink py-0 text-sm")}
                >
                  <option value="admin">Admin</option>
                  <option value="member">Member</option>
                </select>
                <Button variant="ghost" size="sm" onClick={() => setRemoving(m)}>
                  Remove
                </Button>
              </>
            ) : (
              m.role === "admin" ? <StatusTag tone="info" text="Admin" /> : <span className="caps text-dim">Member</span>
            )}
          </li>
        ))}
        {t.invites.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-dashed border-line px-5 py-4 last:border-b-0">
            <span className="grid size-9 shrink-0 place-items-center border border-dashed border-line font-mono text-xs text-dim" aria-hidden>
              @
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate">{i.email}</p>
              <p className="text-sm text-dim">
                Invited as {i.role}
                {now ? ` · ${dayTimeInline(i.sentAt, now)}` : ""}
              </p>
            </div>
            <StatusTag tone="warn" text="Invited" />
            {admin && (
              <Button variant="ghost" size="sm" onClick={() => revokeInvite(i.id).then(() => toast(`Invitation to ${i.email} cancelled.`), (e) => toast(errText(e), "bad"))}>
                Cancel
              </Button>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-3 font-mono text-xs text-dim">
        {count} {count === 1 ? "person" : "people"}
        {t.memberLimit ? ` of ${t.memberLimit}` : ""}
      </p>
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${removing?.name ?? ""}?`}
        confirmText="Remove"
        danger
        onConfirm={async () => {
          if (!removing) return;
          await remove(removing.userId);
          toast(`${removing.name} was removed.`);
        }}
      >
        They lose access to this team&apos;s instances and billing right away. Their own account stays.
      </ConfirmDialog>
    </Section>
  );
}

function Invite({ t }: { t: Team }) {
  const invite = useTeam((s) => s.invite);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<TeamRole>("member");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const full = !!t.memberLimit && t.members.length + t.invites.length >= t.memberLimit;

  return (
    <Section title="Invite someone" text="They get an email with a link. New people set a password; people with an account join straight away.">
      <form
        className="grid gap-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await invite(email, role);
            toast(`Invitation sent to ${email.trim()}.`);
            setEmail("");
          } catch (err) {
            setError(errText(err));
          }
          setBusy(false);
        }}
      >
        <div className="grid grid-cols-[minmax(0,1fr)_160px] items-start gap-4 max-[640px]:grid-cols-1">
          <Field label="Email" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} error={error} disabled={full} />
          <label className="block">
            <span className="label">Role</span>
            <select value={role} onChange={(e) => setRole(e.target.value as TeamRole)} className={cn(inputClass, "mt-2 bg-ink")} disabled={full}>
              <option value="member">Member</option>
              <option value="admin">Admin</option>
            </select>
          </label>
        </div>
        <p className="text-sm text-dim">{full ? "The team is full. Remove someone or cancel an invitation first." : ROLE_TEXT[role]}</p>
        <div>
          <Button variant="primary" size="sm" type="submit" disabled={busy || full || !email.trim()}>
            {busy ? "Sending" : "Send invitation"}
          </Button>
        </div>
      </form>
    </Section>
  );
}

function Leave({ t }: { t: Team }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const soleAdmin = t.yourRole === "admin" && t.members.filter((m) => m.role === "admin").length === 1 && t.members.length > 1;
  return (
    <Section
      title="Leave team"
      danger
      text={soleAdmin ? "You are the only admin. Make someone else an admin first." : "You lose access to this team's instances. You can be invited again."}
    >
      <Button variant="ghost" size="sm" className="border-bad/60 text-bad hover:bg-bad/10" disabled={soleAdmin} onClick={() => setOpen(true)}>
        Leave {t.name}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Leave ${t.name}?`}
        confirmText="Leave team"
        danger
        onConfirm={async () => {
          await teams.leave();
          toast(`You left ${t.name}.`);
          router.push("/dashboard");
        }}
      >
        {t.members.length === 1 ? "You are the only person in it, so the team is closed." : "The team and its instances stay with the other people."}
      </ConfirmDialog>
    </Section>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
