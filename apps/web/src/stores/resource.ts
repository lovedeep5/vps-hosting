import { create, type StateCreator, type StoreApi, type UseBoundStore } from "zustand";

export type LoadStatus = "idle" | "loading" | "ready" | "error";

export interface Resource<T> {
  data: T | null;
  status: LoadStatus;
  error: string | null;
  /** fetch (or refetch) from the API; concurrent calls share one request */
  load: () => Promise<void>;
}

type Registered = { load: () => Promise<void>; reset: () => void };
const registry = new Set<Registered>();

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

export interface Entry<T> {
  data: T | null;
  status: LoadStatus;
  error: string | null;
}

export interface KeyedResource<T> {
  byKey: Record<string, Entry<T>>;
  /** fetch (or refetch) one key; concurrent calls for the same key share one request */
  load: (key: string) => Promise<void>;
  /** replace one key's data after a mutation returned it */
  put: (key: string, data: T) => void;
}

export const IDLE: Entry<never> = { data: null, status: "idle", error: null };

/** Like createResource, but one entry per key (e.g. per instance id). Read with `s.byKey[id] ?? IDLE`. */
export function createKeyedResource<T>(fetcher: (key: string) => Promise<T>): UseBoundStore<StoreApi<KeyedResource<T>>> {
  const inflight = new Map<string, Promise<void>>();
  let registered = false;
  return create<KeyedResource<T>>()((set, get) => {
    const patch = (key: string, e: Partial<Entry<T>>) =>
      set({ byKey: { ...get().byKey, [key]: { ...(get().byKey[key] ?? IDLE), ...e } } });
    return {
      byKey: {},
      put: (key, data) => patch(key, { data, status: "ready", error: null }),
      load: (key) => {
        const running = inflight.get(key);
        if (running) return running;
        if (!registered) {
          registered = true;
          registry.add({
            load: () => Promise.all(Object.keys(get().byKey).map((k) => get().load(k))).then(() => undefined),
            reset: () => set({ byKey: Object.fromEntries(Object.keys(get().byKey).map((k) => [k, IDLE])) }),
          });
        }
        const prev = get().byKey[key];
        patch(key, { status: prev?.status === "ready" ? "ready" : "loading", error: null });
        const p = fetcher(key)
          .then((data) => patch(key, { data, status: "ready", error: null }))
          .catch((e: unknown) => patch(key, { status: "error", error: e instanceof Error ? e.message : "Something went wrong." }))
          .finally(() => inflight.delete(key));
        inflight.set(key, p);
        return p;
      },
    };
  });
}
