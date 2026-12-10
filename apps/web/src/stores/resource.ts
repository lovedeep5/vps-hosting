import { create, type StateCreator, type StoreApi, type UseBoundStore } from "zustand";

export type LoadStatus = "idle" | "loading" | "ready" | "error";

export interface Resource<T> {
  data: T | null;
  status: LoadStatus;
  error: string | null;
  /** fetch (or refetch) from the API; concurrent calls share one request */
  load: () => Promise<void>;
}

type Entry = { load: () => Promise<void>; reset: () => void };
const registry = new Set<Entry>();

/**
 * Refetch every store that has been loaded at least once. `reset` clears data first so the
 * first-load (skeleton) state shows again; used by the dev mock panel.
 */
export function reloadAll({ reset = false } = {}) {
  return Promise.all(
    [...registry].map((e) => {
      if (reset) e.reset();
      return e.load();
    }),
  );
}

/**
 * Build a store for one API resource. `extra` adds actions (mutations) that can use set/get.
 * Every store looks the same to components: { data, status, error, load, ...actions }.
 * While refetching, existing data stays visible ("ready"); first load and retry-after-error show "loading".
 */
export function createResource<T, X extends object = object>(
  fetcher: () => Promise<T>,
  extra?: (set: StoreApi<Resource<T> & X>["setState"], get: () => Resource<T> & X) => X,
): UseBoundStore<StoreApi<Resource<T> & X>> {
  type S = Resource<T> & X;
  let inflight: Promise<void> | null = null;
  let registered = false;

  const init: StateCreator<S> = (set, get) => ({
    data: null,
    status: "idle",
    error: null,
    load: () => {
      if (inflight) return inflight;
      if (!registered) {
        registered = true;
        registry.add({ load: () => get().load(), reset: () => set({ data: null, status: "idle", error: null } as Partial<S>) });
      }
      set({ status: get().status === "ready" ? "ready" : "loading", error: null } as Partial<S>);
      inflight = fetcher()
        .then((data) => set({ data, status: "ready", error: null } as Partial<S>))
        .catch((e: unknown) =>
          set({ status: "error", error: e instanceof Error ? e.message : "Something went wrong." } as Partial<S>),
        )
        .finally(() => {
          inflight = null;
        });
      return inflight;
    },
    ...(extra ? extra(set, get) : ({} as X)),
  });
  return create<S>()(init);
}
