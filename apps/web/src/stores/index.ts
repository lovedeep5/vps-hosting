// Zustand stores: the only data source for components.
import { accountApi, activityApi, appsApi, billingApi, instancesApi, usageApi } from "@/api";
import type { Account, ActivityEvent, BillingSummary, CatalogApp, Instance, UsageSummary } from "@/types";
import { createResource } from "./resource";

export { reloadAll, type LoadStatus } from "./resource";

export const useInstances = createResource<Instance[], {
  restarting: Record<string, boolean>;
  restart: (id: string) => Promise<void>;
}>(instancesApi.list, (set, get) => ({
  restarting: {},
  restart: async (id) => {
    set({ restarting: { ...get().restarting, [id]: true } });
    try {
      const updated = await instancesApi.restart(id);
      set({ data: (get().data ?? []).map((i) => (i.id === id ? updated : i)) });
    } finally {
      const rest = { ...get().restarting };
      delete rest[id];
      set({ restarting: rest });
    }
  },
}));

export const useUsage = createResource<UsageSummary>(usageApi.summary);
export const useBilling = createResource<BillingSummary>(billingApi.summary);
export const useAccount = createResource<Account>(accountApi.me);
export const useApps = createResource<CatalogApp[]>(appsApi.list);
export const useActivity = createResource<ActivityEvent[]>(activityApi.list);
