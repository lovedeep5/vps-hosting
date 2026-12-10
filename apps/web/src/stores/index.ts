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
  domainsApi,
  envApi,
  instancesApi,
  jobsApi,
  orderApi,
  usageApi,
} from "@/api";
import type {
  AdminApp,
  AdminInstance,
  AdminJob,
  AdminStats,
  AdminUser,
  PricingConfig,
  Account,
  AccountSettings,
  Session,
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
import { create } from "zustand";
import { createKeyedResource, createResource, reloadAll as reloadAllStores } from "./resource";

const reloadAllReset = () => void reloadAllStores({ reset: true });

export { IDLE, reloadAll, type Entry, type LoadStatus } from "./resource";
export { errText, toast, useToasts } from "./toast";

// ---- account-wide ----------------------------------------------------------

export const useInstances = createResource<
  Instance[],
  {
    restarting: Record<string, boolean>;
    restart: (id: string) => Promise<void>;
    create: (input: CreateInstanceInput) => Promise<Instance>;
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
      get().upsert(await instancesApi.restart(id));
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
    const inst = await instancesApi.create(input);
    get().upsert(inst);
    if (inst.activeJob) watchJob(inst.activeJob.id);
    useBilling.getState().load();
    return inst;
  },
}));

export const useUsage = createResource<UsageSummary>(usageApi.summary);
export const useBilling = createResource<BillingSummary>(billingApi.summary);
export const useBillingDetails = createResource<BillingDetails>(billingApi.details);
export const useAccount = createResource<Account>(accountApi.me);
export const useApps = createResource<CatalogApp[]>(appsApi.list);
export const useActivity = createResource<ActivityEvent[]>(activityApi.list);
export const useOrderOptions = createResource<OrderOptions>(orderApi.options);

// ---- per instance (keyed by instance id) ----------------------------------------

export const useInstance = createKeyedResource<Instance>(instancesApi.get);
export const useMetrics = createKeyedResource<InstanceMetrics>(instancesApi.metrics);
export const useLogs = createKeyedResource<LogLine[]>(instancesApi.logs);
export const useBackups = createKeyedResource<Backup[]>(backupsApi.list);
export const useEnv = createKeyedResource<EnvVar[]>(envApi.get);
export const useDomains = createKeyedResource<Domain[]>(domainsApi.list);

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

export const instanceActions = {
  update: (id: string) => runJob(id, () => instancesApi.update(id)),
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
  signUp: authApi.signUp,
  verify: authApi.verify,
  resendCode: authApi.resendCode,
  forgotPassword: authApi.forgotPassword,
  resetPassword: authApi.resetPassword,
  signOut: async () => {
    await authApi.signOut();
    reloadAllReset();
  },
};

// ---- account settings ------------------------------------------------------------------

export const useSettings = createResource<
  AccountSettings,
  {
    updateProfile: (patch: Partial<Pick<AccountSettings, "name" | "email" | "timezone">>) => Promise<void>;
    setTwoFactor: (on: boolean, code?: string) => Promise<void>;
    setNotifications: (n: AccountSettings["notifications"]) => Promise<void>;
    changePassword: (current: string, next: string) => Promise<void>;
    deleteAccount: () => Promise<void>;
  }
>(settingsApi.get, (set) => ({
  updateProfile: async (patch) => {
    set({ data: await settingsApi.updateProfile(patch) });
    useAccount.getState().load();
  },
  setTwoFactor: async (on, code) => set({ data: await settingsApi.setTwoFactor(on, code) }),
  setNotifications: async (n) => set({ data: await settingsApi.setNotifications(n) }),
  changePassword: (current, next) => settingsApi.changePassword(current, next),
  deleteAccount: () => settingsApi.deleteAccount(),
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
  setEnabled: async (id, on) => set({ data: await adminApi.setAppEnabled(id, on) }),
}));
export const usePricing = createResource<PricingConfig, { save: (p: PricingConfig) => Promise<void> }>(adminApi.pricing, (set) => ({
  save: async (p) => set({ data: await adminApi.savePricing(p) }),
}));
