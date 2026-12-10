import { create } from "zustand";

export interface Toast {
  id: number;
  text: string;
  tone: "ok" | "bad" | "info";
}

let seq = 0;

/** UI-only store for short confirmations ("Backup started"). Shown by components/ui/toaster. */
export const useToasts = create<{ list: Toast[]; dismiss: (id: number) => void }>()((set, get) => ({
  list: [],
  dismiss: (id) => set({ list: get().list.filter((t) => t.id !== id) }),
}));

export function toast(text: string, tone: Toast["tone"] = "ok") {
  const id = ++seq;
  useToasts.setState((s) => ({ list: [...s.list.slice(-2), { id, text, tone }] }));
  setTimeout(() => useToasts.getState().dismiss(id), 4200);
}

/** Error message for a failed action, for toasts. */
export const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
