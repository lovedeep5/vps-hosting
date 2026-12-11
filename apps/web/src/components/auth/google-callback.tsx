"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { auth, errText } from "@/stores";
import { AuthTitle } from "./auth-shell";

/** /sso-callback: finish the Google round-trip, then continue (no team yet -> /onboarding via proxy). */
export function GoogleCallback() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    auth
      .finishGoogle()
      .then(() => router.replace("/dashboard"))
      .catch((e) => setError(errText(e)));
  }, [router]);

  return (
    <>
      <AuthTitle title={error ? "Google sign-in did not work." : "Signing you in."} sub={error ?? "One moment."} />
      {error && (
        <Link href="/login" className="caps mt-8 inline-block text-dim hover:text-paper">
          Back to sign in
        </Link>
      )}
    </>
  );
}
