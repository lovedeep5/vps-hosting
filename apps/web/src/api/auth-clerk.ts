// Real sign-in, sign-up, password reset and invitations on Clerk custom flows (SDK v7 "future" API).
// Mirrors the mock rules in mocks/account.ts so the screens behave the same in both modes.
import type { Account, AccountSettings, AuthStep, InviteTicket, Session, SignUpInput, TwoFactorSetup } from "@vps/types";
import { check, clerkReady } from "./clerk";
import { ApiError } from "./client";

/** Which flow the 6-digit code screen belongs to. */
let pending: { flow: "sign-up" } | { flow: "sign-in"; factor: "email" | "totp" } | null = null;

type Finalizable = { finalize: (p?: { navigate?: (a: { decorateUrl: (u: string) => string }) => void }) => Promise<{ error: unknown }> };
/** Activates the new session. Navigation stays with the screen; Safari ITP may need a full-page hop. */
async function finalize(flow: Finalizable) {
  check(
    await flow.finalize({
      navigate: ({ decorateUrl }) => {
        const url = decorateUrl("/dashboard");
        if (url.startsWith("http")) window.location.href = url;
      },
    }),
  );
  pending = null;
}

const splitName = (name: string) => {
  const [first, ...rest] = name.trim().split(/\s+/);
  return { firstName: first || undefined, lastName: rest.join(" ") || undefined };
};

export const clerkAuth = {
  async signIn(email: string, password: string): Promise<AuthStep> {
    const { signIn } = await clerkReady();
    check(await signIn.password({ identifier: email, password }));
    if (signIn.status === "complete") {
      await finalize(signIn);
      return { next: "done" };
    }
    if (signIn.status === "needs_second_factor" || signIn.status === "needs_client_trust") {
      const totp = signIn.status === "needs_second_factor" && signIn.supportedSecondFactors.some((f) => f.strategy === "totp");
      if (!totp) check(await signIn.mfa.sendEmailCode());
      pending = { flow: "sign-in", factor: totp ? "totp" : "email" };
      return { next: "verify", email };
    }
    throw new ApiError("Sign-in needs a step this app does not support yet.");
  },

  /** Leaves for Google; the browser comes back through /sso-callback. */
  async google(): Promise<AuthStep> {
    const { clerk, signIn } = await clerkReady();
    if (clerk.session) {
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- api/ has no router; full load lets the proxy route
      window.location.assign("/dashboard"); // already signed in; proxy sends a team-less user to /onboarding
      return new Promise(() => {});
    }
    await signIn.reset(); // drop a half-finished attempt left from an earlier try
    check(await signIn.sso({ strategy: "oauth_google", redirectUrl: "/dashboard", redirectCallbackUrl: "/sso-callback" }));
    // Clerk normally navigates by itself; if it hasn't, follow Google's URL ourselves.
    const url = signIn.firstFactorVerification.externalVerificationRedirectURL;
    if (url) window.location.assign(url.toString());
    // Still here after 10 s: say so instead of waiting forever.
    await new Promise((r) => setTimeout(r, 10_000));
    throw new ApiError("Google did not open. Reload the page and try again.");
  },

  /**
   * Runs on /sso-callback after Google. A first-time Google user comes back as a sign-in that
   * "can be transferred" (Clerk: external_account_not_found), so it is turned into a sign-up here;
   * an existing user who started from the sign-up screen goes the other way.
   */
  async finishGoogle(): Promise<void> {
    const { clerk, signIn, signUp } = await clerkReady();
    if (clerk.session) return; // already signed in (possibly still picking a team): just go on
    if (signIn.status === "complete") return finalize(signIn);
    if (signIn.isTransferable) {
      check(await signUp.create({ transfer: true }));
      if (signUp.status === "complete") return finalize(signUp);
      const missing = [...signUp.missingFields, ...signUp.unverifiedFields].join(", ");
      throw new ApiError(missing ? `Google sign-up needs more details (${missing}). Use email instead.` : "Google sign-up did not finish. Try again.");
    }
    if (signUp.isTransferable) {
      check(await signIn.create({ transfer: true }));
      // status changes after the call; TypeScript still has it narrowed from the check above
      if ((signIn.status as string) === "complete") return finalize(signIn);
    }
    if (signUp.status === "complete") return finalize(signUp);
    throw new ApiError("Google sign-in did not finish. Try again.");
  },

  async signUp(input: SignUpInput): Promise<AuthStep> {
    const { signUp } = await clerkReady();
    check(await signUp.password({ emailAddress: input.email, password: input.password, ...splitName(input.name) }));
    if (signUp.status === "complete") {
      await finalize(signUp);
      return { next: "done" };
    }
    check(await signUp.verifications.sendEmailCode());
    pending = { flow: "sign-up" };
    return { next: "verify", email: input.email };
  },

  async verify(_email: string, code: string): Promise<void> {
    const { signIn, signUp } = await clerkReady();
    if (pending?.flow === "sign-up") {
      check(await signUp.verifications.verifyEmailCode({ code }));
      if (signUp.status !== "complete") throw new ApiError("That code did not work. Check it and try again.");
      return finalize(signUp);
    }
    if (pending?.flow === "sign-in") {
      check(pending.factor === "totp" ? await signIn.mfa.verifyTOTP({ code }) : await signIn.mfa.verifyEmailCode({ code }));
      if (signIn.status !== "complete") throw new ApiError("That code did not work. Check it and try again.");
      return finalize(signIn);
    }
    throw new ApiError("This code has expired. Start again.");
  },

  async resendCode(): Promise<void> {
    const { signIn, signUp } = await clerkReady();
    if (pending?.flow === "sign-up") check(await signUp.verifications.sendEmailCode());
    else if (pending?.flow === "sign-in" && pending.factor === "email") check(await signIn.mfa.sendEmailCode());
  },

  /** Always resolves, so the screen never reveals whether the email has an account. */
  async forgotPassword(email: string): Promise<void> {
    const { signIn } = await clerkReady();
    const created = await signIn.create({ identifier: email });
    if (!created.error) await signIn.resetPasswordEmailCode.sendCode();
  },

  async resetPassword(_email: string, code: string, password: string): Promise<void> {
    const { signIn } = await clerkReady();
    check(await signIn.resetPasswordEmailCode.verifyCode({ code }));
    check(await signIn.resetPasswordEmailCode.submitPassword({ password }));
    if (signIn.status !== "complete") throw new ApiError("Password changed. Sign in to continue.");
    await finalize(signIn);
  },

  /** Invitation link: new people set a name and password, existing users are signed straight in. */
  async acceptInvite(invite: InviteTicket, input?: { name: string; password: string }): Promise<void> {
    const { signIn, signUp } = await clerkReady();
    if (invite.status === "sign_in") {
      check(await signIn.ticket({ ticket: invite.ticket }));
      if (signIn.status !== "complete") throw new ApiError("Sign in to accept the invitation.");
      return finalize(signIn);
    }
    if (!input) throw new ApiError("Enter your name and a password.");
    check(await signUp.create({ strategy: "ticket", ticket: invite.ticket, password: input.password, ...splitName(input.name) }));
    if (signUp.status !== "complete") throw new ApiError("The invitation could not be accepted. Ask for a new one.");
    await finalize(signUp);
  },

  async signOut(): Promise<void> {
    const { clerk } = await clerkReady();
    pending = null;
    await clerk.signOut();
  },
};

// ---- the signed-in user ----------------------------------------------------------------------

/** Clerk resource methods throw instead of returning { error }; turn that into a readable ApiError. */
async function clerkCall<T>(fn: () => Promise<T>, fallback: string): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const err = e as { errors?: { longMessage?: string; message?: string }[] };
    throw new ApiError(err.errors?.[0]?.longMessage ?? err.errors?.[0]?.message ?? fallback);
  }
}

async function user() {
  const { clerk } = await clerkReady();
  if (!clerk.user) throw new ApiError("You are signed out.", 401);
  return clerk.user;
}

export const clerkAccount = {
  async me(): Promise<Account> {
    const u = await user();
    const email = u.primaryEmailAddress?.emailAddress ?? "";
    return { id: u.id, name: u.fullName || email.split("@")[0], email, role: u.publicMetadata?.staff === true ? "admin" : "user" };
  },

  /** Name and email come from Clerk; time zone and email preferences are not stored yet (mock values kept). */
  async settings(base: AccountSettings): Promise<AccountSettings> {
    const u = await user();
    return { ...base, name: u.fullName || base.name, email: u.primaryEmailAddress?.emailAddress ?? base.email, twoFactor: u.twoFactorEnabled };
  },

  async rename(name: string): Promise<void> {
    const u = await user();
    const [firstName, ...rest] = name.trim().split(/\s+/);
    await u.update({ firstName, lastName: rest.join(" ") });
  },

  async changePassword(current: string, next: string): Promise<void> {
    const u = await user();
    try {
      await u.updatePassword({ currentPassword: current, newPassword: next, signOutOfOtherSessions: false });
    } catch (e) {
      const err = e as { errors?: { longMessage?: string; message?: string }[] };
      throw new ApiError(err.errors?.[0]?.longMessage ?? err.errors?.[0]?.message ?? "Could not change the password.");
    }
  },

  /** Authenticator app: get a secret to scan, then confirm with a code (returns backup codes the first time). */
  async startTwoFactor(): Promise<TwoFactorSetup> {
    const u = await user();
    const t = await clerkCall(() => u.createTOTP(), "Could not start the setup.");
    return { uri: t.uri ?? "", secret: t.secret ?? "" };
  },

  async setTwoFactor(on: boolean, code?: string): Promise<string[]> {
    const u = await user();
    if (!on) {
      await clerkCall(() => u.disableTOTP(), "Could not turn off two-step sign-in.");
      return [];
    }
    const t = await clerkCall(() => u.verifyTOTP({ code: code ?? "" }), "That code did not work. Check the time on your phone and try again.");
    await u.reload();
    return t.backupCodes ?? [];
  },

  async sessions(): Promise<Session[]> {
    const { clerk } = await clerkReady();
    const list = await (await user()).getSessions();
    return list.map((s) => ({
      id: s.id,
      device: [s.latestActivity?.deviceType, s.latestActivity?.browserName].filter(Boolean).join(", ") || "Unknown device",
      location: [s.latestActivity?.city, s.latestActivity?.country].filter(Boolean).join(", ") || "Unknown location",
      lastActiveAt: s.lastActiveAt.toISOString(),
      current: s.id === clerk.session?.id,
    }));
  },

  async revokeSession(id: string): Promise<Session[]> {
    const list = await (await user()).getSessions();
    await list.find((s) => s.id === id)?.revoke();
    return clerkAccount.sessions();
  },

  async revokeOthers(): Promise<Session[]> {
    const { clerk } = await clerkReady();
    const list = await (await user()).getSessions();
    await Promise.all(list.filter((s) => s.id !== clerk.session?.id).map((s) => s.revoke()));
    return clerkAccount.sessions();
  },
};
