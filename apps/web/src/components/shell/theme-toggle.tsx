"use client";

import { Moon, Sun } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { currentTheme, setTheme } from "@/lib/theme";

/** Sun in dark mode, moon in light mode (pure CSS, so no hydration flash). */
export function ThemeToggle({ className }: { className?: string }) {
  return (
    <button
      type="button"
      aria-label="Switch theme"
      className={cn(buttonVariants({ variant: "icon", size: "icon" }), className)}
      onClick={(e) => setTheme(currentTheme() === "dark" ? "light" : "dark", { x: e.clientX, y: e.clientY })}
    >
      <Sun strokeWidth={1.6} className="hidden dark:block" />
      <Moon strokeWidth={1.6} className="hidden light:block" />
    </button>
  );
}
