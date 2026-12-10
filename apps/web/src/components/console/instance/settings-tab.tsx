"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { money } from "@/lib/format";
import { toast, useInstances } from "@/stores";
import type { Instance } from "@/types";
import { BASE } from "../nav";
import { SIZE } from "../parts";

export function SettingsTab({ i }: { i: Instance }) {
  const router = useRouter();
  const remove = useInstances((s) => s.remove);
  const [open, setOpen] = useState(false);

  return (
    <div className="grid gap-6">
      <section className="border border-line p-6">
        <h2 className="text-[17px]">Size</h2>
        <p className="mt-1 text-sm text-dim">
          {SIZE[i.size]}, {money(i.monthlyPrice)} a month. Resizing moves the app to a new server with a short restart.
        </p>
        <Button variant="ghost" size="sm" className="mt-4" disabled>
          Change size (coming soon)
        </Button>
      </section>

      <section className="border border-bad/60 p-6">
        <h2 className="text-[17px] text-bad">Delete instance</h2>
        <p className="mt-1 max-w-[640px] text-sm text-dim">
          Deletes the server, its data and all backups. Billing stops at the end of the current period. This cannot be undone, so download what you need
          first.
        </p>
        <Button variant="ghost" size="sm" className="mt-4 border-bad text-bad hover:border-bad hover:bg-bad hover:text-on" disabled={!!i.activeJob} onClick={() => setOpen(true)}>
          Delete {i.name}
        </Button>
      </section>

      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Delete ${i.name}?`}
        confirmText="Delete forever"
        danger
        typeToConfirm={i.name}
        onConfirm={async () => {
          await remove(i.id);
          toast(`${i.name} deleted.`);
          router.push(`${BASE}/instances`);
        }}
      >
        <p>The server, its data and every backup are deleted. This cannot be undone.</p>
      </ConfirmDialog>
    </div>
  );
}
