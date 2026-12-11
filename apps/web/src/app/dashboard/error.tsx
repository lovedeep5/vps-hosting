"use client";

import { CrashBlock } from "@/components/shell/error-pages";

export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  return <CrashBlock error={error} retry={retry} home="/dashboard" />;
}
