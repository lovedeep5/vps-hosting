"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, PasswordField } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { auth, errText, toast } from "@/stores";
import { AuthTitle } from "./auth-shell";
import { GoogleButton } from "./google-button";
import { VerifyCode } from "./verify-code";
import { AcceptInvite, inviteFrom } from "./accept-invite";

/** 0-3: length, mix of letters and numbers, length 14+ or a symbol. */
function strength(p: string) {
  if (p.length < 10) return 0;
  let s = 1;
  if (/[a-z]/i.test(p) && /\d/.test(p)) s++;
  if (p.length >= 14 || /[^a-z0-9]/i.test(p)) s++;
  return s;
}
const LABEL = ["At least 10 characters", "Okay", "Good", "Strong"];

/** Invitation links land here too (`__clerk_ticket`). */
export function SignUpOrInvite() {
  const invite = inviteFrom(useSearchParams());
  return invite ? <AcceptInvite invite={invite} /> : <SignUp />;
}

export function SignUp() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verify, setVerify] = useState(false);
  const s = strength(password);

  if (verify)
    return (
      <VerifyCode
        email={email}
        title="Check your email."
        onBack={() => setVerify(false)}
        onDone={() => {
          toast("Account created. Pick your first app.");
          router.push("/dashboard/apps");
        }}
      />
    );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const step = await auth.signUp({ name: name.trim(), email: email.trim(), password });
      if (step.next === "verify") setVerify(true);
      else router.push("/dashboard/apps");
    } catch (err) {
      setError(errText(err));
    }
    setBusy(false);
  };

  return (
    <>
      <AuthTitle title="Start in minutes." sub="Every app gets its own server. Seven days free on every app. You add a card when you start one." />
      <div className="mt-8">
        <GoogleButton onError={setError} />
        <form onSubmit={submit} className="grid gap-5" noValidate>
          <Field label="Name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
          <Field label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <div>
            <PasswordField label="Password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            <div className="mt-2 grid grid-cols-3 gap-1.5" aria-hidden>
              {[1, 2, 3].map((n) => (
                <span key={n} className={cn("h-1 transition-colors duration-300", s >= n ? (s === 1 ? "bg-yellow" : "bg-ok") : "bg-raised-2")} />
              ))}
            </div>
            <p className="mt-1.5 text-sm text-dim">{password ? LABEL[s] : LABEL[0]}</p>
          </div>
          {error && (
            <p role="alert" className="border border-bad/60 bg-bad/[.07] px-4 py-3 text-sm text-bad">
              {error}
            </p>
          )}
          <Button variant="primary" type="submit" className="w-full" disabled={busy}>
            {busy ? "Creating account" : "Create account"} {!busy && <ArrowRight strokeWidth={1.6} />}
          </Button>
          <p className="text-xs text-dim">By creating an account you agree to the terms and the privacy policy.</p>
          {/* Clerk bot protection renders here when needed */}
          <div id="clerk-captcha" />
        </form>
      </div>
      <p className="mt-8 text-sm text-dim">
        Have an account?{" "}
        <Link href="/login" className="text-paper underline decoration-line underline-offset-4 hover:decoration-paper">
          Sign in
        </Link>
      </p>
    </>
  );
}
