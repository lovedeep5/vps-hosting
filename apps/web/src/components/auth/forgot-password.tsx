"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { CodeInput, Field, PasswordField } from "@/components/ui/field";
import { auth, errText, toast } from "@/stores";
import { AuthTitle } from "./auth-shell";

/** Two steps: email -> code + new password. Same message whether or not the email has an account. */
export function ForgotPassword() {
  const router = useRouter();
  const [step, setStep] = useState<"email" | "reset">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError("Enter a valid email address.");
    setBusy(true);
    setError(null);
    try {
      await auth.forgotPassword(email.trim());
      setStep("reset");
    } catch (err) {
      setError(errText(err));
    }
    setBusy(false);
  };

  const reset = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await auth.resetPassword(email.trim(), code, password);
      toast("Password changed. You are signed in.");
      router.push("/dashboard");
    } catch (err) {
      setError(errText(err));
      setBusy(false);
    }
  };

  const back = (
    <Link href="/login" className="caps mt-8 inline-flex items-center gap-2 text-dim hover:text-paper">
      <ArrowLeft strokeWidth={1.6} className="size-3.5" /> Back to sign in
    </Link>
  );

  if (step === "email")
    return (
      <>
        <AuthTitle title="Reset your password." sub="Enter your account email and we send you a code." />
        <form onSubmit={send} className="mt-8 grid gap-5" noValidate>
          <Field label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={error} />
          <Button variant="primary" type="submit" className="w-full" disabled={busy}>
            {busy ? "Sending" : "Send code"} {!busy && <ArrowRight strokeWidth={1.6} />}
          </Button>
        </form>
        {back}
      </>
    );

  return (
    <>
      <AuthTitle
        title="Choose a new password."
        sub={
          <>
            If <span className="text-paper">{email}</span> has an account, a 6-digit code is on its way.
          </>
        }
      />
      <form onSubmit={reset} className="mt-8 grid gap-5" noValidate>
        <div>
          <p className="label mb-2">Code</p>
          <CodeInput value={code} onChange={setCode} />
        </div>
        <PasswordField label="New password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} hint="At least 10 characters." />
        {error && (
          <p role="alert" className="border border-bad/60 bg-bad/[.07] px-4 py-3 text-sm text-bad">
            {error}
          </p>
        )}
        <Button variant="primary" type="submit" className="w-full" disabled={busy || code.length < 6}>
          {busy ? "Saving" : "Save and sign in"}
        </Button>
        <button type="button" onClick={() => (setStep("email"), setCode(""), setError(null))} className="text-left text-sm text-dim hover:text-paper">
          Wrong email? Start again
        </button>
      </form>
      {back}
    </>
  );
}
