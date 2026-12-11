"use client";

import { ArrowRight } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { errText, teams, useAccount, useTeams } from "@/stores";
import { AuthTitle } from "./auth-shell";

/**
 * After sign-up (and whenever someone has no team): name the team that will own instances and billing.
 * Also used from the team switcher ("?new=1") to create another one.
 */
export function CreateTeam() {
  const router = useRouter();
  const another = useSearchParams().get("new") === "1";
  const account = useAccount((s) => s.data);
  const loadAccount = useAccount((s) => s.load);
  const list = useTeams((s) => s.data);
  const loadTeams = useTeams((s) => s.load);
  const [name, setName] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadAccount();
    loadTeams();
  }, [loadAccount, loadTeams]);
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
