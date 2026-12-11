import { AuthenticateWithRedirectCallback } from "@clerk/nextjs";
import { Suspense } from "react";
import { USE_CLERK } from "@/api/client";

/** Google sends people back here; Clerk finishes the sign-in, then continues to /dashboard (or /onboarding). */
export default function Page() {
  return (
    <main className="grid min-h-dvh place-items-center">
      <p className="label">Signing you in</p>
      {USE_CLERK && (
        <Suspense>
          <AuthenticateWithRedirectCallback signInFallbackRedirectUrl="/dashboard" signUpFallbackRedirectUrl="/onboarding" />
        </Suspense>
      )}
    </main>
  );
}
