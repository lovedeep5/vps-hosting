"use client";

import { useReducedMotion } from "motion/react";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
// Plain-JS renderer ported from style-guide-v4.html; see .claude/rules/globe.md
import { createGlobe } from "./engine";

/** Particle globe with flights. Pauses while the tab is hidden; static frame under reduced motion. */
export function ParticleGlobe({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduce = useReducedMotion() ?? false;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const globe = createGlobe(canvas, { reduce });
    globe.start();
    const onVisibility = () => (document.hidden ? globe.stop() : globe.start());
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      globe.destroy();
    };
  }, [reduce]);

  return (
    <canvas
      ref={ref}
      aria-hidden
      className={cn("aspect-square cursor-grab touch-pan-y select-none active:cursor-grabbing", className)}
    />
  );
}
