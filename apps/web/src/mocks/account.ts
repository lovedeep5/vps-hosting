// Mock auth and account settings. Only api/ may import this.
// Rules so every state can be tried: the password "wrongpass" fails sign-in, code "000000" is rejected,
// any other 6-digit code works, and "taken@example.com" is already registered.
import type { AccountSettings, AuthStep, Session, SignUpInput } from "@vps/types";

const min = 60_000;
const hour = 60 * min;
const day = 24 * hour;

let settings: AccountSettings | null = null;
let sessions: Session[] | null = null;

export function getSettings(): AccountSettings {
  settings ??= {
    name: "Lovedeep",
    email: "you@example.com",
    timezone: "Asia/Kolkata",
    twoFactor: false,
    notifications: { instanceDown: true, updateAvailable: true, backupFailed: true, billing: true, product: false },
  };
  return settings;
}

export function getSessions(now: number): Session[] {
  sessions ??= [
    { id: "ses_1", device: "Windows, Edge", location: "Mumbai, India", lastActiveAt: new Date(now).toISOString(), current: true },
    { id: "ses_2", device: "iPhone, Safari", location: "Mumbai, India", lastActiveAt: new Date(now - 3 * hour).toISOString(), current: false },
    { id: "ses_3", device: "macOS, Chrome", location: "Frankfurt, Germany", lastActiveAt: new Date(now - 6 * day).toISOString(), current: false },
  ];
  return sessions;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function signIn(email: string, password: string): AuthStep {
  if (!EMAIL.test(email)) throw new Error("Enter a valid email address.");
  if (!password) throw new Error("Enter your password.");
  if (password === "wrongpass") throw new Error("Email or password is incorrect.");
  if (getSettings().twoFactor) return { next: "verify", email };
  return { next: "done" };
}

export function signUp(input: SignUpInput): AuthStep {
  if (!input.name.trim()) throw new Error("Enter your name.");
  if (!EMAIL.test(input.email)) throw new Error("Enter a valid email address.");
  if (input.email.toLowerCase() === "taken@example.com") throw new Error("An account with this email already exists. Sign in instead.");
  if (input.password.length < 10) throw new Error("Use at least 10 characters for your password.");
  return { next: "verify", email: input.email };
}

export function checkCode(code: string) {
  if (!/^\d{6}$/.test(code)) throw new Error("Enter the 6-digit code from the email.");
  if (code === "000000") throw new Error("That code is wrong or expired. Send a new one.");
}

export function resetPassword(code: string, password: string) {
  checkCode(code);
  if (password.length < 10) throw new Error("Use at least 10 characters for your password.");
}

export function updateProfile(patch: Partial<Pick<AccountSettings, "name" | "email" | "timezone">>): AccountSettings {
  const s = getSettings();
  if (patch.name !== undefined && !patch.name.trim()) throw new Error("Name cannot be empty.");
  if (patch.email !== undefined && !EMAIL.test(patch.email)) throw new Error("Enter a valid email address.");
  Object.assign(s, patch);
  return s;
}

export function changePassword(current: string, next: string) {
  if (current === "wrongpass" || !current) throw new Error("Your current password is incorrect.");
  if (next.length < 10) throw new Error("Use at least 10 characters for your new password.");
  if (next === current) throw new Error("Pick a password you have not used here before.");
}

export function setTwoFactor(on: boolean, code?: string): AccountSettings {
  if (on) checkCode(code ?? "");
  getSettings().twoFactor = on;
  return getSettings();
}

export function setNotifications(n: AccountSettings["notifications"]): AccountSettings {
  getSettings().notifications = { ...n };
  return getSettings();
}

export function revokeSession(now: number, id: string): Session[] {
  sessions = getSessions(now).filter((s) => s.current || s.id !== id);
  return sessions;
}

export function revokeOthers(now: number): Session[] {
  sessions = getSessions(now).filter((s) => s.current);
  return sessions;
}
