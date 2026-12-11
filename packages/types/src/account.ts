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

/** Which emails a user wants. Saved per user by the API (GET/PUT /me/notifications). */
export type NotificationPrefs = Record<NotificationKey, boolean>;

/** Start of authenticator-app setup: show `uri` as a QR code, or `secret` to type in. */
export interface TwoFactorSetup {
  uri: string;
  secret: string;
}

export interface AccountSettings {
  name: string;
  email: string;
  /** IANA zone, e.g. "Asia/Kolkata" */
  timezone: string;
  twoFactor: boolean;
  notifications: NotificationPrefs;
}

export interface Session {
  id: string;
  device: string; // "Windows, Edge"
  location: string; // "Mumbai, India"
  /** ISO */
  lastActiveAt: string;
  current: boolean;
}

// ---- teams (Clerk Organizations) -----------------------------------------------------------
// Instances and billing belong to a team. Admins manage the team, billing, buying and deleting;
// members use the team's instances.

export type TeamRole = "admin" | "member";

/** One entry in the team switcher. */
export interface TeamSummary {
  id: string;
  name: string;
  role: TeamRole;
  active: boolean;
}

export interface TeamMember {
  userId: string;
  name: string;
  email: string;
  role: TeamRole;
  /** ISO time */
  joinedAt: string;
  you: boolean;
}

export interface TeamInvite {
  id: string;
  email: string;
  role: TeamRole;
  /** ISO time */
  sentAt: string;
}

/** The active team with its people. */
export interface Team {
  id: string;
  name: string;
  yourRole: TeamRole;
  members: TeamMember[];
  /** pending only */
  invites: TeamInvite[];
  /** most members the plan allows, null for no limit */
  memberLimit: number | null;
}

/** From an invitation email link: whether the invitee already has an account. */
export type InviteTicket = { ticket: string; status: "sign_up" | "sign_in" | "complete" };
