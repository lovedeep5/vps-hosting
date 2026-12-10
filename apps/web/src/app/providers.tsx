"use client";

import { MotionConfig } from "motion/react";
import { useEffect } from "react";
import { followSystemTheme } from "@/lib/theme";

/** App-wide client setup: Motion honours the OS reduced-motion setting; theme follows the system until chosen. */
export function Providers({ children }: { children: React.ReactNode }) {
  useEffect(() => followSystemTheme(), []);
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
