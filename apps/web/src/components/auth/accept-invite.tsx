"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, PasswordField } from "@/components/ui/field";
import { auth, errText, toast } from "@/stores";
import type { InviteTicket } from "@vps/types";
import { AuthTitle } from "./auth-shell";

/** Landing page of a team invitation email. Existing users are signed straight in; new people pick a name and password. */
export function AcceptInvite({ invite }: { invite: InviteTicket }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(invite.status !== "sign_up");
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  const joined = () => {
    toast("You joined the team.");
    router.push("/dashboard");
  };

  // existing account: nothing to fill in
  useEffect(() => {
    if (invite.status === "sign_up" || started.current) return;
    started.current = true;
    if (invite.status === "complete") return void router.push("/dashboard");
    auth
      .acceptInvite(invite)
      .then(joined)
      .catch((e) => {
        setError(errText(e));
        setBusy(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invite]);

  if (invite.status !== "sign_up")
    return (
      <>
        <AuthTitle title={error ? "This invitation did not work." : "Joining the team."} sub={error ?? "Signing you in."} />
        {error && (
          <Link href="/login" className="caps mt-8 inline-block text-dim hover:text-paper">
            Go to sign in
          </Link>
        )}
        {busy && <p className="label mt-8">Please wait</p>}
      </>
    );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await auth.acceptInvite(invite, { name: name.trim(), password });
      joined();
    } catch (err) {
      setError(errText(err));
      setBusy(false);
    }
  };

  return (
    <>
      <AuthTitle title="You are invited." sub="Set your name and a password to join the team. Your email is already confirmed." />
      <form onSubmit={submit} className="mt-8 grid gap-5" noValidate>
        <Field label="Name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
        <PasswordField label="Password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} hint="At least 10 characters." />
        {error && (
          <p role="alert" className="border border-bad/60 bg-bad/[.07] px-4 py-3 text-sm text-bad">
            {error}
          </p>
        )}
        <Button variant="primary" type="submit" className="w-full" disabled={busy}>
          {busy ? "Joining" : "Join team"} {!busy && <ArrowRight strokeWidth={1.6} />}
        </Button>
        <div id="clerk-captcha" />
      </form>
    </>
  );
}

/** Reads `__clerk_ticket` / `__clerk_status` from an invitation link. */
export function inviteFrom(params: URLSearchParams): InviteTicket | null {
  const ticket = params.get("__clerk_ticket");
  if (!ticket) return null;
  const s = params.get("__clerk_status");
  return { ticket, status: s === "sign_in" || s === "complete" ? s : "sign_up" };
}
