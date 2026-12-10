"use client";

import { ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { CodeInput } from "@/components/ui/field";
import { auth, errText, toast } from "@/stores";
import { AuthTitle } from "./auth-shell";

/** Step after sign-up (or sign-in with two-factor): enter the emailed 6-digit code. */
export function VerifyCode({ email, title, onDone, onBack }: { email: string; title: string; onDone: () => void; onBack: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(30);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await auth.verify(email, code);
      onDone();
    } catch (err) {
      setError(errText(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <AuthTitle
        title={title}
        sub={
          <>
            We sent a 6-digit code to <span className="text-paper">{email}</span>. It expires in 10 minutes.
          </>
        }
      />
      <div className="mt-8">
        <CodeInput value={code} onChange={setCode} invalid={!!error} />
        {error && <p className="mt-2 text-sm text-bad">{error}</p>}
      </div>
      <Button variant="primary" type="submit" className="mt-6 w-full" disabled={busy || code.length < 6}>
        {busy ? "Checking" : "Continue"} {!busy && <ArrowRight strokeWidth={1.6} />}
      </Button>
      <div className="mt-6 flex items-center justify-between text-sm">
        <button type="button" onClick={onBack} className="text-dim hover:text-paper">
          Use a different email
        </button>
        <button
          type="button"
          disabled={wait > 0}
          onClick={async () => {
            await auth.resendCode(email).catch(() => undefined);
            setWait(30);
            toast("New code sent.", "info");
          }}
          className="text-dim hover:text-paper disabled:hover:text-dim"
        >
          {wait > 0 ? `Resend in ${wait}s` : "Resend code"}
        </button>
      </div>
    </form>
  );
}
