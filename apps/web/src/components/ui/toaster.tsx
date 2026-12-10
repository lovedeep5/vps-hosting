"use client";

import { AnimatePresence, motion } from "motion/react";
import { cn } from "@/lib/utils";
import { useToasts } from "@/stores";

const DOT = { ok: "bg-ok", bad: "bg-bad", info: "bg-info" } as const;

/** Inverse block, bottom centre; springs in, fades out in .25s (motion rules). */
export function Toaster() {
  const list = useToasts((s) => s.list);
  const dismiss = useToasts((s) => s.dismiss);
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 z-[60] flex flex-col items-center gap-2 px-4">
      <AnimatePresence initial={false}>
        {list.map((t) => (
          <motion.button
            type="button"
            key={t.id}
            layout
            onClick={() => dismiss(t.id)}
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1, transition: { type: "spring", stiffness: 300, damping: 26 } }}
            exit={{ opacity: 0, transition: { duration: 0.25 } }}
            className="pointer-events-auto flex max-w-[min(520px,100%)] items-center gap-3 bg-paper px-5 py-3.5 text-left text-sm text-ink"
          >
            <span className={cn("size-2 shrink-0", DOT[t.tone])} aria-hidden />
            {t.text}
          </motion.button>
        ))}
      </AnimatePresence>
    </div>
  );
}
