"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { auth, errText } from "@/stores";

/** "Continue with Google" plus the divider under it. */
export function GoogleButton({ onError }: { onError: (msg: string) => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Button
        variant="ghost"
        className="w-full"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await auth.google();
            router.push("/dashboard");
          } catch (e) {
            onError(errText(e));
            setBusy(false);
          }
        }}
      >
        <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
          <path fill="currentColor" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3ZM12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22Zm-5.6-8c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.4H3.1a10 10 0 0 0 0 9.2L6.4 14Zm5.6-8c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.4L6.4 10C7.2 7.7 9.4 6 12 6Z" />
        </svg>
        {busy ? "Opening Google" : "Continue with Google"}
      </Button>
      <div className="my-7 flex items-center gap-4">
        <span className="h-px flex-1 bg-line" />
        <span className="label">or with email</span>
        <span className="h-px flex-1 bg-line" />
      </div>
    </>
  );
}
