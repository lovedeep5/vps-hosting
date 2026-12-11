"use client";

import { ArrowRight } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { errText, teams, useAccount, useTeams } from "@/stores";
import { AuthTitle } from "./auth-shell";

/**
 * After sign-up (and whenever someone has no team): name the team that will own instances and billing.
 * Also used from the team switcher ("?new=1") to create another one.
 * Signing in again also lands here (Clerk asks for a team on every new session): someone who already
 * has teams picks one (or goes straight in with a single team) instead of creating a duplicate.
 */
export function CreateTeam() {
  const router = useRouter();
  const another = useSearchParams().get("new") === "1";
  const account = useAccount((s) => s.data);
  const loadAccount = useAccount((s) => s.load);
  const list = useTeams((s) => s.data);
  const loadTeams = useTeams((s) => s.load);
  const teamsFailed = useTeams((s) => s.status === "error");
  const [name, setName] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadAccount();
    loadTeams();
  }, [loadAccount, loadTeams]);
  // Existing teams: open the only one, or let the user pick.
  const opening = useRef(false);
  const open = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      await teams.switchTo(id);
      router.replace("/dashboard");
    } catch (err) {
      setError(errText(err));
      setBusy(false);
      opening.current = false;
    }
  };
  useEffect(() => {
    if (another || opening.current || list?.length !== 1) return;
    opening.current = true;
    void open(list[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once when the list arrives
  }, [another, list]);

  const first = account?.name.split(/\s+/)[0];
  const suggestion = first ? `${first}'s team` : "";
  const value = touched ? name : suggestion;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return setError("Give the team a name.");
    setBusy(true);
    setError(null);
    try {
      await teams.create(value);
      router.push(list?.length ? "/dashboard" : "/dashboard/apps");
    } catch (err) {
      setError(errText(err));
      setBusy(false);
    }
  };

  if (!another && list === null && !teamsFailed) return <AuthTitle title="One moment." sub="Loading your teams." />;
  if (!another && list && list.length > 0) {
    if (list.length === 1) return <AuthTitle title={error ? "Could not open your team." : "Opening your team."} sub={error ?? list[0].name} />;
    return (
      <>
        <AuthTitle title="Pick a team." sub="You belong to more than one. Switch any time from the sidebar." />
        <ul className="mt-8 grid border-t border-line">
          {list.map((t) => (
            <li key={t.id} className="border-b border-line">
              <button
                type="button"
                disabled={busy}
                onClick={() => open(t.id)}
                className="flex w-full items-center justify-between gap-4 px-1 py-4 text-left hover:bg-raised disabled:opacity-60"
              >
                <span className="font-semibold">{t.name}</span>
                <span className="caps text-dim">{t.role}</span>
              </button>
            </li>
          ))}
        </ul>
        {error && <p className="mt-4 text-sm text-bad">{error}</p>}
        <Link href="/onboarding?new=1" className="caps mt-8 inline-block text-dim hover:text-paper">
          Create a new team
        </Link>
      </>
    );
  }

  return (
    <>
      <AuthTitle
        title={another ? "New team." : "Name your team."}
        sub="Instances and billing belong to a team. Invite people later from the Team page."
      />
      <form onSubmit={submit} className="mt-8 grid gap-5" noValidate>
        <Field
          label="Team name"
          autoComplete="organization"
          placeholder="Acme Studio"
          value={value}
          onChange={(e) => {
            setTouched(true);
            setName(e.target.value);
          }}
          hint="A company or project name works. You can change it later."
          error={error}
        />
        <Button variant="primary" type="submit" className="w-full" disabled={busy}>
          {busy ? "Creating team" : "Create team"} {!busy && <ArrowRight strokeWidth={1.6} />}
        </Button>
        {another && (
          <button type="button" onClick={() => router.back()} className="text-left text-sm text-dim hover:text-paper">
            Cancel
          </button>
        )}
      </form>
    </>
  );
}
