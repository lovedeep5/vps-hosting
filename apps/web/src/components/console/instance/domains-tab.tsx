"use client";

import { Copy, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { StatusTag } from "@/components/dashboard/status";
import { LoadError } from "@/components/shell/load-error";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { errText, IDLE, instanceActions, toast, useDomains } from "@/stores";
import type { Domain, Instance } from "@vps/types";

export function DomainsTab({ i }: { i: Instance }) {
  const entry = useDomains((s) => s.byKey[i.id] ?? IDLE);
  const load = useDomains((s) => s.load);
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Domain | null>(null);
  useEffect(() => void load(i.id), [load, i.id]);

  if (entry.status === "error" && !entry.data) return <LoadError what="domains" message={entry.error} retry={() => load(i.id)} />;

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdding(true);
    setError(null);
    try {
      await instanceActions.addDomain(i.id, name);
      toast("Domain added. Now add the DNS record below.", "info");
      setName("");
    } catch (err) {
      setError(errText(err));
    }
    setAdding(false);
  };

  return (
    <div className="grid gap-6">
      <div>
        <h2 className="text-[17px]">Domains</h2>
        <p className="mt-1 max-w-[680px] text-sm text-dim">
          Your free address always works. Connect your own domain and we issue the SSL certificate once DNS points here.
        </p>
      </div>

      <div className="border border-line">
        {entry.data
          ? entry.data.map((d) => <Row key={d.name} i={i} d={d} onRemove={() => setRemoving(d)} />)
          : [0, 1].map((n) => (
              <div key={n} className="border-b border-line p-5 last:border-b-0">
                <Skeleton className="h-6 w-1/2" />
              </div>
            ))}
      </div>

      <form onSubmit={add} className="border border-line p-5">
        <label htmlFor="new-domain" className="label">
          Connect a domain
        </label>
        <div className="mt-3 flex flex-wrap gap-2.5">
          <input
            id="new-domain"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="blog.example.com"
            spellCheck={false}
            className="h-12 min-w-0 flex-1 basis-[260px] border border-line bg-transparent px-4 font-mono text-sm outline-none focus:border-paper"
          />
          <Button variant="primary" type="submit" disabled={adding || !name.trim()}>
            {adding ? "Adding" : "Add domain"}
          </Button>
        </div>
        {error && <p className="mt-2 text-sm text-bad">{error}</p>}
      </form>

      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${removing?.name}?`}
        confirmText="Remove domain"
        danger
        onConfirm={async () => {
          await instanceActions.removeDomain(i.id, removing!.name);
          toast("Domain removed.");
        }}
      >
        <p>Visitors to {removing?.name} will stop reaching {i.name}. Your free address keeps working.</p>
      </ConfirmDialog>
    </div>
  );
}

function Row({ i, d, onRemove }: { i: Instance; d: Domain; onRemove: () => void }) {
  const [checking, setChecking] = useState(false);
  const check = async () => {
    setChecking(true);
    try {
      const status = await instanceActions.verifyDomain(i.id, d.name);
      toast(status === "active" ? `${d.name} is connected. SSL is ready.` : "DNS has not updated yet. It can take up to an hour.", status === "active" ? "ok" : "info");
    } catch (e) {
      toast(errText(e), "bad");
    }
    setChecking(false);
  };

  return (
    <div className="border-b border-line p-5 last:border-b-0">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <a href={`https://${d.name}`} target="_blank" rel="noreferrer" className="min-w-0 truncate font-mono hover:underline">
          {d.name}
        </a>
        {d.kind === "default" && <span className="label">Free address</span>}
        <span className="ml-auto flex items-center gap-2.5">
          {d.status === "active" ? (
            <StatusTag tone="ok" text="Active, SSL on" />
          ) : d.status === "pending" ? (
            <StatusTag tone="warn" text="Waiting for DNS" pulse />
          ) : (
            <StatusTag tone="bad" text="DNS check failed" />
          )}
          {d.kind === "custom" && (
            <button type="button" aria-label={`Remove ${d.name}`} onClick={onRemove} className="grid size-9 place-items-center border border-line text-dim hover:border-bad hover:text-bad">
              <Trash2 strokeWidth={1.6} className="size-4" />
            </button>
          )}
        </span>
      </div>
      {d.status !== "active" && d.dns && (
        <div className="mt-4 bg-raised p-4">
          <p className="text-sm text-dim">Add this record at your DNS provider, then check:</p>
          <div className="mt-3 grid grid-cols-[auto_auto_1fr_auto] items-center gap-x-6 gap-y-1 font-mono text-sm max-[640px]:grid-cols-1">
            <span className="caps text-dim">Type</span>
            <span className="caps text-dim">Host</span>
            <span className="caps text-dim">Value</span>
            <span />
            <span>{d.dns.type}</span>
            <span>{d.dns.host}</span>
            <span>{d.dns.value}</span>
            <button
              type="button"
              onClick={() => navigator.clipboard?.writeText(d.dns!.value).then(() => toast("Copied."))}
              className="caps flex items-center gap-1.5 text-dim hover:text-paper"
            >
              <Copy strokeWidth={1.6} className="size-3.5" /> Copy
            </button>
          </div>
          <Button variant="ghost" size="sm" className="mt-4" disabled={checking} onClick={check}>
            <RefreshCw strokeWidth={1.6} className={checking ? "animate-spin" : undefined} /> {checking ? "Checking" : "Check DNS"}
          </Button>
        </div>
      )}
    </div>
  );
}
