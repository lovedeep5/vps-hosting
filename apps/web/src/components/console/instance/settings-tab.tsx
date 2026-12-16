"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { money, SIZE_ORDER, shortDate } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { errText, ORDERS_ONLY, instanceActions, toast, useApps, useInstances, useOrderOptions } from "@/stores";
import type { Instance, SizeId } from "@vps/types";
import { BASE } from "../nav";
import { SIZE } from "../parts";

export function SettingsTab({ i }: { i: Instance }) {
  return (
    <div className="grid gap-6">
      {!ORDERS_ONLY && <Resize i={i} />}
      <Cancel i={i} />
      <Delete i={i} />
    </div>
  );
}

function Resize({ i }: { i: Instance }) {
  const options = useOrderOptions((s) => s.data);
  const loadOptions = useOrderOptions((s) => s.load);
  const apps = useApps((s) => s.data);
  const loadApps = useApps((s) => s.load);
  const [pick, setPick] = useState<SizeId | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    loadOptions();
    loadApps();
  }, [loadOptions, loadApps]);

  const minSize = apps?.find((a) => a.id === i.appId)?.minSize ?? "1gb";
  // other plans of this instance's tier, priced monthly; sold out where the instance lives = not offered
  const plans = options?.sizes.flatMap((s) => {
    const p = options.plans.find((x) => x.tier === i.tier && x.size === s.id);
    return p ? [{ ...s, price: p.prices[1], soldOut: !p.available[1].includes(i.region.code) }] : [];
  });
  const target = plans?.find((s) => s.id === pick);
  const blocked = i.status !== "running" || !!i.activeJob;
  const smaller = pick && SIZE_ORDER.indexOf(pick) < SIZE_ORDER.indexOf(i.size);

  return (
    <section className="border border-line p-6">
      <h2 className="text-[17px]">Size</h2>
      <p className="mt-1 max-w-[640px] text-sm text-dim">
        {SIZE[i.size]}, {money(i.monthlyPrice)} a month. Resizing backs up, moves the app to a new server and switches traffic. About a minute offline.
      </p>
      {!plans ? (
        <Skeleton className="mt-5 h-28 w-full max-w-[720px]" />
      ) : (
        <div role="radiogroup" aria-label="New size" className="mt-5 grid max-w-[720px] grid-cols-3 border-t border-l border-line max-[640px]:grid-cols-1">
          {plans.map((s) => {
            const current = s.id === i.size;
            const tooSmall = SIZE_ORDER.indexOf(s.id) < SIZE_ORDER.indexOf(minSize);
            const on = pick === s.id;
            return (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={current || tooSmall || s.soldOut || blocked}
                onClick={() => setPick(s.id)}
                className={cn(
                  "border-r border-b border-line p-4 text-left transition-colors disabled:cursor-not-allowed",
                  on ? "bg-paper text-ink" : "hover:bg-raised",
                  (tooSmall || blocked) && !current && "text-dim",
                )}
              >
                <span className={cn("label block", on && "text-ink/60")}>{current ? `${s.name}, current` : s.name}</span>
                <span className="mt-2 block text-[22px] font-bold tracking-[-.02em]">
                  {money(s.price)}
                  <span className={cn("text-sm font-normal", on ? "text-ink/60" : "text-dim")}>/mo</span>
                </span>
                <span className={cn("mt-1 block text-xs", on ? "text-ink/70" : "text-dim")}>
                  {tooSmall ? `${i.appName} needs ${SIZE[minSize]} or more` : s.soldOut && !current ? "Sold out" : `${s.cpu} CPU, ${s.memoryGb} GB, ${s.diskGb} GB disk`}
                </span>
              </button>
            );
          })}
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button variant="primary" size="sm" disabled={!target || blocked} onClick={() => setOpen(true)}>
          {target ? `Resize to ${target.name}` : "Pick a new size"}
        </Button>
        {blocked && <span className="text-sm text-dim">{i.activeJob ? "Wait for the current task to finish." : "Start the instance to resize it."}</span>}
      </div>
      {target && (
        <ConfirmDialog
          open={open}
          onOpenChange={setOpen}
          title={`Resize ${i.name} to ${target.name}?`}
          confirmText="Back up and resize"
          onConfirm={async () => {
            await instanceActions.resize(i.id, target.id);
            setPick(null);
            toast(`Resizing ${i.name}. About two minutes.`, "info");
          }}
        >
          <p>
            {money(i.monthlyPrice)} to {money(target.price)} a month, from the next invoice. {i.appName} is offline for about a minute while traffic moves.
          </p>
          <p>The server gets a new IP address. Custom domains that point at the old address need their A record updated; we show the new one in Domains.</p>
          {smaller && <p className="text-warn">Make sure your data fits in {target.diskGb} GB.</p>}
        </ConfirmDialog>
      )}
    </section>
  );
}

function Cancel({ i }: { i: Instance }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ends = "at the end of the paid period";
  const now = useNow();

  // the paid period is over: the notice above says what happens to the data
  if (i.status === "stopped" && i.cancelAt && now && Date.parse(i.cancelAt) <= now) return null;

  if (i.cancelAt)
    return (
      <section className="border border-line p-6">
        <h2 className="text-[17px]">Cancelled</h2>
        <p className="mt-1 max-w-[640px] text-sm text-dim">
          Stops on {shortDate(i.cancelAt)}. No further charges. Data and backups are kept 30 days after that, then deleted.
        </p>
        <Button
          variant="ghost"
          size="sm"
          className="mt-4"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            instanceActions
              .resume(i.id)
              .then(() => toast(`${i.name} will keep running.`), (e) => toast(errText(e), "bad"))
              .finally(() => setBusy(false));
          }}
        >
          Keep {i.name}
        </Button>
      </section>
    );

  return (
    <section className="border border-line p-6">
      <h2 className="text-[17px]">Cancel</h2>
      <p className="mt-1 max-w-[640px] text-sm text-dim">
        Stops {ends}. It keeps running until then. We keep data and backups for 30 days after, so you can download them or change your mind.
      </p>
      <Button variant="ghost" size="sm" className="mt-4" onClick={() => setOpen(true)}>
        Cancel {i.name}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Cancel ${i.name}?`}
        confirmText="Cancel instance"
        onConfirm={async () => {
          await instanceActions.cancel(i.id);
          toast(`${i.name} is cancelled.`);
        }}
      >
        <p>It runs until the end of the period you paid for, and you are not charged again. There are no refunds.</p>
        <p>You can undo this any time before then.</p>
        <p>If a payment is failing right now, it stops at once and you owe nothing.</p>
      </ConfirmDialog>
    </section>
  );
}

function Delete({ i }: { i: Instance }) {
  const router = useRouter();
  const remove = useInstances((s) => s.remove);
  const [open, setOpen] = useState(false);
  return (
    <section className="border border-bad/60 p-6">
      <h2 className="text-[17px] text-bad">Delete now</h2>
      <p className="mt-1 max-w-[640px] text-sm text-dim">
        Deletes the server, its data and all backups right away. There are no refunds for the rest of the paid period (to stop when it ends, cancel instead). This
        cannot be undone, so download a backup first.
      </p>
      <Button variant="ghost" size="sm" className="mt-4 border-bad text-bad hover:border-bad hover:bg-bad hover:text-on" disabled={!!i.activeJob} onClick={() => setOpen(true)}>
        Delete {i.name}
      </Button>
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
        <p>The server, its data and every backup are deleted now. This cannot be undone.</p>
      </ConfirmDialog>
    </section>
  );
}
