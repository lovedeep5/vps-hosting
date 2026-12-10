"use client";

import { Bell, Search } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AccountMenu } from "./account-menu";
import { Logo } from "./logo";
import { ThemeToggle } from "./theme-toggle";

const LINKS = [
  { href: "/", label: "Instances", match: (p: string) => p === "/" || p.startsWith("/instances") },
  { href: "/apps", label: "Apps", match: (p: string) => p.startsWith("/apps") || p.startsWith("/new") },
  { href: "/billing", label: "Billing", match: (p: string) => p.startsWith("/billing") },
];

/** Sticky top nav; the yellow pill slides between links on a spring (420/34). */
export function TopNav() {
  return (
    <nav
      aria-label="Main"
      className="sticky top-0 z-20 grid h-[72px] grid-cols-[1fr_auto_1fr] items-center border-b border-line bg-ink/85 px-gut backdrop-blur-md max-[980px]:h-auto max-[980px]:grid-cols-[auto_1fr] max-[980px]:gap-2.5 max-[980px]:py-3"
    >
      <Logo />
      <Suspense fallback={<NavLinks path={null} />}>
        <ActiveNavLinks />
      </Suspense>
      <div className="flex items-center justify-end gap-3 max-[640px]:gap-2">
        <ThemeToggle />
        <button type="button" aria-label="Search" className={cn(buttonVariants({ variant: "icon", size: "icon" }), "max-[640px]:hidden")}>
          <Search strokeWidth={1.6} />
        </button>
        <button
          type="button"
          aria-label="Notifications"
          className={cn(buttonVariants({ variant: "icon", size: "icon" }), "relative max-[640px]:hidden")}
        >
          <Bell strokeWidth={1.6} />
          <span className="absolute top-2 right-2 size-1.5 bg-watermelon" />
        </button>
        <AccountMenu />
      </div>
    </nav>
  );
}

/** Pathname is runtime data on dynamic routes, so it is read inside <Suspense> (Next 16 cache components). */
function ActiveNavLinks() {
  return <NavLinks path={usePathname()} />;
}

function NavLinks({ path }: { path: string | null }) {
  return (
    <div className="flex gap-1 max-[980px]:order-3 max-[980px]:col-span-full max-[980px]:overflow-x-auto">
      {LINKS.map((l) => {
        const active = path !== null && l.match(path);
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "caps relative px-3.5 py-2.5 transition-colors max-[640px]:px-3",
              active ? "text-on" : "text-dim hover:text-paper",
            )}
          >
            {active && (
              <motion.span
                layoutId="nav-pill"
                className="absolute inset-0 bg-yellow"
                transition={{ type: "spring", stiffness: 420, damping: 34 }}
              />
            )}
            <span className="relative">{l.label}</span>
          </Link>
        );
      })}
    </div>
  );
}
