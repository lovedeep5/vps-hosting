"use client";

import { Search } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { buttonVariants } from "@/components/ui/button";
import { inputClass } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { useAccount } from "@/stores";

export const th = "caps pb-3 pr-4 text-left font-normal whitespace-nowrap text-dim";
export const td = "border-t border-line py-3 pr-4 whitespace-nowrap align-middle";

/** Underlined filter tabs with counts; the underline slides between tabs (spring 420/34). */
export function FilterTabs<T extends string>({
  id,
  tabs,
  value,
  onChange,
}: {
  id: string;
  tabs: { id: T; label: string; count?: number }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="tablist" className="flex max-w-full overflow-x-auto [scrollbar-width:none]">
      {tabs.map((t) => {
        const on = t.id === value;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(t.id)}
            className={cn(
              "relative flex h-12 shrink-0 items-center gap-2 px-3 text-sm whitespace-nowrap transition-colors",
              on ? "text-paper" : "text-dim hover:text-paper",
            )}
          >
            {t.label}
            {t.count !== undefined && <span className="font-mono text-xs text-dim">{t.count}</span>}
            {on && (
              <motion.span
                layoutId={id}
                className="absolute inset-x-0 -bottom-px h-0.5 bg-yellow"
                transition={{ type: "spring", stiffness: 420, damping: 34 }}
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="flex h-9 w-[min(280px,100%)] items-center gap-2 border border-line px-3 text-sm focus-within:border-paper">
      <Search strokeWidth={1.6} className="size-4 text-dim" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-dim"
      />
    </label>
  );
}

/** Bordered box: toolbar row on top (tabs left, controls right), then a scrolling table. */
export function TableCard({ toolbar, children }: { toolbar?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="border border-line">
      {toolbar && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-4 py-1.5 max-[640px]:pb-3">{toolbar}</div>
      )}
      <div className="relative overflow-x-auto px-5 pt-3 pb-1">{children}</div>
    </div>
  );
}

export function SkeletonRows({ cols, rows = 6 }: { cols: number; rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, n) => (
        <tr key={n} aria-hidden>
          <td colSpan={cols} className={td}>
            <Skeleton className="h-7 w-full" />
          </td>
        </tr>
      ))}
    </>
  );
}

export function EmptyRow({ cols, children }: { cols: number; children: React.ReactNode }) {
  return (
    <tr>
      <td colSpan={cols} className={cn(td, "py-10 text-center text-dim")}>
        {children}
      </td>
    </tr>
  );
}

/** Blocks the admin area for non-staff once the account is known. The real API enforces this too; this only avoids a broken page. */
export function AdminGate({ children }: { children: React.ReactNode }) {
  const account = useAccount((s) => s.data);
  const load = useAccount((s) => s.load);
  useEffect(() => void load(), [load]);
  // Pages only show their own skeletons until data loads, so rendering them while the account loads leaks nothing.
  if (account && account.role !== "admin")
    return (
      <div className="border border-line p-10">
        <h1 className="text-[28px] tracking-[-.03em]">Staff only.</h1>
        <p className="mt-2 text-dim">This area is for the platform team.</p>
        <Link href="/dashboard" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "mt-6")}>
          Back to your console
        </Link>
      </div>
    );
  return <>{children}</>;
}

/** Number box that keeps what is being typed ("9." or empty) while storing minor units (scale 100). */
export function NumberInput({ label, value, scale = 100, onChange, className }: { label: string; value: number; scale?: number; onChange: (v: number) => void; className?: string }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      aria-label={label}
      aria-invalid={!(value >= 0) || undefined}
      inputMode="decimal"
      value={text ?? (Number.isFinite(value) ? String(value / scale) : "")}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value);
        onChange(e.target.value.trim() === "" || !Number.isFinite(n) ? NaN : scale === 1 ? n : Math.round(n * scale));
      }}
      onBlur={() => setText(null)}
      className={cn(inputClass, "h-9 px-2 font-mono text-sm", className ?? "w-20")}
    />
  );
}
