"use client";

// Bridge between Clerk's React hooks and the api/ layer, so components keep talking to stores only.
// <ClerkBridge /> sits inside <ClerkProvider> and hands over the live Clerk objects; api/auth.ts and
// api/team.ts call them. Nothing outside api/ imports from here except the root layout.
import { useClerk, useSignIn, useSignUp } from "@clerk/nextjs";
import { useEffect } from "react";
import { ApiError, setTokenGetter } from "./client";

type Clerk = ReturnType<typeof useClerk>;
type SignIn = ReturnType<typeof useSignIn>["signIn"];
type SignUp = ReturnType<typeof useSignUp>["signUp"];
export type ClerkHandles = { clerk: Clerk; signIn: SignIn; signUp: SignUp };

let handles: ClerkHandles | null = null;
let waiting: ((h: ClerkHandles) => void)[] = [];

export function ClerkBridge() {
  const clerk = useClerk();
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();
  useEffect(() => {
    if (!clerk.loaded) return;
    handles = { clerk, signIn, signUp };
    setTokenGetter(async () => (clerk.session ? clerk.session.getToken() : null));
    for (const w of waiting) w(handles);
    waiting = [];
  }, [clerk, clerk.loaded, signIn, signUp]);
  return null;
}

/** Resolves once Clerk has loaded (fails after 15 s, e.g. offline). */
export function clerkReady(): Promise<ClerkHandles> {
  if (handles) return Promise.resolve(handles);
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new ApiError("Could not reach the sign-in service. Check your connection.")), 15_000);
    waiting.push((h) => {
      clearTimeout(t);
      resolve(h);
    });
  });
}

/** Clerk methods return { error } instead of throwing; turn that into a readable thrown error. */
export function check<T extends { error: unknown }>(r: T): T {
  const e = r.error as { longMessage?: string; message?: string; errors?: { longMessage?: string; message?: string }[] } | null;
  if (e) {
    const first = e.errors?.[0];
    throw new ApiError(first?.longMessage ?? first?.message ?? e.longMessage ?? e.message ?? "Something went wrong.");
  }
  return r;
}
