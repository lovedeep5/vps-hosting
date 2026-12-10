"use client";

// Approved motion values live here (see .claude/rules/motion.md). Reuse these, don't re-tune per screen.
import { animate, motion, useReducedMotion, type HTMLMotionProps } from "motion/react";
import { useEffect, useRef } from "react";

export const EASE_OUT = [0.16, 1, 0.3, 1] as const;
export const EASE_IN_OUT = [0.65, 0, 0.35, 1] as const;

/** Page entrance: rises 24px and fades in (.7s). Pass `index` to stagger (.07s each). */
export function Reveal({
  index = 0,
  y = 24,
  step = 0.07,
  delay = 0,
  ...props
}: HTMLMotionProps<"div"> & { index?: number; y?: number; step?: number; delay?: number }) {
  return (
    <motion.div
      data-reveal
      initial={{ opacity: 0, y }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.7, ease: EASE_OUT, delay: delay + index * step }}
      {...props}
    />
  );
}

/** Grid cell entrance: 16px rise, .55s, stagger .05 after .2s. */
export function CellReveal(props: HTMLMotionProps<"div"> & { index?: number }) {
  const { index = 0, ...rest } = props;
  return (
    <motion.div
      data-reveal
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.55, ease: EASE_OUT, delay: 0.2 + index * 0.05 }}
      {...rest}
    />
  );
}

/** Counts from 0 to `to` (1.2s, .3s delay). Shows the final value straight away under reduced motion. */
export function CountUp({ to, decimals = 0 }: { to: number; decimals?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduce) {
      el.textContent = to.toFixed(decimals);
      return;
    }
    const controls = animate(0, to, {
      duration: 1.2,
      delay: 0.3,
      ease: EASE_OUT,
      onUpdate: (v) => (el.textContent = v.toFixed(decimals)),
    });
    return () => controls.stop();
  }, [to, decimals, reduce]);
  return <span ref={ref}>{(0).toFixed(decimals)}</span>;
}
