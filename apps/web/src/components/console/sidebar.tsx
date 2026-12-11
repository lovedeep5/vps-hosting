"use client";

import { LogOut, Plus } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect } from "react";
import { Logo } from "@/components/shell/logo";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { auth, useAccount, useAdminJobs, useInstances, useTeams } from "@/stores";
import { describe } from "@/components/dashboard/status";
import { AREAS, BASE, type Area } from "./nav";
import { TeamSwitcher } from "./team-switcher";

/** Console sidebar: logo, New instance, sections, account. `onNavigate` closes the mobile drawer. */
export function Sidebar({ area = "console", className, onNavigate }: { area?: Area; className?: string; onNavigate?: () => void }) {
  const cfg = AREAS[area];
  // members can use instances but not buy them
  const member = useTeams((s) => s.data?.find((t) => t.active)?.role === "member");
  return (
    <aside className={cn("flex flex-col border-r border-line bg-ink", className)}>
      <div className="flex h-16 shrink-0 items-center gap-3 border-b border-line px-5">
        <Logo href={cfg.home} onClick={onNavigate} />
        {cfg.tag && <span className="caps bg-dragonfruit px-1.5 py-0.5 text-[10px] text-on">{cfg.tag}</span>}
      </div>
      {area === "console" && <TeamSwitcher onNavigate={onNavigate} />}
      {cfg.cta && !member ? (
        <div className="p-4">
          <Link href={cfg.cta.href} onClick={onNavigate} className={cn(buttonVariants({ variant: "primary", size: "sm" }), "w-full justify-between")}>
            {cfg.cta.label} <Plus strokeWidth={1.8} />
          </Link>
        </div>
      ) : (
        <div className="h-4" />
      )}
      <Suspense fallback={<Links area={area} path={null} />}>
        <ActiveLinks area={area} onNavigate={onNavigate} />
      </Suspense>
      <div className="mt-auto border-t border-line">
        <div className="flex items-center gap-2.5 px-5 py-3.5 text-[13px] text-dim">
          <span className="size-2 bg-ok" aria-hidden />
          All systems normal
        </div>
        <AccountBlock />
      </div>
    </aside>
  );
}

function ActiveLinks({ area, onNavigate }: { area: Area; onNavigate?: () => void }) {
  return <Links area={area} path={usePathname()} onNavigate={onNavigate} />;
}

function Links({ area, path, onNavigate }: { area: Area; path: string | null; onNavigate?: () => void }) {
  const instances = useInstances((s) => s.data);
  const load = useInstances((s) => s.load);
  const account = useAccount((s) => s.data);
  const failedJobs = useAdminJobs((s) => s.data?.filter((j) => j.status === "failed").length ?? null);
  const loadJobs = useAdminJobs((s) => s.load);
  useEffect(() => {
    if (area === "console") load();
    else loadJobs();
  }, [area, load, loadJobs]);
  const attention = instances?.filter((i) => describe(i, null).attention).length ?? 0;
  const member = useTeams((s) => s.data?.find((t) => t.active)?.role === "member");
  const NAV = AREAS[area].nav.map((g) => ({
    ...g,
    items: g.items.filter((i) => (!i.adminOnly || account?.role === "admin") && !(i.teamAdminOnly && member)),
  }));

  return (
    <nav aria-label="Console" className="grid gap-6 px-3 py-2">
      {NAV.map((g) => (
        <div key={g.section}>
          <p className="label px-3 pb-2">{g.section}</p>
          <ul className="grid gap-0.5">
            {g.items.map((item) => {
              const active = path !== null && item.match(path);
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "relative flex h-10 items-center gap-3 px-3 text-[15px] transition-colors",
                      active ? "text-paper" : "text-dim hover:bg-raised hover:text-paper",
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="side-pill"
                        className="absolute inset-0 border-l-2 border-yellow bg-raised-2"
                        transition={{ type: "spring", stiffness: 420, damping: 34 }}
                      />
                    )}
                    <Icon strokeWidth={1.6} className="relative size-[18px]" />
                    <span className="relative flex-1">{item.label}</span>
                    {item.badge === "failedJobs" && !!failedJobs && (
                      <span className="relative bg-bad px-1.5 font-mono text-xs text-on">{failedJobs}</span>
                    )}
                    {item.badge === "instances" && instances && (
                      <span className="relative flex items-center gap-1.5 font-mono text-xs text-dim">
                        {attention > 0 && <span className="pulse-soft size-1.5 bg-bad" aria-label={`${attention} need attention`} />}
                        {instances.length}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function AccountBlock() {
  const router = useRouter();
  const account = useAccount((s) => s.data);
  const load = useAccount((s) => s.load);
  useEffect(() => void load(), [load]);
  const initials = account?.name
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="flex items-center border-t border-line">
      <Link href={`${BASE}/settings`} className="flex min-w-0 flex-1 items-center gap-3 px-5 py-4 transition-colors hover:bg-raised">
        <span className="grid size-9 shrink-0 place-items-center bg-paper font-mono text-xs font-semibold text-ink">{initials ?? ""}</span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">{account?.name ?? "Account"}</span>
          <span className="block truncate text-xs text-dim">{account?.email ?? ""}</span>
        </span>
      </Link>
      <button
        type="button"
        aria-label="Sign out"
        title="Sign out"
        onClick={async () => {
          await auth.signOut().catch(() => undefined);
          router.push("/login");
        }}
        className="mr-3 grid size-9 shrink-0 place-items-center text-dim transition-colors hover:bg-raised hover:text-paper"
      >
        <LogOut strokeWidth={1.6} className="size-4" />
      </button>
    </div>
  );
}
