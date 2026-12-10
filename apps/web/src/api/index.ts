// One function per endpoint. Each returns the same typed promise in mock and real mode.
// Stores call these; components never do.
import { http, mock, USE_MOCKS } from "./client";
import { mockAccount, mockActivity, mockBilling, mockCatalog, mockEmptyUsage, mockInstances, mockUsage } from "@/mocks/data";
import type { Account, ActivityEvent, BillingSummary, CatalogApp, Instance, UsageSummary } from "@/types";

export const instancesApi = {
  list: (): Promise<Instance[]> =>
    USE_MOCKS ? mock(({ scenario, now }) => (scenario === "empty" ? [] : mockInstances(now))) : http("/instances"),

  /** Restarts the app and resolves with the instance's new state. */
  restart: (id: string): Promise<Instance> =>
    USE_MOCKS
      ? mock(({ now }) => {
          const found = mockInstances(now).find((i) => i.id === id);
          if (!found) throw new Error("Instance not found.");
          return { ...found, health: "healthy" as const, downSince: undefined };
        })
      : http(`/instances/${id}/restart`, { method: "POST" }),
};

export const appsApi = {
  /** Every app in the catalog, including ones not yet installable (check license.commercialHosting). */
  list: (): Promise<CatalogApp[]> =>
    USE_MOCKS ? mock(({ scenario }) => (scenario === "empty" ? [] : mockCatalog)) : http("/apps"),
};

export const usageApi = {
  summary: (): Promise<UsageSummary> =>
    USE_MOCKS
      ? mock(({ scenario, now }) => (scenario === "empty" ? mockEmptyUsage(now) : mockUsage(now)))
      : http("/usage/summary"),
};

export const billingApi = {
  summary: (): Promise<BillingSummary> =>
    USE_MOCKS ? mock(({ scenario, now }) => mockBilling(now, scenario === "empty")) : http("/billing/summary"),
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
