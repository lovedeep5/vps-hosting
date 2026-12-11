"use client";

import { Monitor, ShieldCheck, Smartphone } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { StatusTag } from "@/components/dashboard/status";
import { LoadError } from "@/components/shell/load-error";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CodeInput, Field, inputClass, PasswordField, Switch } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { dayTimeInline } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { errText, toast, useInstances, useSessions, useSettings } from "@/stores";
import type { AccountSettings, NotificationKey } from "@vps/types";
import { PageTitle } from "./parts";

const ZONES = ["Asia/Kolkata", "Asia/Singapore", "Asia/Dubai", "Europe/London", "Europe/Berlin", "America/New_York", "America/Los_Angeles", "Australia/Sydney", "UTC"];
const NOTES: { key: NotificationKey; title: string; text: string }[] = [
  { key: "instanceDown", title: "Instance down", text: "When a health check fails for 5 minutes, and when it recovers." },
  { key: "updateAvailable", title: "Updates ready", text: "When a new version of one of your apps is available." },
  { key: "backupFailed", title: "Backup failed", text: "When a nightly backup does not finish." },
  { key: "billing", title: "Billing", text: "Invoices, failed payments and trials ending." },
  { key: "product", title: "Product news", text: "New apps and features. About once a month." },
];

/** Account settings. States: loading, error, ready. */
export function SettingsPage() {
  const data = useSettings((s) => s.data);
  const status = useSettings((s) => s.status);
  const error = useSettings((s) => s.error);
  const load = useSettings((s) => s.load);
  useEffect(() => void load(), [load]);

  const title = <PageTitle title="Settings" sub="Your profile, sign-in and email notifications." />;
  if (status === "error" && !data)
    return (
      <>
        {title}
        <LoadError what="your settings" message={error} retry={load} />
      </>
    );
  if (!data)
    return (
      <>
        {title}
        <div className="grid gap-6" aria-label="Loading">
          {[0, 1, 2].map((n) => (
            <Skeleton key={n} className="h-48 w-full" />
          ))}
        </div>
      </>
    );

  return (
    <>
      {title}
      <div className="border-t border-line">
        <Profile s={data} key={`${data.name}|${data.email}|${data.timezone}`} />
        <Password />
        <TwoFactor s={data} />
        <Sessions />
        <Notifications s={data} />
        <ExportData />
        <DeleteAccount />
      </div>
    </>
  );
}

function Section({ title, text, children, danger }: { title: string; text: string; children: React.ReactNode; danger?: boolean }) {
  return (
    <section className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-10 border-b border-line py-9 max-[980px]:grid-cols-1 max-[980px]:gap-5">
      <div>
        <h2 className={cn("text-[17px]", danger && "text-bad")}>{title}</h2>
        <p className="mt-1.5 max-w-[340px] text-sm text-dim">{text}</p>
      </div>
      <div className="min-w-0 max-w-[640px]">{children}</div>
    </section>
  );
}

function Profile({ s }: { s: AccountSettings }) {
  const update = useSettings((x) => x.updateProfile);
  const [name, setName] = useState(s.name);
  const [email, setEmail] = useState(s.email);
  const [tz, setTz] = useState(s.timezone);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = name !== s.name || email !== s.email || tz !== s.timezone;

  return (
    <Section title="Profile" text="Your name appears on invoices. Changing your email sends a confirmation to the new address.">
      <form
        className="grid gap-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await update({ name: name.trim(), email: email.trim(), timezone: tz });
            toast(email.trim() !== s.email ? "Saved. Confirm the new email from your inbox." : "Profile saved.");
          } catch (err) {
            setError(errText(err));
          }
          setBusy(false);
        }}
      >
        <div className="grid grid-cols-2 gap-5 max-[640px]:grid-cols-1">
          <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          <Field label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </div>
        <label className="block">
          <span className="label">Time zone</span>
          <select value={tz} onChange={(e) => setTz(e.target.value)} className={cn(inputClass, "mt-2 bg-ink")}>
            {ZONES.map((z) => (
              <option key={z} value={z}>
                {z.replace("_", " ")}
              </option>
            ))}
          </select>
          <span className="mt-1.5 block text-sm text-dim">Used for backup times, logs and emails.</span>
        </label>
        {error && <p className="text-sm text-bad">{error}</p>}
        <div>
          <Button variant="primary" size="sm" type="submit" disabled={!dirty || busy}>
            {busy ? "Saving" : "Save profile"}
          </Button>
        </div>
      </form>
    </Section>
  );
}

function Password() {
  const change = useSettings((x) => x.changePassword);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Section title="Password" text="At least 10 characters. Other devices stay signed in; sign them out below if you need to.">
      <form
        className="grid gap-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await change(current, next);
            toast("Password changed.");
            setCurrent("");
            setNext("");
          } catch (err) {
            setError(errText(err));
          }
          setBusy(false);
        }}
      >
        <div className="grid grid-cols-2 gap-5 max-[640px]:grid-cols-1">
          <PasswordField label="Current password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
          <PasswordField label="New password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
        </div>
        {error && <p className="text-sm text-bad">{error}</p>}
        <div>
          <Button variant="primary" size="sm" type="submit" disabled={!current || !next || busy}>
            {busy ? "Saving" : "Change password"}
          </Button>
        </div>
      </form>
    </Section>
  );
}

/** Fake QR for the mock: a deterministic pattern with the three finder squares. */
function MockQr() {
  const n = 25;
  const cells: [number, number][] = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (((x * 7 + y * 13 + x * y) % 5) < 2) cells.push([x, y]);
  const finder = (x: number, y: number) => (
    <g key={`${x}-${y}`}>
      <rect x={x} y={y} width={7} height={7} fill="var(--ink)" />
      <rect x={x + 1} y={y + 1} width={5} height={5} fill="var(--paper)" />
      <rect x={x + 2} y={y + 2} width={3} height={3} fill="var(--ink)" />
    </g>
  );
  return (
    <svg viewBox={`-2 -2 ${n + 4} ${n + 4}`} className="size-40 bg-paper" role="img" aria-label="QR code for your authenticator app">
      {cells.filter(([x, y]) => !((x < 8 && y < 8) || (x > n - 9 && y < 8) || (x < 8 && y > n - 9))).map(([x, y]) => (
        <rect key={`${x}.${y}`} x={x} y={y} width={1} height={1} fill="var(--ink)" />
      ))}
      {finder(0, 0)}
      {finder(n - 7, 0)}
      {finder(0, n - 7)}
    </svg>
  );
}

function TwoFactor({ s }: { s: AccountSettings }) {
  const set = useSettings((x) => x.setTwoFactor);
  const [setup, setSetup] = useState(false);
  const [off, setOff] = useState(false);
  const [code, setCode] = useState("");
  return (
    <Section title="Two-step sign-in" text="Ask for a code from an authenticator app after your password. Recommended.">
      <div className="flex flex-wrap items-center justify-between gap-4 border border-line p-5">
        <div className="flex items-center gap-3">
          <ShieldCheck strokeWidth={1.6} className={cn("size-5", s.twoFactor ? "text-ok" : "text-dim")} />
          <div>
            <p className="font-semibold">Authenticator app</p>
            <p className="text-sm text-dim">{s.twoFactor ? "On. You are asked for a code when you sign in." : "Off."}</p>
          </div>
        </div>
        {s.twoFactor ? (
          <Button variant="ghost" size="sm" onClick={() => setOff(true)}>
            Turn off
          </Button>
        ) : (
          <Button variant="primary" size="sm" onClick={() => (setCode(""), setSetup(true))}>
            Set up
          </Button>
        )}
      </div>

      <ConfirmDialog
        open={setup}
        onOpenChange={setSetup}
        title="Set up two-step sign-in"
        confirmText="Turn on"
        onConfirm={async () => {
          await set(true, code);
          toast("Two-step sign-in is on.");
        }}
      >
        <p>Scan this with Google Authenticator, 1Password or similar, then enter the 6-digit code it shows.</p>
        <div className="my-3 flex flex-wrap items-center gap-5">
          <MockQr />
          <div className="min-w-0">
            <p className="label">Or enter this key</p>
            <p className="mt-1.5 font-mono text-sm break-all text-paper">JBSW Y3DP EHPK 3PXP</p>
          </div>
        </div>
        <CodeInput value={code} onChange={setCode} />
      </ConfirmDialog>
      <ConfirmDialog
        open={off}
        onOpenChange={setOff}
        title="Turn off two-step sign-in?"
        confirmText="Turn off"
        danger
        onConfirm={async () => {
          await set(false);
          toast("Two-step sign-in is off.");
        }}
      >
        <p>Anyone with your password can then sign in. You can turn it back on any time.</p>
      </ConfirmDialog>
    </Section>
  );
}

function Sessions() {
  const list = useSessions((s) => s.data);
  const load = useSessions((s) => s.load);
  const revoke = useSessions((s) => s.revoke);
  const revokeOthers = useSessions((s) => s.revokeOthers);
  const now = useNow();
  useEffect(() => void load(), [load]);
  const others = list?.filter((s) => !s.current).length ?? 0;

  return (
    <Section title="Signed-in devices" text="Sign out anything you do not recognise, then change your password.">
      <ul className="border border-line">
        {list
          ? list.map((s) => {
              const Icon = /iphone|android/i.test(s.device) ? Smartphone : Monitor;
              return (
                <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-5 py-4 last:border-b-0">
                  <Icon strokeWidth={1.6} className="size-5 text-dim" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{s.device}</p>
                    <p className="text-sm text-dim">
                      {s.location} · {s.current ? "Active now" : now ? `Last active ${dayTimeInline(s.lastActiveAt, now)}` : ""}
                    </p>
                  </div>
                  {s.current ? (
                    <StatusTag tone="ok" text="This device" />
                  ) : (
                    <Button variant="ghost" size="sm" onClick={() => revoke(s.id).then(() => toast(`Signed out ${s.device}.`), (e) => toast(errText(e), "bad"))}>
                      Sign out
                    </Button>
                  )}
                </li>
              );
            })
          : [0, 1].map((n) => (
              <li key={n} className="border-b border-line p-5 last:border-b-0">
                <Skeleton className="h-10 w-full" />
              </li>
            ))}
      </ul>
      {others > 1 && (
        <Button variant="ghost" size="sm" className="mt-4" onClick={() => revokeOthers().then(() => toast("Signed out all other devices."), (e) => toast(errText(e), "bad"))}>
          Sign out all other devices
        </Button>
      )}
    </Section>
  );
}

function Notifications({ s }: { s: AccountSettings }) {
  const save = useSettings((x) => x.setNotifications);
  const [saving, setSaving] = useState<NotificationKey | null>(null);
  return (
    <Section title="Email notifications" text={`Sent to ${s.email}. Security emails (new sign-in, password change) are always on.`}>
      <ul className="border border-line">
        {NOTES.map((n) => (
          <li key={n.key} className="flex items-center gap-4 border-b border-line px-5 py-4 last:border-b-0">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{n.title}</p>
              <p className="text-sm text-dim">{n.text}</p>
            </div>
            <Switch
              label={n.title}
              checked={s.notifications[n.key]}
              disabled={saving === n.key}
              onChange={async (v) => {
                setSaving(n.key);
                try {
                  await save({ ...s.notifications, [n.key]: v });
                  toast(`${n.title} emails ${v ? "on" : "off"}.`);
                } catch (e) {
                  toast(errText(e), "bad");
                }
                setSaving(null);
              }}
            />
          </li>
        ))}
      </ul>
    </Section>
  );
}

function ExportData() {
  const request = useSettings((x) => x.requestExport);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  return (
    <Section title="Export your data" text="Account details, invoices and the latest backup of every instance, as one archive. Ready in a few minutes.">
      {sentTo ? (
        <p className="text-sm">We are preparing it. The download link goes to {sentTo} and works for 7 days.</p>
      ) : (
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            request()
              .then((r) => setSentTo(r.email), (e) => toast(errText(e), "bad"))
              .finally(() => setBusy(false));
          }}
        >
          {busy ? "Starting" : "Export everything"}
        </Button>
      )}
    </Section>
  );
}

function DeleteAccount() {
  const router = useRouter();
  const instances = useInstances((s) => s.data);
  const loadInstances = useInstances((s) => s.load);
  const del = useSettings((x) => x.deleteAccount);
  const [open, setOpen] = useState(false);
  useEffect(() => void loadInstances(), [loadInstances]);
  const count = instances?.length ?? 0;

  return (
    <Section title="Delete account" danger text="Closes your account and removes your data within 30 days. Invoices are kept, as the law requires.">
      <p className="text-sm text-dim">
        {count > 0 ? `You have ${count} ${count === 1 ? "instance" : "instances"}. Delete ${count === 1 ? "it" : "them"} first, from each instance's Settings tab. Export your data before you do.` : "You have no instances, so you can delete your account."}
      </p>
      <Button variant="ghost" size="sm" className="mt-4 border-bad text-bad hover:border-bad hover:bg-bad hover:text-on" disabled={count > 0 || !instances} onClick={() => setOpen(true)}>
        Delete account
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Delete your account?"
        confirmText="Delete account"
        danger
        typeToConfirm="DELETE"
        onConfirm={async () => {
          await del();
          router.push("/signup");
        }}
      >
        <p>This cannot be undone. You are signed out everywhere.</p>
      </ConfirmDialog>
    </Section>
  );
}
