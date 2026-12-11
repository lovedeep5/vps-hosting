"use client";

import { Dialog } from "@base-ui/react/dialog";
import { CornerDownLeft, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { useAccount, useAdminInstances, useAdminUsers, useApps, useInstances } from "@/stores";
import { ADMIN, AREAS, BASE, type Area } from "./nav";

interface Hit {
  group: string;
  label: string;
  hint?: string;
  href: string;
}

/** Search box in the top bar. Opens a palette with "/" or Ctrl/Cmd+K; arrows move, Enter opens. */
export function CommandSearch({ area }: { area: Area }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const placeholder = area === "admin" ? "Search users and instances" : "Search instances and apps";
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="ml-auto flex h-10 w-[min(340px,40vw)] items-center gap-2.5 border border-line px-3 text-sm text-dim transition-colors hover:border-paper max-[640px]:hidden"
      >
        <Search strokeWidth={1.6} className="size-4" />
        <span className="flex-1 text-left">{placeholder}</span>
        <kbd className="border border-line px-1.5 font-mono text-[11px]">/</kbd>
      </button>
      <button
        type="button"
        aria-label="Search"
        onClick={() => setOpen(true)}
        className="ml-auto grid size-10 place-items-center border border-line text-dim transition-colors hover:text-paper min-[641px]:hidden"
      >
        <Search strokeWidth={1.6} className="size-4" />
      </button>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-50 bg-ink/70 backdrop-blur-sm transition-opacity duration-300 data-ending-style:opacity-0 data-starting-style:opacity-0" />
          <Dialog.Popup className="fixed top-[12vh] left-1/2 z-50 w-[min(620px,calc(100vw-2rem))] -translate-x-1/2 border border-line bg-ink transition-[opacity,translate] duration-300 ease-[cubic-bezier(.16,1,.3,1)] data-ending-style:-translate-y-2 data-ending-style:opacity-0 data-starting-style:-translate-y-2 data-starting-style:opacity-0">
            <Dialog.Title className="sr-only">Search</Dialog.Title>
            {open && <Palette area={area} placeholder={placeholder} close={() => setOpen(false)} />}
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

function Palette({ area, placeholder, close }: { area: Area; placeholder: string; close: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const role = useAccount((s) => s.data?.role);
  const instances = useInstances((s) => s.data);
  const apps = useApps((s) => s.data);
  const users = useAdminUsers((s) => s.data);
  const adminInstances = useAdminInstances((s) => s.data);
  const loadInstances = useInstances((s) => s.load);
  const loadApps = useApps((s) => s.load);
  const loadUsers = useAdminUsers((s) => s.load);
  const loadAdminInstances = useAdminInstances((s) => s.load);

  useEffect(() => {
    if (area === "admin") {
      loadUsers();
      loadAdminInstances();
    } else {
      loadInstances();
      loadApps();
    }
  }, [area, loadUsers, loadAdminInstances, loadInstances, loadApps]);

  const hits = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const has = (...xs: (string | undefined)[]) => !needle || xs.some((x) => x?.toLowerCase().includes(needle));
    const pages: Hit[] = AREAS[area].nav
      .flatMap((g) => g.items)
      .filter((i) => !i.adminOnly || role === "admin")
      .filter((i) => has(i.label))
      .map((i) => ({ group: "Go to", label: i.label, href: i.href }));
    const out: Hit[] =
      area === "admin"
        ? [
            ...(users ?? []).filter((u) => has(u.name, u.email)).map((u) => ({ group: "Users", label: u.name, hint: u.email, href: `${ADMIN}/users/${u.id}` })),
            ...(adminInstances ?? [])
              .filter((i) => has(i.name, i.ownerEmail, i.serverId, i.ipv4))
              .map((i) => ({ group: "Instances", label: i.name, hint: `${i.appName} · ${i.ownerEmail}`, href: `${ADMIN}/instances/${i.id}` })),
          ]
        : [
            ...(instances ?? [])
              .filter((i) => has(i.name, i.appName, i.domain))
              .map((i) => ({ group: "Instances", label: i.name, hint: `${i.appName} · ${i.domain}`, href: `${BASE}/instances/${i.id}` })),
            ...(apps ?? [])
              .filter((a) => a.license.commercialHosting === "yes" && has(a.name, a.category))
              .map((a) => ({ group: "New instance", label: a.name, hint: a.category, href: `${BASE}/new/${a.id}` })),
          ];
    return [...out.slice(0, needle ? 12 : 6), ...pages];
  }, [q, area, role, users, adminInstances, instances, apps]);

  const go = (h?: Hit) => {
    if (!h) return;
    close();
    router.push(h.href);
  };
  const active = Math.min(sel, Math.max(0, hits.length - 1));
  const loading = area === "admin" ? !users : !instances;

  return (
    <div
      onKeyDown={(e) => {
        const n = Math.max(1, hits.length);
        if (e.key === "ArrowDown") setSel((active + 1) % n);
        else if (e.key === "ArrowUp") setSel((active - 1 + n) % n);
        else if (e.key === "Enter") go(hits[active]);
        else return;
        e.preventDefault();
      }}
    >
      <label className="flex h-14 items-center gap-3 border-b border-line px-4">
        <Search strokeWidth={1.6} className="size-5 text-dim" />
        <input
          ref={input}
          autoFocus
          value={q}
          onChange={(e) => (setQ(e.target.value), setSel(0))}
          placeholder={placeholder}
          role="combobox"
          aria-expanded
          aria-controls="search-results"
          aria-activedescendant={hits[active] ? `hit-${active}` : undefined}
          className="min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-dim"
        />
        <kbd className="border border-line px-1.5 font-mono text-[11px] text-dim">Esc</kbd>
      </label>
      <ul id="search-results" role="listbox" aria-label="Results" className="max-h-[min(440px,60vh)] overflow-y-auto py-2">
        {hits.length === 0 && <li className="px-4 py-8 text-center text-sm text-dim">{loading ? "Loading" : `Nothing matches "${q}".`}</li>}
        {hits.map((h, n) => (
          <li key={`${h.group}-${h.href}`}>
            {(n === 0 || hits[n - 1].group !== h.group) && <p className="label px-4 pt-3 pb-1.5">{h.group}</p>}
            <div
              id={`hit-${n}`}
              role="option"
              aria-selected={n === active}
              onMouseMove={() => setSel(n)}
              onClick={() => go(h)}
              className={cn("flex cursor-pointer items-center gap-3 px-4 py-2.5", n === active && "bg-raised")}
            >
              <span className="text-sm font-semibold">{h.label}</span>
              {h.hint && <span className="truncate text-xs text-dim">{h.hint}</span>}
              {n === active && <CornerDownLeft strokeWidth={1.6} className="ml-auto size-4 shrink-0 text-dim" />}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
