"use client";

import { RotateCw } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** 404 body. Used inside the console shell and on the bare root page. */
export function NotFoundBlock({ home, homeLabel }: { home: string; homeLabel: string }) {
  return (
    <div className="border border-line p-10 max-[640px]:p-6">
      <p className="label">404</p>
      <h1 className="mt-3 text-[32px] tracking-[-.035em]">This page does not exist.</h1>
      <p className="mt-2 max-w-[520px] text-dim">The link may be old, or the thing it pointed to was deleted.</p>
      <Link href={home} className={cn(buttonVariants({ variant: "primary", size: "sm" }), "mt-6")}>
        {homeLabel}
      </Link>
    </div>
  );
}

/** Crash body for error boundaries. Logs the error; `retry` re-renders the segment. */
export function CrashBlock({ error, retry, home }: { error: unknown; retry: () => void; home: string }) {
  useEffect(() => console.error(error), [error]);
  const digest = typeof error === "object" && error && "digest" in error ? String((error as { digest?: string }).digest) : null;
  return (
    <div className="border border-bad/60 p-10 max-[640px]:p-6">
      <p className="label text-bad">Something broke</p>
      <h1 className="mt-3 text-[32px] tracking-[-.035em]">This page hit an error.</h1>
      <p className="mt-2 max-w-[520px] text-dim">
        Your apps are not affected; this is only the dashboard. Try again, and if it keeps happening, send us the code below.
      </p>
      {digest && <p className="mt-3 font-mono text-xs text-dim">Error {digest}</p>}
      <div className="mt-6 flex flex-wrap gap-2.5">
        <Button variant="primary" size="sm" onClick={retry}>
          <RotateCw strokeWidth={1.6} /> Try again
        </Button>
        <Link href={home} className={buttonVariants({ variant: "ghost", size: "sm" })}>
          Back to overview
        </Link>
      </div>
    </div>
  );
}
