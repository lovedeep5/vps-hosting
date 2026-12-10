"use client";

import { Eye, EyeOff } from "lucide-react";
import { useId, useState } from "react";
import { cn } from "@/lib/utils";

export const inputClass =
  "h-12 w-full min-w-0 border border-line bg-transparent px-4 outline-none transition-colors placeholder:text-dim focus:border-paper aria-invalid:border-bad disabled:text-dim";

/** Label + input + hint/error. Pass `error` to mark it invalid; `hint` shows otherwise. */
export function Field({
  label,
  hint,
  error,
  className,
  aside,
  ...props
}: React.ComponentProps<"input"> & { label: string; hint?: React.ReactNode; error?: string | null; aside?: React.ReactNode }) {
  const id = useId();
  return (
    <div className={className}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="label">
          {label}
        </label>
        {aside}
      </div>
      <input id={id} aria-invalid={!!error || undefined} aria-describedby={`${id}-h`} className={cn(inputClass, "mt-2")} {...props} />
      {(error || hint) && (
        <p id={`${id}-h`} className={cn("mt-1.5 text-sm", error ? "text-bad" : "text-dim")}>
          {error || hint}
        </p>
      )}
    </div>
  );
}

/** Password field with a show/hide button. */
export function PasswordField(props: Omit<React.ComponentProps<typeof Field>, "type">) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Field {...props} type={show ? "text" : "password"} className={cn(props.className, "[&_input]:pr-12")} />
      <button
        type="button"
        aria-label={show ? "Hide password" : "Show password"}
        onClick={() => setShow(!show)}
        className="absolute top-[30px] right-0 grid size-12 place-items-center text-dim hover:text-paper"
      >
        {show ? <EyeOff strokeWidth={1.6} className="size-4" /> : <Eye strokeWidth={1.6} className="size-4" />}
      </button>
    </div>
  );
}

/** Six boxes for an emailed or authenticator code. Pastes a whole code at once. */
export function CodeInput({ value, onChange, invalid }: { value: string; onChange: (v: string) => void; invalid?: boolean }) {
  const set = (v: string) => onChange(v.replace(/\D/g, "").slice(0, 6));
  return (
    <div className="relative">
      <input
        aria-label="6-digit code"
        inputMode="numeric"
        autoComplete="one-time-code"
        value={value}
        onChange={(e) => set(e.target.value)}
        className="absolute inset-0 z-10 w-full cursor-text opacity-0"
        autoFocus
      />
      <div className="grid grid-cols-6 gap-2" aria-hidden>
        {Array.from({ length: 6 }, (_, n) => (
          <span
            key={n}
            className={cn(
              "grid h-14 place-items-center border font-mono text-2xl",
              invalid ? "border-bad" : n === value.length ? "border-paper" : "border-line",
            )}
          >
            {value[n] ?? ""}
          </span>
        ))}
      </div>
    </div>
  );
}

/** On/off switch (square, yellow when on). */
export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn("relative h-6 w-11 shrink-0 border transition-colors duration-300 disabled:opacity-40", checked ? "border-yellow bg-yellow" : "border-line bg-raised-2")}
    >
      <span className={cn("absolute top-[3px] left-[3px] size-4 transition-transform duration-300 ease-[cubic-bezier(.16,1,.3,1)]", checked ? "translate-x-5 bg-on" : "bg-dim")} />
    </button>
  );
}
