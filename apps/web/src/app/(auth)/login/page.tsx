import type { Metadata } from "next";
import { Suspense } from "react";
import { SignIn, SignInOrInvite } from "@/components/auth/sign-in";

export const metadata: Metadata = { title: "Sign in" };

export default function Page() {
  return (
    <Suspense fallback={<SignIn />}>
      <SignInOrInvite />
    </Suspense>
  );
}
