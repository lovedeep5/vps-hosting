// One function per endpoint. Each returns the same typed promise in mock and real mode.
// Stores call these; components never do. Going live = fill in the http() side only.
import { http, mock, USE_MOCKS } from "./client";
import { mockAccount, mockActivity, mockEmptyUsage, mockUsage } from "@/mocks/data";
import * as acct from "@/mocks/account";
import * as admin from "@/mocks/admin";
import * as db from "@/mocks/db";
import type {
  AdminApp,
  AdminInstance,
  AdminJob,
  AdminStats,
  AdminUser,
  PricingConfig,
  Account,
  AccountSettings,
  AuthStep,
  Session,
  SignUpInput,
  ActivityEvent,
  Backup,
  BillingDetails,
  BillingSummary,
  CatalogApp,
  CreateInstanceInput,
  Domain,
  EnvVar,
  Instance,
  InstanceMetrics,
  Job,
  LogLine,
  OrderOptions,
  UsageSummary,
} from "@/types";

const enc = encodeURIComponent;

/** Copy of `o` without `keys` (mock side: strip admin-only fields). */
function without<T extends object, K extends keyof T>(o: T, ...keys: K[]): Omit<T, K> {
  const c = { ...o };
  for (const k of keys) delete c[k];
  return c;
}

export const instancesApi = {
  list: (): Promise<Instance[]> =>
    USE_MOCKS ? mock(({ scenario, now }) => (scenario === "empty" ? [] : db.getDb(now).instances)) : http("/instances"),

  get: (id: string): Promise<Instance> =>
    USE_MOCKS
      ? mock(({ scenario, now }) => {
          if (scenario === "empty") throw new db.NotFound("That instance does not exist.");
          return db.findInstance(db.getDb(now), id);
        })
      : http(`/instances/${enc(id)}`),

  /** Orders a new instance. In production this goes through checkout first; resolves with the instance in "provisioning". */
  create: (input: CreateInstanceInput): Promise<Instance> =>
    USE_MOCKS
      ? mock(({ now }) => db.createInstance(db.getDb(now), now, input, admin.getAdminDb(now).pricing))
      : http("/instances", { method: "POST", body: JSON.stringify(input) }),

  /** Deletes the server and its backups. Cannot be undone. */
  remove: (id: string): Promise<void> =>
    USE_MOCKS ? mock(({ now }) => db.deleteInstance(db.getDb(now), id)) : http(`/instances/${enc(id)}`, { method: "DELETE" }),

  /** Restarts the app and resolves with the instance's new state. */
  restart: (id: string): Promise<Instance> =>
    USE_MOCKS ? mock(({ now }) => db.restartInstance(db.getDb(now), id)) : http(`/instances/${enc(id)}/restart`, { method: "POST" }),

  /** Backs up, then installs `updateAvailable.to`. Resolves with the job to watch. */
  update: (id: string): Promise<Job> =>
    USE_MOCKS ? mock(({ now }) => db.startUpdate(db.getDb(now), now, id)) : http(`/instances/${enc(id)}/update`, { method: "POST" }),

  metrics: (id: string): Promise<InstanceMetrics> =>
    USE_MOCKS ? mock(({ now }) => db.metrics(db.getDb(now), id)) : http(`/instances/${enc(id)}/metrics`),

  logs: (id: string): Promise<LogLine[]> =>
    USE_MOCKS ? mock(({ now }) => db.logs(db.getDb(now), now, id)) : http(`/instances/${enc(id)}/logs`),
};

export const backupsApi = {
  list: (id: string): Promise<Backup[]> =>
    USE_MOCKS ? mock(({ now }) => (db.findInstance(db.getDb(now), id), db.getDb(now).backups[id] ?? [])) : http(`/instances/${enc(id)}/backups`),

  /** Starts a manual backup. Resolves with the job to watch. */
  create: (id: string): Promise<Job> =>
    USE_MOCKS ? mock(({ now }) => db.startBackup(db.getDb(now), now, id)) : http(`/instances/${enc(id)}/backups`, { method: "POST" }),

  /** Takes a safety backup, then restores `backupId`. Resolves with the job to watch. */
  restore: (id: string, backupId: string): Promise<Job> =>
    USE_MOCKS
      ? mock(({ now }) => db.startRestore(db.getDb(now), now, id, backupId))
      : http(`/instances/${enc(id)}/backups/${enc(backupId)}/restore`, { method: "POST" }),
};

export const envApi = {
  get: (id: string): Promise<EnvVar[]> =>
    USE_MOCKS ? mock(({ now }) => (db.findInstance(db.getDb(now), id), db.getDb(now).env[id] ?? [])) : http(`/instances/${enc(id)}/env`),

  /** Replaces the user-owned variables and restarts the app. Managed variables are ignored. */
  save: (id: string, vars: EnvVar[]): Promise<EnvVar[]> =>
    USE_MOCKS ? mock(({ now }) => db.saveEnv(db.getDb(now), id, vars)) : http(`/instances/${enc(id)}/env`, { method: "PUT", body: JSON.stringify(vars) }),
};

export const domainsApi = {
  list: (id: string): Promise<Domain[]> =>
    USE_MOCKS ? mock(({ now }) => (db.findInstance(db.getDb(now), id), db.getDb(now).domains[id] ?? [])) : http(`/instances/${enc(id)}/domains`),
  add: (id: string, name: string): Promise<Domain[]> =>
    USE_MOCKS ? mock(({ now }) => db.addDomain(db.getDb(now), now, id, name)) : http(`/instances/${enc(id)}/domains`, { method: "POST", body: JSON.stringify({ name }) }),
  /** Re-checks DNS for a pending domain. */
  verify: (id: string, name: string): Promise<Domain[]> =>
    USE_MOCKS ? mock(({ now }) => db.verifyDomain(db.getDb(now), now, id, name)) : http(`/instances/${enc(id)}/domains/${enc(name)}/verify`, { method: "POST" }),
  remove: (id: string, name: string): Promise<Domain[]> =>
    USE_MOCKS ? mock(({ now }) => db.removeDomain(db.getDb(now), id, name)) : http(`/instances/${enc(id)}/domains/${enc(name)}`, { method: "DELETE" }),
};

export const jobsApi = {
  get: (jobId: string): Promise<Job> => (USE_MOCKS ? mock(({ now }) => db.getJob(db.getDb(now), jobId)) : http(`/jobs/${enc(jobId)}`)),
};

export const appsApi = {
  /** Every app in the catalog, including ones not yet installable (check license.commercialHosting). */
  list: (): Promise<CatalogApp[]> =>
    USE_MOCKS
      ? mock(({ scenario, now }) => {
          if (scenario === "empty") return [];
          // customers see enabled apps, plus apps still waiting on a license as "not available yet"
          const { apps, pricing } = admin.getAdminDb(now);
          return apps
            .filter((a) => a.enabled || a.license.commercialHosting === "pending")
            .map((a) => without(a, "enabled", "installs"))
            .map((app) => ({ ...app, fromPrice: pricing.sizes.find((s) => s.id === app.minSize)?.price ?? app.fromPrice }));
        })
      : http("/apps"),
};

export const orderApi = {
  options: (): Promise<OrderOptions> =>
    USE_MOCKS
      ? mock(({ now }) => {
          const p = admin.getAdminDb(now).pricing;
          return {
            ...db.ORDER_OPTIONS,
            sizes: p.sizes.filter((s) => s.enabled).map((s) => without(s, "enabled")),
            regions: p.regions.filter((r) => r.enabled).map((r) => without(r, "enabled")),
            trialDays: p.trialDays,
          };
        })
      : http("/order/options"),
};

export const usageApi = {
  summary: (): Promise<UsageSummary> =>
    USE_MOCKS
      ? mock(({ scenario, now }) => (scenario === "empty" ? mockEmptyUsage(now) : mockUsage(now)))
      : http("/usage/summary"),
};

export const billingApi = {
  summary: (): Promise<BillingSummary> =>
    USE_MOCKS
      ? mock(({ scenario, now }) => {
          const list = scenario === "empty" ? [] : db.getDb(now).instances;
          return { currency: "USD", monthlyTotal: list.reduce((s, i) => s + i.monthlyPrice, 0), nextInvoiceAt: db.nextFirst(now) };
        })
      : http("/billing/summary"),

  details: (): Promise<BillingDetails> =>
    USE_MOCKS
      ? mock(({ scenario, now }) =>
          scenario === "empty" ? { currency: "USD", paymentMethod: null, lines: [], invoices: [] } : db.billingDetails(db.getDb(now), now),
        )
      : http("/billing"),

  /** URL of the payment provider's portal (change card, download invoices). */
  portalUrl: (): Promise<string> => (USE_MOCKS ? mock(() => "#") : http("/billing/portal")),
};

export const activityApi = {
  /** Recent events across all instances and billing, newest first. */
  list: (): Promise<ActivityEvent[]> =>
    USE_MOCKS ? mock(({ scenario, now }) => (scenario === "empty" ? [] : mockActivity(now))) : http("/activity"),
};

export const accountApi = {
  me: (): Promise<Account> =>
    USE_MOCKS ? mock(() => ({ ...mockAccount, name: acct.getSettings().name, email: acct.getSettings().email })) : http("/me"),
};

// Auth maps onto Clerk custom flows when live (signIn.create, signUp.create, prepare/attemptVerification,
// reset_password_email_code). Only this block changes then.
export const authApi = {
  signIn: (email: string, password: string): Promise<AuthStep> =>
    USE_MOCKS ? mock(() => acct.signIn(email, password)) : http("/auth/sign-in", { method: "POST", body: JSON.stringify({ email, password }) }),
  /** Redirects to Google; resolves when the mock "returns". */
  google: (): Promise<AuthStep> => (USE_MOCKS ? mock(() => ({ next: "done" as const })) : http("/auth/google", { method: "POST" })),
  signUp: (input: SignUpInput): Promise<AuthStep> =>
    USE_MOCKS ? mock(() => acct.signUp(input)) : http("/auth/sign-up", { method: "POST", body: JSON.stringify(input) }),
  /** Checks the 6-digit code emailed for sign-up or two-factor sign-in. */
  verify: (email: string, code: string): Promise<void> =>
    USE_MOCKS ? mock(() => acct.checkCode(code)) : http("/auth/verify", { method: "POST", body: JSON.stringify({ email, code }) }),
  resendCode: (email: string): Promise<void> =>
    USE_MOCKS ? mock(() => undefined) : http("/auth/resend", { method: "POST", body: JSON.stringify({ email }) }),
  /** Emails a reset code. Always resolves, so it does not reveal whether the email has an account. */
  forgotPassword: (email: string): Promise<void> =>
    USE_MOCKS ? mock(() => undefined) : http("/auth/forgot", { method: "POST", body: JSON.stringify({ email }) }),
  resetPassword: (email: string, code: string, password: string): Promise<void> =>
    USE_MOCKS ? mock(() => acct.resetPassword(code, password)) : http("/auth/reset", { method: "POST", body: JSON.stringify({ email, code, password }) }),
  signOut: (): Promise<void> => (USE_MOCKS ? mock(() => undefined) : http("/auth/sign-out", { method: "POST" })),
};

export const settingsApi = {
  get: (): Promise<AccountSettings> => (USE_MOCKS ? mock(() => acct.getSettings()) : http("/me/settings")),
  updateProfile: (patch: Partial<Pick<AccountSettings, "name" | "email" | "timezone">>): Promise<AccountSettings> =>
    USE_MOCKS ? mock(() => acct.updateProfile(patch)) : http("/me/settings", { method: "PATCH", body: JSON.stringify(patch) }),
  changePassword: (current: string, next: string): Promise<void> =>
    USE_MOCKS ? mock(() => acct.changePassword(current, next)) : http("/me/password", { method: "POST", body: JSON.stringify({ current, next }) }),
  /** Turning on needs the 6-digit code from the authenticator app. */
  setTwoFactor: (on: boolean, code?: string): Promise<AccountSettings> =>
    USE_MOCKS ? mock(() => acct.setTwoFactor(on, code)) : http("/me/two-factor", { method: "POST", body: JSON.stringify({ on, code }) }),
  setNotifications: (n: AccountSettings["notifications"]): Promise<AccountSettings> =>
    USE_MOCKS ? mock(() => acct.setNotifications(n)) : http("/me/notifications", { method: "PUT", body: JSON.stringify(n) }),
  sessions: (): Promise<Session[]> => (USE_MOCKS ? mock(({ now }) => acct.getSessions(now)) : http("/me/sessions")),
  revokeSession: (id: string): Promise<Session[]> =>
    USE_MOCKS ? mock(({ now }) => acct.revokeSession(now, id)) : http(`/me/sessions/${enc(id)}`, { method: "DELETE" }),
  revokeOthers: (): Promise<Session[]> => (USE_MOCKS ? mock(({ now }) => acct.revokeOthers(now)) : http("/me/sessions", { method: "DELETE" })),
  /** Deletes the account. Fails while instances exist. */
  deleteAccount: (): Promise<void> =>
    USE_MOCKS
      ? mock(({ now }) => {
          if (db.getDb(now).instances.length) throw new Error("Delete your instances first.");
        })
      : http("/me", { method: "DELETE" }),
};

export { ApiError, USE_MOCKS } from "./client";

// ---- admin (staff only; the real API checks the role) -------------------------------

export const adminApi = {
  stats: (): Promise<AdminStats> => (USE_MOCKS ? mock(({ scenario, now }) => admin.stats(now, scenario === "empty")) : http("/admin/stats")),
  users: (): Promise<AdminUser[]> =>
    USE_MOCKS ? mock(({ scenario, now }) => (scenario === "empty" ? [] : admin.getAdminDb(now).users)) : http("/admin/users"),
  setUserSuspended: (id: string, suspended: boolean): Promise<AdminUser[]> =>
    USE_MOCKS
      ? mock(({ now }) => admin.setUserStatus(now, id, suspended))
      : http(`/admin/users/${enc(id)}/${suspended ? "suspend" : "unsuspend"}`, { method: "POST" }),
  instances: (): Promise<AdminInstance[]> =>
    USE_MOCKS ? mock(({ scenario, now }) => (scenario === "empty" ? [] : admin.getAdminDb(now).instances)) : http("/admin/instances"),
  jobs: (): Promise<AdminJob[]> =>
    USE_MOCKS ? mock(({ scenario, now }) => (scenario === "empty" ? [] : admin.getAdminDb(now).jobs)) : http("/admin/jobs"),
  retryJob: (id: string): Promise<AdminJob[]> =>
    USE_MOCKS ? mock(({ now }) => admin.retryJob(now, id)) : http(`/admin/jobs/${enc(id)}/retry`, { method: "POST" }),
  cancelJob: (id: string): Promise<AdminJob[]> =>
    USE_MOCKS ? mock(({ now }) => admin.cancelJob(now, id)) : http(`/admin/jobs/${enc(id)}`, { method: "DELETE" }),
  apps: (): Promise<AdminApp[]> => (USE_MOCKS ? mock(({ now }) => admin.getAdminDb(now).apps) : http("/admin/apps")),
  setAppEnabled: (id: string, enabled: boolean): Promise<AdminApp[]> =>
    USE_MOCKS
      ? mock(({ now }) => admin.setAppEnabled(now, id, enabled))
      : http(`/admin/apps/${enc(id)}`, { method: "PATCH", body: JSON.stringify({ enabled }) }),
  pricing: (): Promise<PricingConfig> => (USE_MOCKS ? mock(({ now }) => admin.getAdminDb(now).pricing) : http("/admin/pricing")),
  savePricing: (p: PricingConfig): Promise<PricingConfig> =>
    USE_MOCKS ? mock(({ now }) => admin.savePricing(now, p)) : http("/admin/pricing", { method: "PUT", body: JSON.stringify(p) }),
};
