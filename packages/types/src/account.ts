// Notifications, sign-in and sign-up, account settings.

export interface AppNotification {
  id: string;
  /** ISO */
  at: string;
  tone: "ok" | "warn" | "bad" | "info";
  title: string;
  detail?: string;
  /** where clicking it goes */
  href?: string;
  read: boolean;
}

export interface SignUpInput {
  name: string;
  email: string;
  password: string;
}

/** Result of a sign-in or sign-up step. "verify" means a 6-digit code was emailed. */
export type AuthStep = { next: "done" } | { next: "verify"; email: string };

export type NotificationKey = "instanceDown" | "updateAvailable" | "backupFailed" | "billing" | "product";

export interface AccountSettings {
  name: string;
  email: string;
  /** IANA zone, e.g. "Asia/Kolkata" */
  timezone: string;
  twoFactor: boolean;
  notifications: Record<NotificationKey, boolean>;
}

export interface Session {
  id: string;
  device: string; // "Windows, Edge"
  location: string; // "Mumbai, India"
  /** ISO */
  lastActiveAt: string;
  current: boolean;
}
