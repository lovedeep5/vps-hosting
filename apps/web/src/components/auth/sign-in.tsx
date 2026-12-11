"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, PasswordField } from "@/components/ui/field";
import { auth, errText } from "@/stores";
import { AuthTitle } from "./auth-shell";
import { GoogleButton } from "./google-button";
import { VerifyCode } from "./verify-code";
import { AcceptInvite, inviteFrom } from "./accept-invite";

/** Invitation links land here too (`__clerk_ticket`). */
export function SignInOrInvite() {
  const invite = inviteFrom(useSearchParams());
  return invite ? <AcceptInvite invite={invite} /> : <SignIn />;
}

export function SignIn() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verify, setVerify] = useState(false);

  const done = () => router.push("/dashboard");

  if (verify) return <VerifyCode email={email} title="Two-step check." onDone={done} onBack={() => setVerify(false)} />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const step = await auth.signIn(email.trim(), password);
      if (step.next === "verify") {
        setVerify(true);
        setBusy(false);
      } else done();
    } catch (err) {
      setError(errText(err));
      setBusy(false);
    }
  };

  return (
    <>
      <AuthTitle title="Welcome back." sub="Sign in to manage your apps." />
      <div className="mt-8">
        <GoogleButton onError={setError} />
        <form onSubmit={submit} className="grid gap-5" noValidate>
          <Field label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <PasswordField
            label="Password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aside={
              <Link href="/forgot-password" className="text-sm text-dim hover:text-paper">
                Forgot?
              </Link>
            }
          />
          {error && (
            <p role="alert" className="border border-bad/60 bg-bad/[.07] px-4 py-3 text-sm text-bad">
              {error}
            </p>
          )}
          <Button variant="primary" type="submit" className="w-full" disabled={busy}>
            {busy ? "Signing in" : "Sign in"} {!busy && <ArrowRight strokeWidth={1.6} />}
          </Button>
        </form>
      </div>
      <p className="mt-8 text-sm text-dim">
        New here?{" "}
        <Link href="/signup" className="text-paper underline decoration-line underline-offset-4 hover:decoration-paper">
          Create an account
        </Link>
      </p>
    </>
  );
}
