"use client";

import { AlertDialog } from "@base-ui/react/alert-dialog";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Confirmation for actions that change or replace data. Controlled: pass `open` / `onOpenChange`.
 * `onConfirm` may be async; the dialog stays open and shows the error if it throws.
 * `typeToConfirm` makes the user type a word (e.g. the instance name) for destructive actions.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  children,
  confirmText,
  danger,
  typeToConfirm,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children?: React.ReactNode;
  confirmText: string;
  danger?: boolean;
  typeToConfirm?: string;
  onConfirm: () => unknown;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const ready = !typeToConfirm || typed.trim() === typeToConfirm;

  const change = (o: boolean) => {
    if (busy) return;
    if (!o) {
      setError(null);
      setTyped("");
    }
    onOpenChange(o);
  };

  return (
    <AlertDialog.Root open={open} onOpenChange={change}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="fixed inset-0 z-50 bg-ink/70 backdrop-blur-sm transition-opacity duration-300 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <AlertDialog.Popup className="fixed top-1/2 left-1/2 z-50 w-[min(480px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 border border-line bg-ink p-7 transition-[opacity,translate] duration-300 ease-[cubic-bezier(.16,1,.3,1)] data-ending-style:translate-y-[-46%] data-ending-style:opacity-0 data-starting-style:translate-y-[-46%] data-starting-style:opacity-0">
          <AlertDialog.Title className="text-[22px] font-bold tracking-[-.02em]">{title}</AlertDialog.Title>
          {children && <AlertDialog.Description render={<div />} className="mt-3 grid gap-2 text-dim">{children}</AlertDialog.Description>}
          {typeToConfirm && (
            <label className="mt-5 block">
              <span className="label">Type {typeToConfirm} to confirm</span>
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                className="mt-2 h-11 w-full border border-line bg-transparent px-3 font-mono text-sm outline-none focus:border-paper"
              />
            </label>
          )}
          {error && <p className="mt-4 text-sm text-bad">{error}</p>}
          <div className="mt-7 flex justify-end gap-2.5">
            <AlertDialog.Close render={<Button variant="ghost" size="sm" disabled={busy} />}>Cancel</AlertDialog.Close>
            <Button
              variant={danger ? "ghost" : "primary"}
              size="sm"
              disabled={!ready || busy}
              className={cn(danger && "border-bad text-bad hover:border-bad hover:bg-bad hover:text-on")}
              onClick={async () => {
                setBusy(true);
                setError(null);
                try {
                  await onConfirm();
                  setBusy(false);
                  setTyped("");
                  onOpenChange(false);
                } catch (e) {
                  setBusy(false);
                  setError(e instanceof Error ? e.message : "Something went wrong.");
                }
              }}
            >
              {busy ? "Working" : confirmText}
            </Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
