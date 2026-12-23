// Zustand stores: the only data source for components.
import {
  adminApi,
  accountApi,
  activityApi,
  authApi,
  settingsApi,
  appsApi,
  backupsApi,
  billingApi,
  checkoutApi,
  creditApi,
  domainsApi,
  envApi,
  instancesApi,
  jobsApi,
  notificationsApi,
  orderApi,
  teamApi,
  usageApi,
} from "@/api";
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
  AppNotification,
  AuditEntry,
  BackupSchedule,
  AdminBackups,
  BackupStorageInput,
  BackupStorageTest,
  PricingConfig,
  Provider,
  SizeId,
  Account,
  AccountSettings,
  Session,
  ActivityEvent,
  Backup,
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
  TestCardInput, TestControl,
  Domain,
  EnvVar,
  Instance,
  InstanceMetrics,
  Job,
  LogLine,
  OrderOptions,
  UsageSummary,
  InviteTicket,
  Team,
  TeamRole,
  TeamSummary,
  TwoFactorSetup,
} from "@vps/types";
import { create } from "zustand";
import { createKeyedResource, createResource, reloadAll as reloadAllStores } from "./resource";
import { errText } from "./toast";

const reloadAllReset = () => void reloadAllStores({ reset: true });

export { IDLE, reloadAll, type Entry, type LoadStatus } from "./resource";
export { errText, toast, useToasts } from "./toast";
/** Orders are real but there are no servers yet: tabs that need one say so. */
export { ORDERS_ONLY } from "@/api";

// ---- account-wide ----------------------------------------------------------

export const useInstances = createResource<
  Instance[],
  {
    restarting: Record<string, boolean>;
    restart: (id: string) => Promise<Instance>;
    create: (input: CreateInstanceInput) => Promise<CreateInstanceResult>;
    remove: (id: string) => Promise<void>;
    upsert: (i: Instance) => void;
  }
>(instancesApi.list, (set, get) => ({
  restarting: {},
  upsert: (i) => {
    const list = get().data ?? [];
    set({ data: list.some((x) => x.id === i.id) ? list.map((x) => (x.id === i.id ? i : x)) : [...list, i] });
    useInstance.getState().put(i.id, i);
  },
  restart: async (id) => {
    set({ restarting: { ...get().restarting, [id]: true } });
    try {
      const i = await instancesApi.restart(id);
      get().upsert(i);
      return i;
    } finally {
      const rest = { ...get().restarting };
      delete rest[id];
      set({ restarting: rest });
    }
  },
  remove: async (id) => {
    await instancesApi.remove(id);
    set({ data: (get().data ?? []).filter((i) => i.id !== id) });
    useBilling.getState().load();
  },
  create: async (input) => {
    const result = await instancesApi.create(input);
    if (result.next === "done") {
      get().upsert(result.instance);
      if (result.instance.activeJob) watchJob(result.instance.activeJob.id);
      useBilling.getState().load();
      useCredit.getState().load();
    }
    return result;
  },
}));

export const useUsage = createResource<UsageSummary>(usageApi.summary);
export const useBilling = createResource<BillingSummary>(billingApi.summary);
export const useBillingDetails = createResource<
  BillingDetails,
  { saveCard: (card: TestCardInput) => Promise<void>; testControl: (action: TestControl) => Promise<void> }
>(billingApi.details, (_set, get) => {
  /** Either can change what is owed, which instances run and what credit is left. */
  const refresh = async () => {
    await Promise.all([get().load(), useInstances.getState().load()]);
    for (const id of Object.keys(useInstance.getState().byKey)) useInstance.getState().load(id);
    useBilling.getState().load();
    useCredit.getState().load();
  };
  return {
    saveCard: async (card) => {
      await billingApi.saveCard(card);
      await refresh();
    },
    testControl: async (action) => {
      await billingApi.testControl(action);
      await refresh();
    },
  };
});
export const useNotifications = createResource<AppNotification[], { markRead: (ids?: string[]) => Promise<void> }>(notificationsApi.list, (set) => ({
  markRead: async (ids) => set({ data: await notificationsApi.markRead(ids) }),
}));
export const useAccount = createResource<Account>(accountApi.me);
export const useApps = createResource<CatalogApp[]>(appsApi.list);
export const useActivity = createResource<ActivityEvent[]>(activityApi.list);
export const useOrderOptions = createResource<OrderOptions>(orderApi.options);
export const useCredit = createResource<CreditInfo | null>(creditApi.mine);

/** The total shown while ordering. Only the newest answer is kept, so typing a code quickly cannot show a stale total. */
export const useQuote = create<{ quote: Quote | null; status: "idle" | "loading" | "ready" | "error"; error: string | null; ask: (r: QuoteRequest) => Promise<void> }>()((set) => {
  let latest = 0;
  return {
    quote: null,
    status: "idle",
    error: null,
    ask: async (req) => {
      const mine = ++latest;
      set({ status: "loading", error: null });
      try {
        const quote = await orderApi.quote(req);
        if (mine === latest) set({ quote, status: "ready" });
      } catch (e) {
        if (mine === latest) set({ status: "error", error: errText(e) });
      }
    },
  };
});

export const useCheckout = createKeyedResource<CheckoutSession>(checkoutApi.get);
export const checkoutActions = {
  pay: async (id: string, card: TestCardInput) => {
    try {
      return await checkoutApi.pay(id, card);
    } finally {
      useCheckout.getState().load(id);
      useCredit.getState().load();
    }
  },
  cancel: async (id: string) => {
    await checkoutApi.cancel(id);
    useCheckout.getState().load(id);
  },
};

// ---- per instance (keyed by instance id) ----------------------------------------

export const useInstance = createKeyedResource<Instance>(instancesApi.get);
export const useMetrics = createKeyedResource<InstanceMetrics>(instancesApi.metrics);
export const useLogs = createKeyedResource<LogLine[]>(instancesApi.logs);
export const useBackups = createKeyedResource<Backup[]>(backupsApi.list);
export const useEnv = createKeyedResource<EnvVar[]>(envApi.get);
export const useDomains = createKeyedResource<Domain[]>(domainsApi.list);
export const useBackupSchedule = createKeyedResource<BackupSchedule>(backupsApi.schedule);

// ---- long-running jobs ---------------------------------------------------------------

/** Jobs being watched, by id. Components read `byId[instance.activeJob.id]` for live steps. */
export const useJobs = create<{ byId: Record<string, Job> }>()(() => ({ byId: {} }));
const watching = new Set<string>();

/** Poll a job about once a second until it ends, then refresh what it changed. Safe to call repeatedly. */
export function watchJob(jobId: string) {
  if (watching.has(jobId)) return;
  watching.add(jobId);
  const poll = async () => {
    try {
      const job = await jobsApi.get(jobId);
      useJobs.setState((s) => ({ byId: { ...s.byId, [jobId]: job } }));
      if (job.status === "running") return void setTimeout(poll, 900);
      watching.delete(jobId);
      const id = job.instanceId;
      await Promise.all([useInstance.getState().load(id), useInstances.getState().load()]);
      if (job.kind !== "provision") useBackups.getState().load(id);
      useMetrics.getState().load(id);
    } catch {
      watching.delete(jobId); // stop quietly; the next page load starts watching again
    }
  };
  poll();
}

/** Start a job-returning action, record the job on the instance and watch it. */
export async function runJob(instanceId: string, start: () => Promise<Job>) {
  const job = await start();
  useJobs.setState((s) => ({ byId: { ...s.byId, [job.id]: job } }));
  await useInstance.getState().load(instanceId);
  useInstances.getState().load();
  useBackups.getState().load(instanceId);
  watchJob(job.id);
  return job;
}

/** Put a changed instance into both the list and the detail store, and refresh billing lines. */
function putInstance(i: Instance) {
  useInstances.getState().upsert(i);
  useBillingDetails.getState().load();
}

export const instanceActions = {
  update: (id: string) => runJob(id, () => instancesApi.update(id)),
  stop: (id: string) => runJob(id, () => instancesApi.stop(id)),
  start: (id: string) => runJob(id, () => instancesApi.start(id)),
  resize: async (id: string, size: SizeId) => {
    const job = await runJob(id, () => instancesApi.resize(id, size));
    useBillingDetails.getState().load();
    return job;
  },
  cancel: async (id: string) => putInstance(await instancesApi.cancel(id)),
  retry: async (id: string, region: string) => {
    const i = await instancesApi.retry(id, region);
    useInstance.getState().put(id, i);
    putInstance(i);
    if (i.activeJob) watchJob(i.activeJob.id);
  },
  refund: async (id: string) => {
    await instancesApi.refund(id);
    await Promise.all([useInstances.getState().load(), useBillingDetails.getState().load(), useCredit.getState().load()]);
    useBilling.getState().load();
  },
  resume: async (id: string) => putInstance(await instancesApi.resume(id)),
  downloadBackup: (id: string, backupId: string) => backupsApi.downloadUrl(id, backupId),
  saveSchedule: async (id: string, s: BackupSchedule) => useBackupSchedule.getState().put(id, await backupsApi.saveSchedule(id, s)),
  backup: (id: string) => runJob(id, () => backupsApi.create(id)),
  restore: (id: string, backupId: string) => runJob(id, () => backupsApi.restore(id, backupId)),
  saveEnv: async (id: string, vars: EnvVar[]) => useEnv.getState().put(id, await envApi.save(id, vars)),
  addDomain: async (id: string, name: string) => useDomains.getState().put(id, await domainsApi.add(id, name)),
  verifyDomain: async (id: string, name: string) => {
    const list = await domainsApi.verify(id, name);
    useDomains.getState().put(id, list);
    return list.find((d) => d.name === name)?.status ?? "pending";
  },
  removeDomain: async (id: string, name: string) => useDomains.getState().put(id, await domainsApi.remove(id, name)),
};

// ---- auth (actions only; the session itself lives in the auth provider) ---------------

export const auth = {
  signIn: authApi.signIn,
  google: authApi.google,
  finishGoogle: authApi.finishGoogle,
  signUp: authApi.signUp,
  verify: authApi.verify,
  resendCode: authApi.resendCode,
  forgotPassword: authApi.forgotPassword,
  resetPassword: authApi.resetPassword,
  acceptInvite: (invite: InviteTicket, input?: { name: string; password: string }) => authApi.acceptInvite(invite, input),
  signOut: async () => {
    await authApi.signOut();
    reloadAllReset();
  },
};

// ---- teams -------------------------------------------------------------------------------
// Everything else belongs to the active team, so creating, switching or leaving reloads every store.

export const useTeams = createResource<TeamSummary[]>(teamApi.list);

export const useTeam = createResource<
  Team,
  {
    rename: (name: string) => Promise<void>;
    invite: (email: string, role: TeamRole) => Promise<void>;
    revokeInvite: (id: string) => Promise<void>;
    setRole: (userId: string, role: TeamRole) => Promise<void>;
    remove: (userId: string) => Promise<void>;
  }
>(teamApi.current, (set) => ({
  rename: async (name) => {
    set({ data: await teamApi.rename(name) });
    useTeams.getState().load();
  },
  invite: async (email, role) => set({ data: await teamApi.invite(email, role) }),
  revokeInvite: async (id) => set({ data: await teamApi.revokeInvite(id) }),
  setRole: async (userId, role) => set({ data: await teamApi.setRole(userId, role) }),
  remove: async (userId) => set({ data: await teamApi.remove(userId) }),
}));

export const teams = {
  create: async (name: string) => {
    await teamApi.create(name);
    reloadAllReset();
  },
  switchTo: async (id: string) => {
    await teamApi.switchTo(id);
    reloadAllReset();
  },
  leave: async () => {
    await teamApi.leave();
    reloadAllReset();
  },
};

// ---- account settings ------------------------------------------------------------------

export const useSettings = createResource<
  AccountSettings,
  {
    updateProfile: (patch: Partial<Pick<AccountSettings, "name" | "email" | "timezone">>) => Promise<void>;
    /** authenticator-app setup: the secret to show as a QR code */
    startTwoFactor: () => Promise<TwoFactorSetup>;
    /** resolves with backup codes to show once (empty when turning off) */
    setTwoFactor: (on: boolean, code?: string) => Promise<string[]>;
    setNotifications: (n: AccountSettings["notifications"]) => Promise<void>;
    changePassword: (current: string, next: string) => Promise<void>;
    deleteAccount: () => Promise<void>;
    requestExport: () => Promise<{ email: string }>;
  }
>(settingsApi.get, (set) => ({
  updateProfile: async (patch) => {
    set({ data: await settingsApi.updateProfile(patch) });
    useAccount.getState().load();
  },
  startTwoFactor: () => settingsApi.startTwoFactor(),
  setTwoFactor: async (on, code) => {
    const r = await settingsApi.setTwoFactor(on, code);
    set({ data: r.settings });
    return r.backupCodes;
  },
  setNotifications: async (n) => set({ data: await settingsApi.setNotifications(n) }),
  changePassword: (current, next) => settingsApi.changePassword(current, next),
  deleteAccount: () => settingsApi.deleteAccount(),
  requestExport: () => settingsApi.requestExport(),
}));

export const useSessions = createResource<Session[], { revoke: (id: string) => Promise<void>; revokeOthers: () => Promise<void> }>(
  settingsApi.sessions,
  (set) => ({
    revoke: async (id) => set({ data: await settingsApi.revokeSession(id) }),
    revokeOthers: async () => set({ data: await settingsApi.revokeOthers() }),
  }),
);

// ---- admin ------------------------------------------------------------------------------

export const useAdminStats = createResource<AdminStats>(adminApi.stats);
export const useAdminUsers = createResource<AdminUser[], { setSuspended: (id: string, s: boolean) => Promise<void> }>(adminApi.users, (set) => ({
  setSuspended: async (id, s) => {
    set({ data: await adminApi.setUserSuspended(id, s) });
    useAdminInstances.getState().load();
  },
}));
export const useAdminInstances = createResource<AdminInstance[]>(adminApi.instances);
export const useAdminJobs = createResource<AdminJob[], { retry: (id: string) => Promise<void>; cancel: (id: string) => Promise<void> }>(
  adminApi.jobs,
  (set) => ({
    retry: async (id) => set({ data: await adminApi.retryJob(id) }),
    cancel: async (id) => set({ data: await adminApi.cancelJob(id) }),
  }),
);
export const useAdminApps = createResource<AdminApp[], { setEnabled: (id: string, on: boolean) => Promise<void> }>(adminApi.apps, (set) => ({
  setEnabled: async (id, on) => {
    set({ data: await adminApi.setAppEnabled(id, on) });
    useApps.getState().load();
  },
}));
export const useAdminApp = createKeyedResource<AdminAppDetail>(adminApi.app);

/** Put a changed app into the detail store and refresh both catalogs. */
function putApp(d: AdminAppDetail) {
  useAdminApp.getState().put(d.app.id, d);
  useAdminApps.getState().load();
  useApps.getState().load();
  return d.app.id;
}
export const templateActions = {
  fromCommand: (command: string) => adminApi.templateFromCommand(command),
  create: async (text: string) => putApp(await adminApi.createApp(text)),
  draft: async (appId: string, text: string) => putApp(await adminApi.newVersion(appId, text)),
  save: async (_appId: string, versionId: string, text: string) => putApp(await adminApi.saveVersion(versionId, text)),
  test: async (_appId: string, versionId: string) => putApp(await adminApi.testVersion(versionId)),
  setStatus: async (_appId: string, versionId: string, status: TemplateStatus) => putApp(await adminApi.setVersionStatus(versionId, status)),
};

/** Checks of the text in the editor. Only the newest answer is kept. */
export const useTemplateCheck = create<{ result: TemplateCheck | null; status: "idle" | "loading" | "ready" | "error"; ask: (text: string) => Promise<void>; clear: () => void }>()((set) => {
  let latest = 0;
  return {
    result: null,
    status: "idle",
    ask: async (text) => {
      const mine = ++latest;
      set({ status: "loading" });
      try {
        const result = await adminApi.checkTemplate(text);
        if (mine === latest) set({ result, status: "ready" });
      } catch {
        if (mine === latest) set({ status: "error" });
      }
    },
    clear: () => {
      latest++;
      set({ result: null, status: "idle" });
    },
  };
});
export const usePricing = createResource<PricingConfig, { save: (p: PricingConfig) => Promise<void> }>(adminApi.pricing, (set) => ({
  save: async (p) => set({ data: await adminApi.savePricing(p) }),
}));

export const useCoupons = createResource<Coupon[], { save: (id: string | null, c: CouponInput) => Promise<void> }>(adminApi.coupons, (set) => ({
  save: async (id, c) => set({ data: await adminApi.saveCoupon(id, c) }),
}));
export const useCreditSettings = createResource<CreditSettings, { save: (c: CreditSettings) => Promise<void>; grant: (email: string, amount: number, days: number) => Promise<void> }>(
  adminApi.credit,
  (set) => ({
    save: async (c) => set({ data: await adminApi.saveCredit(c) }),
    grant: (email, amount, days) => adminApi.grantCredit(email, amount, days),
  }),
);

export const useAdminUser = createKeyedResource<AdminUserDetail>(adminApi.user);
export const useAdminInstance = createKeyedResource<AdminInstanceDetail>(adminApi.instance);
export const useAdminJob = createKeyedResource<AdminJobDetail>(adminApi.job);
export const useAudit = createResource<AuditEntry[]>(adminApi.audit);
export const useServers = createResource<ServerOverview, { save: (s: ServerSettings) => Promise<void> }>(adminApi.servers, (set) => ({
  save: async (s) => set({ data: await adminApi.saveServerSettings(s) }),
}));
export const useAdminBackups = createResource<
  AdminBackups,
  { save: (b: BackupStorageInput) => Promise<void>; test: (b: BackupStorageInput) => Promise<BackupStorageTest> }
>(adminApi.backups, () => ({
  save: async (b) => {
    await adminApi.saveBackupStorage(b);
    await useAdminBackups.getState().load();
    useAudit.getState().load();
  },
  test: (b) => adminApi.testBackupStorage(b),
}));
export const useProviders = createResource<
  Provider[],
  { setRegion: (providerId: string, code: string, on: boolean) => Promise<void>; setPaused: (providerId: string, paused: boolean) => Promise<void> }
>(adminApi.providers, (set) => ({
  setRegion: async (p, code, on) => {
    set({ data: await adminApi.setRegionEnabled(p, code, on) });
    usePricing.getState().load();
    useAudit.getState().load();
  },
  setPaused: async (p, paused) => {
    set({ data: await adminApi.setProviderPaused(p, paused) });
    usePricing.getState().load();
    useAudit.getState().load();
  },
}));

export const adminActions = {
  viewAs: async (userId: string) => {
    await adminApi.viewAs(userId);
    useAudit.getState().load();
  },
  setInstanceSuspended: async (id: string, suspended: boolean) => {
    useAdminInstance.getState().put(id, await adminApi.setInstanceSuspended(id, suspended));
    useAdminInstances.getState().load();
  },
  rebootServer: async (id: string) => useAdminInstance.getState().put(id, await adminApi.rebootServer(id)),
};
