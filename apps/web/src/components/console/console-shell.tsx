"use client";

import { Menu, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { EASE_OUT } from "@/components/motion";
import { ThemeToggle } from "@/components/shell/theme-toggle";
import { buttonVariants } from "@/components/ui/button";
import { Toaster } from "@/components/ui/toaster";
import { cn } from "@/lib/utils";
import { BillingBanner } from "./billing-banner";
import { CreditBanner } from "./credit-banner";
import { CommandSearch } from "./command-search";
import { titleFor, type Area } from "./nav";
import { Notifications } from "./notifications";
import { Sidebar } from "./sidebar";

const iconBtn = cn(buttonVariants({ variant: "icon", size: "icon" }), "size-10");

/** App shell for the console: fixed sidebar on desktop, drawer below 980px, sticky top bar. */
export function ConsoleShell({ children, area = "console" }: { children: React.ReactNode; area?: Area }) {
  const [open, setOpen] = useState(false);
  const drawer = useRef<HTMLDivElement>(null);
  const menuBtn = useRef<HTMLButtonElement>(null);

  // Drawer is modal: focus moves in on open, Tab cycles inside, Escape closes, focus returns to the menu button.
  useEffect(() => {
    if (!open) return;
    const trigger = menuBtn.current;
    drawer.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return setOpen(false);
      if (e.key !== "Tab" || !drawer.current) return;
      const items = [...drawer.current.querySelectorAll<HTMLElement>("a[href],button:not([disabled])")];
      const first = items[0];
      const last = items[items.length - 1];
      const wrapTo = e.shiftKey ? (document.activeElement === first ? last : null) : document.activeElement === last ? first : null;
      if (wrapTo) {
        e.preventDefault();
        wrapTo.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      trigger?.focus();
    };
  }, [open]);

  return (
    <div className="flex min-h-dvh">
      <a href="#main" className="caps fixed top-3 left-3 z-50 -translate-y-20 bg-yellow px-4 py-3 text-on focus:translate-y-0">
        Skip to content
      </a>
      <Sidebar area={area} className="sticky top-0 h-dvh w-[248px] shrink-0 max-[980px]:hidden" />

      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-40 min-[981px]:hidden">
            <motion.div
              className="absolute inset-0 bg-ink/70 backdrop-blur-sm"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setOpen(false)}
            />
            <motion.div
              ref={drawer}
              role="dialog"
              aria-modal="true"
              aria-label="Menu"
              className="absolute inset-y-0 left-0 w-[280px] max-w-[85vw]"
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ duration: 0.45, ease: EASE_OUT }}
            >
              <Sidebar area={area} className="h-full" onNavigate={() => setOpen(false)} />
              <button type="button" data-autofocus aria-label="Close menu" onClick={() => setOpen(false)} className={cn(iconBtn, "absolute top-3 right-3")}>
                <X strokeWidth={1.6} />
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center gap-3 border-b border-line bg-ink/85 px-8 backdrop-blur-md max-[640px]:px-4">
          <button ref={menuBtn} type="button" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(true)} className={cn(iconBtn, "min-[981px]:hidden")}>
            <Menu strokeWidth={1.6} />
          </button>
          <Suspense fallback={<span />}>
            <Title area={area} />
          </Suspense>
          <CommandSearch area={area} />
          {area === "console" && <Notifications />}
          <ThemeToggle className="size-10" />
        </header>
        {area === "console" && (
          <Suspense fallback={null}>
            <BillingBanner />
            <CreditBanner />
          </Suspense>
        )}
        <main id="main" tabIndex={-1} className="flex-1 outline-none px-8 pt-8 pb-24 max-[640px]:px-4 max-[640px]:pt-6">{children}</main>
      </div>
      <Toaster />
    </div>
  );
}

function Title({ area }: { area: Area }) {
  return (
    <p className="caps truncate text-dim">
      <span className="max-[640px]:hidden">{area === "admin" ? "Admin" : "Console"} / </span>
      {titleFor(area, usePathname())}
    </p>
  );
}
