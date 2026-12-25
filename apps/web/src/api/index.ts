// One function per endpoint. Each returns the same typed promise in mock and real mode.
// Stores call these; components never do. Going live = fill in the http() side only.
import { getMockBilling, http, mock, setMockBilling, USE_API, USE_MOCKS, USE_CLERK } from "./client";
import { mockAccount, mockActivity, mockEmptyUsage, mockUsage } from "@/mocks/data";
import * as acct from "@/mocks/account";
import * as team from "@/mocks/team";
import { clerkAccount, clerkAuth } from "./auth-clerk";
import { clerkTeam } from "./team-clerk";
import * as admin from "@/mocks/admin";
import * as db from "@/mocks/db";
import * as sales from "@/mocks/orders";
import * as tpl from "@/mocks/templates";
import { checkTemplate, templateFromCommand } from "@vps/templates";
import { SIZE_ORDER } from "@/lib/format";
import type {
  ServerOverview,
  ServerSettings,
  AdminApp,
  AdminAppDetail,
  TemplateCheck,
  TemplateStatus,
  AdminInstance,
  AdminInstanceDetail,
  AdminJob,
  AdminJobDetail,
  AdminStats,
  AdminUser,
  AdminUserDetail,
  AuditEntry,
  PricingConfig,
  Provider,
  Account,
  AccountSettings,
  AuthStep,
  InviteTicket,
  Team,
  TeamRole,
  TeamSummary,
  Session,
  SignUpInput,
  TwoFactorSetup,
  NotificationPrefs,
  ActivityEvent,
  AppNotification,
  Backup,
  BackupSchedule,
  AdminBackups,
  BackupStorage,
  BackupStorageInput,
  BackupStorageTest,
  BillingDetails,
  BillingSummary,
  CatalogApp,
  CheckoutSession,
  Coupon,
  CouponInput,
  CreateInstanceInput,
  CreateInstanceResult,
  CreditInfo,
  CreditSettings,
  Quote,
  QuoteRequest,
  TestCardInput,
  TestControl,
  Domain,
  EnvVar,
  Instance,
  InstanceMetrics,
  Job,
  LogLine,
  OrderOptions,
  SizeId,
  UsageSummary,
} from "@vps/types";

const enc = encodeURIComponent;
/** Endpoints apps/api already serves: real whenever the API is configured (see USE_API), else as before. */
const MOCK_LIVE = USE_MOCKS && !USE_API;
/** Orders, billing and checkout are real once the API is live, but there are no real servers until Phase 3: tabs that need one say so. */
export const ORDERS_ONLY = USE_API;

/** Mock only: when the dev panel says billing is suspended, every live instance shows as paused for payment. */
function billed(i: Instance): Instance {
  if (getMockBilling() !== "suspended" || !["running", "stopped"].includes(i.status) || i.activeJob) return i;
  return { ...i, status: "suspended", suspendedReason: "payment", health: "unknown", downSince: undefined };
}

/** Plans, prices and stock customers can order: from our API once it is live, else the mock catalog. */
function orderChoices(): Promise<OrderOptions> {
  return MOCK_LIVE ? mock(({ scenario, now }) => (scenario === "empty" ? { ...admin.saleOptions(now), plans: [] } : admin.saleOptions(now))) : http("/order/options");
}

/** Cheapest monthly price of any plan big enough for the app. */
function fromPrice(o: OrderOptions, min: SizeId, fallback: number) {
  const prices = o.plans.filter((p) => SIZE_ORDER.indexOf(p.size) >= SIZE_ORDER.indexOf(min)).map((p) => p.prices[1]);
  return prices.length ? Math.min(...prices) : fallback;
}

export const instancesApi = {
  list: (): Promise<Instance[]> =>
    MOCK_LIVE ? mock(({ scenario, now }) => (scenario === "empty" ? [] : db.getDb(now).instances.map(billed))) : http("/instances"),

  get: (id: string): Promise<Instance> =>
    MOCK_LIVE
      ? mock(({ scenario, now }) => {
          if (scenario === "empty") throw new db.NotFound("That instance does not exist.");
          return billed(db.findInstance(db.getDb(now), id));
        })
      : http(`/instances/${enc(id)}`),

  /** Orders a new instance: pay at the checkout page, or done at once when a card is on file or nothing is due. */
  create: async (input: CreateInstanceInput): Promise<CreateInstanceResult> => {
    // the server runs on the customer's clock
    if (!MOCK_LIVE) return http("/instances", { method: "POST", body: JSON.stringify({ ...input, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }) });
    const options = await orderChoices();
    return mock(({ now }) => sales.placeOrder(now, input, options));
  },

  /** Deletes the server and its backups. Cannot be undone. */
  remove: (id: string): Promise<void> =>
    MOCK_LIVE ? mock(({ now }) => db.deleteInstance(db.getDb(now), id)) : http(`/instances/${enc(id)}`, { method: "DELETE" }),

  /** Restarts the app and resolves with the instance's new state. */
  restart: (id: string): Promise<Instance> =>
    MOCK_LIVE ? mock(({ now }) => db.restartInstance(db.getDb(now), id)) : http(`/instances/${enc(id)}/restart`, { method: "POST" }),

  /** Backs up, then installs `updateAvailable.to`. Resolves with the job to watch. */
  update: (id: string): Promise<Job> =>
    USE_MOCKS ? mock(({ now }) => db.startUpdate(db.getDb(now), now, id)) : http(`/instances/${enc(id)}/update`, { method: "POST" }),

  /** Stops the app and powers off the server. The server is kept (and billed). Resolves with the job to watch. */
  stop: (id: string): Promise<Job> =>
    MOCK_LIVE ? mock(({ now }) => db.stopInstance(db.getDb(now), now, id)) : http(`/instances/${enc(id)}/stop`, { method: "POST" }),

  start: (id: string): Promise<Job> =>
    MOCK_LIVE ? mock(({ now }) => db.startInstance(db.getDb(now), now, id)) : http(`/instances/${enc(id)}/start`, { method: "POST" }),

  /** Backs up and moves the app to a server of `size`. The new price applies from the next invoice. */
  resize: async (id: string, size: SizeId): Promise<Job> => {
    if (!USE_MOCKS) return http(`/instances/${enc(id)}/resize`, { method: "POST", body: JSON.stringify({ size }) });
    const options = await orderChoices();
    return mock(({ now }) => db.startResize(db.getDb(now), now, id, size, options));
  },

  /** Cancels at the end of the paid period. The server keeps running until then. */
  cancel: (id: string): Promise<Instance> =>
    MOCK_LIVE ? mock(({ now }) => db.cancelInstance(db.getDb(now), now, id)) : http(`/instances/${enc(id)}/cancel`, { method: "POST" }),

  /** Undoes a cancellation before it takes effect. */
  resume: (id: string): Promise<Instance> =>
    MOCK_LIVE ? mock(({ now }) => db.resumeInstance(db.getDb(now), id)) : http(`/instances/${enc(id)}/resume`, { method: "POST" }),

  /** Order again in another location, after a server could not be created. */
  retry: (id: string, region: string): Promise<Instance> => {
    if (!MOCK_LIVE) return http(`/instances/${enc(id)}/retry`, { method: "POST", body: JSON.stringify({ region }) });
    return orderChoices().then((options) => mock(({ now }) => db.retryInstance(db.getDb(now), now, id, region, options)));
  },
  /** Money back for an order that could not be set up; the instance is removed. */
  refund: (id: string): Promise<void> =>
    MOCK_LIVE ? mock(({ now }) => db.refundInstance(db.getDb(now), id)) : http<{ ok: true }>(`/instances/${enc(id)}/refund`, { method: "POST" }).then(() => undefined),

  metrics: (id: string): Promise<InstanceMetrics> =>
    MOCK_LIVE
      ? mock(({ now }) => {
          const m = db.metrics(db.getDb(now), id);
          // paused for payment: nothing is serving
          if (billed(db.findInstance(db.getDb(now), id)).status !== "suspended") return m;
          return { ...m, cpuPercent: 0, memoryUsedGb: 0, answered24h: m.answered24h.map((v, n) => (n === m.answered24h.length - 1 ? 0 : v)) };
        })
      : http(`/instances/${enc(id)}/metrics`),

  logs: (id: string): Promise<LogLine[]> =>
    MOCK_LIVE ? mock(({ now }) => db.logs(db.getDb(now), now, id)) : http(`/instances/${enc(id)}/logs`),
};

export const backupsApi = {
  list: (id: string): Promise<Backup[]> =>
    MOCK_LIVE ? mock(({ now }) => (db.findInstance(db.getDb(now), id), db.getDb(now).backups[id] ?? [])) : http(`/instances/${enc(id)}/backups`),

  /** Starts a manual backup. Resolves with the job to watch. */
  create: (id: string): Promise<Job> =>
    MOCK_LIVE ? mock(({ now }) => db.startBackup(db.getDb(now), now, id)) : http(`/instances/${enc(id)}/backups`, { method: "POST" }),

  /** Short-lived signed link to the backup archive (.tar.gz). */
  downloadUrl: (id: string, backupId: string): Promise<string> =>
    USE_MOCKS
      ? mock(({ now }) => {
          db.findInstance(db.getDb(now), id);
          return `#download-${backupId}`;
        })
      : http(`/instances/${enc(id)}/backups/${enc(backupId)}/download`),

  schedule: (id: string): Promise<BackupSchedule> =>
    MOCK_LIVE ? mock(({ now }) => db.backupSchedule(db.getDb(now), id)) : http(`/instances/${enc(id)}/backups/schedule`),

  saveSchedule: (id: string, s: BackupSchedule): Promise<BackupSchedule> =>
    MOCK_LIVE
      ? mock(({ now }) => db.saveBackupSchedule(db.getDb(now), id, s))
      : http(`/instances/${enc(id)}/backups/schedule`, { method: "PUT", body: JSON.stringify(s) }),

  /** Takes a safety backup, then restores `backupId`. Resolves with the job to watch. */
  restore: (id: string, backupId: string): Promise<Job> =>
    MOCK_LIVE
      ? mock(({ now }) => db.startRestore(db.getDb(now), now, id, backupId))
      : http(`/instances/${enc(id)}/backups/${enc(backupId)}/restore`, { method: "POST" }),
};

export const envApi = {
  get: (id: string): Promise<EnvVar[]> =>
    MOCK_LIVE ? mock(({ now }) => (db.findInstance(db.getDb(now), id), db.getDb(now).env[id] ?? [])) : http(`/instances/${enc(id)}/env`),

  /** Replaces the user-owned variables and restarts the app. Managed variables are ignored. */
  save: (id: string, vars: EnvVar[]): Promise<EnvVar[]> =>
    MOCK_LIVE ? mock(({ now }) => db.saveEnv(db.getDb(now), id, vars)) : http(`/instances/${enc(id)}/env`, { method: "PUT", body: JSON.stringify(vars) }),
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
  get: (jobId: string): Promise<Job> => (MOCK_LIVE ? mock(({ now }) => db.getJob(db.getDb(now), jobId)) : http(`/jobs/${enc(jobId)}`)),
};

export const appsApi = {
  /** Every app customers may see, including ones that cannot be ordered yet (`available` false). */
  list: async (): Promise<CatalogApp[]> => {
    if (!MOCK_LIVE) return http("/apps");
    const options = await orderChoices();
    return mock(({ scenario, now }) => (scenario === "empty" ? [] : tpl.customerApps(now).map((app) => ({ ...app, fromPrice: fromPrice(options, app.minSize, app.fromPrice) }))));
  },
};

export const orderApi = {
  options: orderChoices,
  /** The total for a choice, with a promo code and any credit. */
  quote: async (req: QuoteRequest): Promise<Quote> => {
    if (!MOCK_LIVE) return http("/order/quote", { method: "POST", body: JSON.stringify(req) });
    const options = await orderChoices();
    return mock(({ now }) => sales.quote(now, req, options).quote);
  },
};

/** The test checkout page (fake payments: no money moves). */
export const checkoutApi = {
  get: (id: string): Promise<CheckoutSession> => (MOCK_LIVE ? mock(({ now }) => sales.session(now, id)) : http(`/test-pay/sessions/${enc(id)}`)),
  pay: async (id: string, card: TestCardInput): Promise<{ instanceId: string }> => {
    if (!MOCK_LIVE) return http(`/test-pay/sessions/${enc(id)}/pay`, { method: "POST", body: JSON.stringify(card) });
    const options = await orderChoices();
    return mock(({ now }) => sales.pay(now, id, card, options));
  },
  cancel: (id: string): Promise<void> => (MOCK_LIVE ? mock(({ now }) => sales.cancelCheckout(now, id)) : http(`/test-pay/sessions/${enc(id)}/cancel`, { method: "POST" })),
};

export const creditApi = {
  /** The credit the signed-in person can still use, or null. */
  mine: (): Promise<CreditInfo | null> => (MOCK_LIVE ? mock(({ scenario, now }) => (scenario === "empty" ? null : sales.myCredit(now))) : http("/me/credit")),
};

export const usageApi = {
  summary: (): Promise<UsageSummary> =>
    MOCK_LIVE
      ? mock(({ scenario, now }) => (scenario === "empty" ? mockEmptyUsage(now) : mockUsage(now)))
      : http("/usage/summary"),
};

export const billingApi = {
  summary: (): Promise<BillingSummary> =>
    MOCK_LIVE
      ? mock(({ scenario, now }) => {
          const list = scenario === "empty" ? [] : db.getDb(now).instances;
          return { currency: "USD", monthlyTotal: list.reduce((s, i) => s + i.monthlyPrice, 0), nextInvoiceAt: db.nextFirst(now) };
        })
      : http("/billing/summary"),

  details: (): Promise<BillingDetails> =>
    MOCK_LIVE
      ? mock(({ scenario, now }) =>
          scenario === "empty"
            ? { state: "ok", currency: "USD", paymentMethod: null, lines: [], invoices: [] }
            : db.billingDetails(db.getDb(now), now, getMockBilling()),
        )
      : http("/billing"),

  /** URL of the payment provider's portal (change card, download invoices). */
  portalUrl: (): Promise<string> => (USE_MOCKS ? mock(() => "#") : http("/billing/portal")),

  /** Saves a test card and pays anything owed with it. Paused instances start again when that succeeds. */
  saveCard: (input: TestCardInput): Promise<void> =>
    MOCK_LIVE
      ? mock(({ now }) => {
          sales.saveCard(now, input);
          setMockBilling("ok");
        })
      : http<{ ok: true }>("/test-pay/card", { method: "POST", body: JSON.stringify(input) }).then(() => undefined),

  /** Test payments only: makes time pass or something fail, for this team. */
  testControl: (action: TestControl): Promise<void> =>
    MOCK_LIVE
      ? mock(({ now }) => {
          if (action === "fail_server") sales.failNextServer(now);
          else if (action === "expire_credit") sales.expireCredit(now);
          else if (action === "fail_charge") sales.failNextCharge(now);
          else if (action === "renew") {
            if (sales.chargeFails(now)) setMockBilling("past_due");
          } else if (getMockBilling() === "past_due") setMockBilling("suspended");
        })
      : http<{ ok: true }>("/test-pay/controls", { method: "POST", body: JSON.stringify({ action }) }).then(() => undefined),
};

export const notificationsApi = {
  list: (): Promise<AppNotification[]> =>
    MOCK_LIVE ? mock(({ scenario, now }) => (scenario === "empty" ? [] : db.getDb(now).notifications)) : http("/notifications"),
  /** Marks the given ids read, or all when `ids` is omitted. */
  markRead: (ids?: string[]): Promise<AppNotification[]> =>
    MOCK_LIVE
      ? mock(({ now }) => db.markNotificationsRead(db.getDb(now), ids))
      : http("/notifications/read", { method: "POST", body: JSON.stringify({ ids }) }),
};

export const activityApi = {
  /** Recent events across all instances and billing, newest first. */
  list: (): Promise<ActivityEvent[]> =>
    MOCK_LIVE ? mock(({ scenario, now }) => (scenario === "empty" ? [] : mockActivity(now))) : http("/activity"),
};

export const accountApi = {
  me: (): Promise<Account> =>
    USE_CLERK ? clerkAccount.me() : USE_MOCKS ? mock(() => ({ ...mockAccount, name: acct.getSettings().name, email: acct.getSettings().email })) : http("/me"),
};

// Auth runs on Clerk custom flows when USE_CLERK (see auth-clerk.ts), otherwise on the mock rules.
const A = USE_CLERK ? clerkAuth : null;
export const authApi = {
  signIn: (email: string, password: string): Promise<AuthStep> =>
    A ? A.signIn(email, password) : USE_MOCKS ? mock(() => acct.signIn(email, password)) : http("/auth/sign-in", { method: "POST", body: JSON.stringify({ email, password }) }),
  /** Redirects to Google; resolves when the mock "returns". */
  google: (): Promise<AuthStep> => (A ? A.google() : USE_MOCKS ? mock(() => ({ next: "done" as const })) : http("/auth/google", { method: "POST" })),
  /** Back from Google on /sso-callback: finishes sign-in, or sign-up for a first-time Google user. */
  finishGoogle: (): Promise<void> => (A ? A.finishGoogle() : mock(() => undefined)),
  signUp: (input: SignUpInput): Promise<AuthStep> =>
    A ? A.signUp(input) : USE_MOCKS ? mock(() => acct.signUp(input)) : http("/auth/sign-up", { method: "POST", body: JSON.stringify(input) }),
  /** Checks the 6-digit code emailed for sign-up or two-factor sign-in. */
  verify: (email: string, code: string): Promise<void> =>
    A ? A.verify(email, code) : USE_MOCKS ? mock(() => acct.checkCode(code)) : http("/auth/verify", { method: "POST", body: JSON.stringify({ email, code }) }),
  resendCode: (email: string): Promise<void> =>
    A ? A.resendCode() : USE_MOCKS ? mock(() => undefined) : http("/auth/resend", { method: "POST", body: JSON.stringify({ email }) }),
  /** Emails a reset code. Always resolves, so it does not reveal whether the email has an account. */
  forgotPassword: (email: string): Promise<void> =>
    A ? A.forgotPassword(email) : USE_MOCKS ? mock(() => undefined) : http("/auth/forgot", { method: "POST", body: JSON.stringify({ email }) }),
  resetPassword: (email: string, code: string, password: string): Promise<void> =>
    A ? A.resetPassword(email, code, password) : USE_MOCKS ? mock(() => acct.resetPassword(code, password)) : http("/auth/reset", { method: "POST", body: JSON.stringify({ email, code, password }) }),
  /** Invitation email link (`__clerk_ticket`). New people pass a name and password. */
  acceptInvite: (invite: InviteTicket, input?: { name: string; password: string }): Promise<void> =>
    A ? A.acceptInvite(invite, input) : mock(() => undefined),
  signOut: (): Promise<void> => (A ? A.signOut() : USE_MOCKS ? mock(() => undefined) : http("/auth/sign-out", { method: "POST" })),
};

// Teams: Clerk Organizations when USE_CLERK (see team-clerk.ts), otherwise mocks/team.ts.
const T = USE_CLERK ? clerkTeam : null;
export const teamApi = {
  list: (): Promise<TeamSummary[]> => (T ? T.list() : mock(({ now }) => team.list(now))),
  current: (): Promise<Team> => (T ? T.current() : mock(({ now }) => team.current(now))),
  create: (name: string): Promise<void> => (T ? T.create(name) : mock(({ now }) => team.create(now, name))),
  switchTo: (id: string): Promise<void> => (T ? T.switchTo(id) : mock(({ now }) => team.switchTo(now, id))),
  rename: (name: string): Promise<Team> => (T ? T.rename(name) : mock(({ now }) => team.rename(now, name))),
  invite: (email: string, role: TeamRole): Promise<Team> => (T ? T.invite(email, role) : mock(({ now }) => team.invite(now, email, role))),
  revokeInvite: (id: string): Promise<Team> => (T ? T.revokeInvite(id) : mock(({ now }) => team.revokeInvite(now, id))),
  setRole: (userId: string, role: TeamRole): Promise<Team> => (T ? T.setRole(userId, role) : mock(({ now }) => team.setRole(now, userId, role))),
  remove: (userId: string): Promise<Team> => (T ? T.remove(userId) : mock(({ now }) => team.remove(now, userId))),
  leave: (): Promise<void> => (T ? T.leave() : mock(({ now }) => team.leave(now))),
};

/** Mock settings with Clerk name/email/two-step, and email preferences from our API once it is live. */
async function liveSettings(): Promise<AccountSettings> {
  const [base, notifications] = await Promise.all([
    mock(() => acct.getSettings()).then(clerkAccount.settings),
    USE_API ? http<NotificationPrefs>("/me/notifications") : Promise.resolve(null),
  ]);
  return notifications ? { ...base, notifications } : base;
}

const MOCK_BACKUP_CODES = ["k7m2-q9xd", "p4wz-8hnc", "t2rv-6jbe", "f9ua-3sml", "x5ck-7pdq", "h8ne-2gwt", "c3yb-9vkf", "m6dr-4zah"];

export const settingsApi = {
  get: (): Promise<AccountSettings> =>
    USE_CLERK ? liveSettings() : USE_MOCKS ? mock(() => acct.getSettings()) : http("/me/settings"),
  updateProfile: (patch: Partial<Pick<AccountSettings, "name" | "email" | "timezone">>): Promise<AccountSettings> =>
    USE_CLERK
      ? (async () => {
          if (patch.email) throw new Error("Changing your email is not available yet.");
          if (patch.name) await clerkAccount.rename(patch.name);
          return clerkAccount.settings(acct.updateProfile({ timezone: patch.timezone }));
        })()
      : USE_MOCKS ? mock(() => acct.updateProfile(patch)) : http("/me/settings", { method: "PATCH", body: JSON.stringify(patch) }),
  changePassword: (current: string, next: string): Promise<void> =>
    USE_CLERK ? clerkAccount.changePassword(current, next) : USE_MOCKS ? mock(() => acct.changePassword(current, next)) : http("/me/password", { method: "POST", body: JSON.stringify({ current, next }) }),
  /** Authenticator-app setup: the secret to scan as a QR code (mock: a fixed demo key). */
  startTwoFactor: (): Promise<TwoFactorSetup> =>
    USE_CLERK
      ? clerkAccount.startTwoFactor()
      : mock(() => ({ uri: "otpauth://totp/YourBrand:you?secret=JBSWY3DPEHPK3PXP&issuer=YourBrand", secret: "JBSWY3DPEHPK3PXP" })),
  /** Turning on needs the 6-digit code from the authenticator app; returns backup codes when there are new ones. */
  setTwoFactor: async (on: boolean, code?: string): Promise<{ settings: AccountSettings; backupCodes: string[] }> => {
    if (USE_CLERK) {
      const backupCodes = await clerkAccount.setTwoFactor(on, code);
      return { settings: await liveSettings(), backupCodes };
    }
    return mock(() => ({ settings: acct.setTwoFactor(on, code), backupCodes: on ? MOCK_BACKUP_CODES : [] }));
  },
  setNotifications: async (n: NotificationPrefs): Promise<AccountSettings> => {
    if (USE_API) {
      await http<NotificationPrefs>("/me/notifications", { method: "PUT", body: JSON.stringify(n) });
      return liveSettings();
    }
    return USE_MOCKS ? mock(() => acct.setNotifications(n)) : http("/me/notifications", { method: "PUT", body: JSON.stringify(n) });
  },
  sessions: (): Promise<Session[]> => (USE_CLERK ? clerkAccount.sessions() : USE_MOCKS ? mock(({ now }) => acct.getSessions(now)) : http("/me/sessions")),
  revokeSession: (id: string): Promise<Session[]> =>
    USE_CLERK ? clerkAccount.revokeSession(id) : USE_MOCKS ? mock(({ now }) => acct.revokeSession(now, id)) : http(`/me/sessions/${enc(id)}`, { method: "DELETE" }),
  /** Starts a full export (account data, invoices, latest backup of every instance). A download link is emailed when ready. */
  requestExport: (): Promise<{ email: string }> =>
    USE_MOCKS ? mock(() => ({ email: acct.getSettings().email })) : http("/me/export", { method: "POST" }),
  revokeOthers: (): Promise<Session[]> => (USE_CLERK ? clerkAccount.revokeOthers() : USE_MOCKS ? mock(({ now }) => acct.revokeOthers(now)) : http("/me/sessions", { method: "DELETE" })),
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
  apps: (): Promise<AdminApp[]> => (MOCK_LIVE ? mock(({ scenario, now }) => (scenario === "empty" ? [] : [...tpl.adminApps(now)])) : http("/admin/apps")),
  setAppEnabled: (id: string, enabled: boolean): Promise<AdminApp[]> =>
    MOCK_LIVE ? mock(({ now }) => tpl.setEnabled(now, id, enabled)) : http(`/admin/apps/${enc(id)}`, { method: "PATCH", body: JSON.stringify({ enabled }) }),
  app: (id: string): Promise<AdminAppDetail> => (MOCK_LIVE ? mock(({ now }) => tpl.detail(now, id)) : http(`/admin/apps/${enc(id)}`)),
  checkTemplate: (text: string): Promise<TemplateCheck> =>
    MOCK_LIVE ? mock(() => checkTemplate(text)) : http("/admin/templates/check", { method: "POST", body: JSON.stringify({ text }) }),
  templateFromCommand: (command: string): Promise<{ text: string; ignored: string[] }> =>
    MOCK_LIVE ? mock(() => templateFromCommand(command)) : http("/admin/templates/from-command", { method: "POST", body: JSON.stringify({ command }) }),
  createApp: (text: string): Promise<AdminAppDetail> =>
    MOCK_LIVE ? mock(({ now }) => tpl.createApp(now, text)) : http("/admin/apps", { method: "POST", body: JSON.stringify({ text }) }),
  newVersion: (appId: string, text: string): Promise<AdminAppDetail> =>
    MOCK_LIVE ? mock(({ now }) => tpl.newVersion(now, appId, text)) : http(`/admin/apps/${enc(appId)}/versions`, { method: "POST", body: JSON.stringify({ text }) }),
  saveVersion: (versionId: string, text: string): Promise<AdminAppDetail> =>
    MOCK_LIVE ? mock(({ now }) => tpl.saveVersion(now, versionId, text)) : http(`/admin/versions/${enc(versionId)}`, { method: "PUT", body: JSON.stringify({ text }) }),
  setVersionStatus: (versionId: string, status: TemplateStatus): Promise<AdminAppDetail> =>
    MOCK_LIVE ? mock(({ now }) => tpl.setStatus(now, versionId, status)) : http(`/admin/versions/${enc(versionId)}/status`, { method: "POST", body: JSON.stringify({ status }) }),
  testVersion: (versionId: string): Promise<AdminAppDetail> =>
    MOCK_LIVE ? mock(({ now }) => tpl.testVersion(now, versionId)) : http(`/admin/versions/${enc(versionId)}/test`, { method: "POST" }),
  pricing: (): Promise<PricingConfig> => (MOCK_LIVE ? mock(({ now }) => admin.getAdminDb(now).pricing) : http("/admin/pricing")),
  user: (id: string): Promise<AdminUserDetail> => (USE_MOCKS ? mock(({ now }) => admin.userDetail(now, id)) : http(`/admin/users/${enc(id)}`)),
  /** Records the start of a read-only "view as" session in the audit log. */
  viewAs: (id: string): Promise<void> =>
    USE_MOCKS ? mock(({ now }) => admin.logViewAs(now, id)) : http(`/admin/users/${enc(id)}/view-as`, { method: "POST" }),
  instance: (id: string): Promise<AdminInstanceDetail> =>
    USE_MOCKS ? mock(({ now }) => admin.instanceDetail(now, id)) : http(`/admin/instances/${enc(id)}`),
  setInstanceSuspended: (id: string, suspended: boolean): Promise<AdminInstanceDetail> =>
    USE_MOCKS
      ? mock(({ now }) => admin.setInstanceSuspended(now, id, suspended))
      : http(`/admin/instances/${enc(id)}/${suspended ? "suspend" : "unsuspend"}`, { method: "POST" }),
  /** Hard reboot through the provider API (when the agent is unreachable). */
  rebootServer: (id: string): Promise<AdminInstanceDetail> =>
    USE_MOCKS ? mock(({ now }) => admin.rebootServer(now, id)) : http(`/admin/instances/${enc(id)}/reboot`, { method: "POST" }),
  job: (id: string): Promise<AdminJobDetail> => (USE_MOCKS ? mock(({ now }) => admin.jobDetail(now, id)) : http(`/admin/jobs/${enc(id)}`)),
  audit: (): Promise<AuditEntry[]> =>
    USE_MOCKS ? mock(({ scenario, now }) => (scenario === "empty" ? [] : admin.getAdminDb(now).audit)) : http("/admin/audit"),
  servers: (): Promise<ServerOverview> => (MOCK_LIVE ? mock(({ scenario, now }) => admin.servers(now, scenario === "empty")) : http("/admin/servers")),
  saveServerSettings: (s: ServerSettings): Promise<ServerOverview> =>
    MOCK_LIVE ? mock(({ now }) => admin.saveServerSettings(now, s)) : http("/admin/servers/settings", { method: "PUT", body: JSON.stringify(s) }),
  backups: (): Promise<AdminBackups> => (MOCK_LIVE ? mock(({ scenario, now }) => admin.adminBackups(now, scenario === "empty")) : http("/admin/backups")),
  saveBackupStorage: (b: BackupStorageInput): Promise<BackupStorage> =>
    MOCK_LIVE ? mock(() => admin.saveBackupStorage(b)) : http("/admin/backup-storage", { method: "PUT", body: JSON.stringify(b) }),
  testBackupStorage: (b: BackupStorageInput): Promise<BackupStorageTest> =>
    MOCK_LIVE ? mock(() => admin.testBackupStorage(b)) : http("/admin/backup-storage/test", { method: "POST", body: JSON.stringify(b) }),
  providers: (): Promise<Provider[]> => (USE_MOCKS ? mock(({ now }) => admin.getAdminDb(now).providers) : http("/admin/providers")),
  setRegionEnabled: (providerId: string, code: string, enabled: boolean): Promise<Provider[]> =>
    USE_MOCKS
      ? mock(({ now }) => admin.setRegionEnabled(now, providerId, code, enabled))
      : http(`/admin/providers/${enc(providerId)}/regions/${enc(code)}`, { method: "PATCH", body: JSON.stringify({ enabled }) }),
  setProviderPaused: (providerId: string, paused: boolean): Promise<Provider[]> =>
    USE_MOCKS
      ? mock(({ now }) => admin.setProviderPaused(now, providerId, paused))
      : http(`/admin/providers/${enc(providerId)}`, { method: "PATCH", body: JSON.stringify({ paused }) }),
  coupons: (): Promise<Coupon[]> => (MOCK_LIVE ? mock(({ scenario, now }) => (scenario === "empty" ? [] : sales.listCoupons(now))) : http("/admin/coupons")),
  /** Creates a coupon (`id` null) or changes one. Resolves with the whole list. */
  saveCoupon: (id: string | null, c: CouponInput): Promise<Coupon[]> =>
    MOCK_LIVE ? mock(({ now }) => sales.saveCoupon(now, id, c)) : http(id ? `/admin/coupons/${enc(id)}` : "/admin/coupons", { method: id ? "PUT" : "POST", body: JSON.stringify(c) }),
  credit: (): Promise<CreditSettings> => (MOCK_LIVE ? mock(({ now }) => sales.creditSettings(now)) : http("/admin/credit")),
  saveCredit: (c: CreditSettings): Promise<CreditSettings> =>
    MOCK_LIVE ? mock(({ now }) => sales.saveCreditSettings(now, c)) : http("/admin/credit", { method: "PUT", body: JSON.stringify(c) }),
  grantCredit: (email: string, amount: number, days: number): Promise<void> =>
    MOCK_LIVE ? mock(({ now }) => sales.grantCredit(now, email, amount, days)) : http<{ ok: true }>("/admin/credit/grant", { method: "POST", body: JSON.stringify({ email, amount, days }) }).then(() => undefined),
  savePricing: (p: PricingConfig): Promise<PricingConfig> =>
    MOCK_LIVE ? mock(({ now }) => admin.savePricing(now, p)) : http("/admin/pricing", { method: "PUT", body: JSON.stringify(p) }),
};
