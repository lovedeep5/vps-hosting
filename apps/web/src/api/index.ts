// One function per endpoint. Each returns the same typed promise in mock and real mode.
// Stores call these; components never do. Going live = fill in the http() side only.
import { http, mock, USE_MOCKS } from "./client";
import { mockAccount, mockActivity, mockCatalog, mockEmptyUsage, mockUsage } from "@/mocks/data";
import * as db from "@/mocks/db";
import type {
  Account,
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
    USE_MOCKS ? mock(({ now }) => db.createInstance(db.getDb(now), now, input)) : http("/instances", { method: "POST", body: JSON.stringify(input) }),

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
    USE_MOCKS ? mock(({ scenario }) => (scenario === "empty" ? [] : mockCatalog)) : http("/apps"),
};

export const orderApi = {
  options: (): Promise<OrderOptions> => (USE_MOCKS ? mock(() => db.ORDER_OPTIONS) : http("/order/options")),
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
  me: (): Promise<Account> => (USE_MOCKS ? mock(() => mockAccount) : http("/me")),
};

export { ApiError, USE_MOCKS } from "./client";
