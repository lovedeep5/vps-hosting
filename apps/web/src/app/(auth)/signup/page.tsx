import type { Metadata } from "next";
import { Suspense } from "react";
import { SignUp, SignUpOrInvite } from "@/components/auth/sign-up";

export const metadata: Metadata = { title: "Create account" };

export default function Page() {
  return (
    <Suspense fallback={<SignUp />}>
      <SignUpOrInvite />
    </Suspense>
  );
}
