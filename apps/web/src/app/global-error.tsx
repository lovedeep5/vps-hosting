"use client";

import "./globals.css";
import { CrashBlock } from "@/components/shell/error-pages";

/** Last-resort boundary: replaces the root layout, so it brings its own html and body. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en" data-theme="dark">
      <body>
        <main className="mx-auto grid min-h-dvh max-w-[720px] content-center px-6 py-12">
          <CrashBlock error={error} retry={retry} home="/dashboard" />
        </main>
      </body>
    </html>
  );
}
