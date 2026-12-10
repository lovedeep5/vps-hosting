import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Cells } from "@/components/dashboard/cells";

/** Inline error block for a section whose data failed to load. */
export function LoadError({ what, message, retry }: { what: string; message: string | null; retry: () => void }) {
  return (
    <Cells className="grid-cols-1">
      <div className="flex flex-wrap items-center justify-between gap-6 py-12">
        <div>
          <h2>Can&apos;t load {what}</h2>
          <p className="mt-2 max-w-[460px] text-dim">{message ?? "Could not reach the server."} Your apps keep running.</p>
        </div>
        <Button variant="primary" onClick={retry}>
          <RotateCw strokeWidth={1.6} />
          Try again
        </Button>
      </div>
    </Cells>
  );
}
