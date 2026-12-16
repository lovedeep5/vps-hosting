"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AppGlyph } from "@/components/apps/app-glyph";
import { PageTitle, SIZE } from "@/components/console/parts";
import { StatusTag } from "@/components/dashboard/status";
import { LoadError } from "@/components/shell/load-error";
import { Button } from "@/components/ui/button";
import { inputClass } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { errText, IDLE, templateActions, toast, useAdminApp, useTemplateCheck } from "@/stores";
import type { TemplateInfo, TemplateProblem } from "@vps/types";
import { VERSION } from "./app-detail";

/**
 * Write or read a template. `appId` missing: a new app. `version` "new": a new draft from the newest version.
 * States: loading, not found, error, ready (with the checks beside the text).
 */
export function TemplateEditor({ appId, version }: { appId?: string; version?: string }) {
  const entry = useAdminApp((s) => (appId ? (s.byKey[appId] ?? IDLE) : IDLE));
  const load = useAdminApp((s) => s.load);
  useEffect(() => {
    if (appId) void load(appId);
  }, [load, appId]);

  const back = (
    <Link href={appId ? `/admin/catalog/${appId}` : "/admin/catalog"} className="caps mb-6 inline-flex items-center gap-2 text-dim transition-colors hover:text-paper">
      <ArrowLeft strokeWidth={1.6} className="size-3.5" /> {appId ? (entry.data?.app.name ?? "App") : "Catalog"}
    </Link>
  );
  if (!appId)
    return (
      <>
        {back}
        <Editor initial="" />
      </>
    );
  if (entry.status === "error" && !entry.data)
    return (
      <>
        {back}
        <LoadError what="this template" message={entry.error} retry={() => load(appId)} />
      </>
    );
  if (!entry.data)
    return (
      <>
        {back}
        <Skeleton className="h-[480px] w-full" aria-label="Loading" />
      </>
    );
  const found = version === "new" ? entry.data.versions[0] : entry.data.versions.find((v) => String(v.number) === version);
  if (version !== "new" && !found)
    return (
      <>
        {back}
        <div className="border border-line p-10">
          <h1 className="text-[28px] tracking-[-.03em]">No such version.</h1>
        </div>
      </>
    );
  return (
    <>
      {back}
      <Editor key={`${version}-${found?.id}`} appId={appId} initial={found?.text ?? ""} saved={version === "new" ? undefined : found} />
    </>
  );
}

function Editor({ appId, initial, saved }: { appId?: string; initial: string; saved?: { id: string; number: number; status: keyof typeof VERSION } }) {
  const router = useRouter();
  const [text, setText] = useState(initial);
  const [command, setCommand] = useState("");
  const [ignored, setIgnored] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const check = useTemplateCheck((s) => s.result);
  const checking = useTemplateCheck((s) => s.status);
  const ask = useTemplateCheck((s) => s.ask);
  const clear = useTemplateCheck((s) => s.clear);
  const box = useRef<HTMLTextAreaElement>(null);
  const readOnly = !!saved && saved.status !== "draft";

  // check what is typed, once typing pauses
  useEffect(() => {
    if (!text.trim()) return clear();
    const t = setTimeout(() => void ask(text), 400);
    return () => clearTimeout(t);
  }, [text, ask, clear]);
  useEffect(() => clear, [clear]);

  const goTo = (line: number) => {
    const el = box.current;
    if (!el) return;
    const start = text.split("\n").slice(0, line - 1).join("\n").length + (line > 1 ? 1 : 0);
    el.focus();
    el.setSelectionRange(start, start + (text.split("\n")[line - 1]?.length ?? 0));
    el.scrollTop = Math.max(0, (line - 6) * 20);
  };

  const convert = async () => {
    setFailure(null);
    try {
      const r = await templateActions.fromCommand(command);
      setText(r.text);
      setIgnored(r.ignored);
    } catch (e) {
      setFailure(errText(e));
    }
  };

  const save = async () => {
    setBusy(true);
    setFailure(null);
    try {
      if (!appId) {
        const id = await templateActions.create(text);
        toast("App added as a draft.");
        router.push(`/admin/catalog/${id}`);
      } else {
        await (saved ? templateActions.save(appId, saved.id, text) : templateActions.draft(appId, text));
        toast(saved ? "Draft saved." : "New draft saved.");
        router.push(`/admin/catalog/${appId}`);
      }
    } catch (e) {
      setFailure(errText(e));
      setBusy(false);
    }
  };

  const problems = text.trim() ? (check?.problems ?? []) : [];
  const errors = problems.filter((p) => p.level === "error").length;
  return (
    <>
      <PageTitle
        title={!appId ? "New app" : saved ? `Version ${saved.number}` : "New version"}
        sub={readOnly ? "This version can no longer change. Start a new version to edit it." : "One Compose file with our settings under x-app. Images are pinned to exact versions."}
        actions={saved && <StatusTag tone={VERSION[saved.status][0]} text={VERSION[saved.status][1]} />}
      />

      {!appId && (
        <div className="mb-6 border border-line p-5">
          <label htmlFor="command" className="label block">
            Start from a docker run command (optional)
          </label>
          <div className="mt-2 flex flex-wrap gap-2.5">
            <input
              id="command"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && command.trim() && void convert()}
              placeholder="docker run -p 3001:3001 -v data:/app/data louislam/uptime-kuma:1.23.16"
              spellCheck={false}
              className={cn(inputClass, "min-w-[min(100%,320px)] flex-1 font-mono text-sm")}
            />
            <Button variant="ghost" size="sm" disabled={!command.trim()} onClick={convert}>
              Make a draft
            </Button>
          </div>
          {ignored.length > 0 && (
            <div className="mt-3 text-sm text-warn" role="status">
              <p>Not carried over:</p>
              <ul className="mt-1 font-mono text-xs">
                {ignored.map((i) => (
                  <li key={i} className="break-all">
                    {i}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)_360px] items-start gap-6 max-[1100px]:grid-cols-1">
        <div className="border border-line">
          <p className="label border-b border-line px-4 py-3">
            <label htmlFor="template">Template</label>
          </p>
          <textarea
            id="template"
            ref={box}
            value={text}
            readOnly={readOnly}
            onChange={(e) => setText(e.target.value)}
            placeholder={"services:\n  app:\n    image: name:1.2.3\nx-app:\n  id: name"}
            spellCheck={false}
            wrap="off"
            className="block h-[560px] w-full resize-y bg-transparent p-4 font-mono text-[13px] leading-5 outline-none placeholder:text-dim read-only:text-dim focus:bg-raised/40"
          />
          {!readOnly && (
            <div className="flex flex-wrap items-center gap-4 border-t border-line p-4">
              {/* a new app needs a template that passes; a draft of an existing one may still have problems */}
              <Button variant="primary" size="sm" disabled={busy || !text.trim() || (!appId && (!check?.info || checking !== "ready"))} onClick={save}>
                {busy ? "Saving" : !appId ? "Add app" : saved ? "Save draft" : "Save new draft"}
              </Button>
              {failure && (
                <p role="alert" className="text-sm text-bad">
                  {failure}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="grid gap-6">
          <section className="border border-line">
            <p className="label border-b border-line px-4 py-3">Checks</p>
            <div className="p-4 text-sm" aria-live="polite">
              {!text.trim() ? (
                <p className="text-dim">Paste a template to check it.</p>
              ) : checking === "error" ? (
                <p className="text-bad">Could not run the checks. Saving checks it again.</p>
              ) : !check ? (
                <Skeleton className="h-16 w-full" />
              ) : problems.length === 0 ? (
                <p className="text-ok">Nothing to fix.</p>
              ) : (
                <>
                  <p className={errors ? "text-bad" : "text-warn"}>
                    {errors ? `${errors} to fix before it can be published.` : "Can be published. Worth a look:"}
                  </p>
                  <ul className="mt-3 border-t border-line">
                    {problems.map((p, n) => (
                      <Problem key={n} p={p} onLine={goTo} />
                    ))}
                  </ul>
                </>
              )}
            </div>
          </section>
          {text.trim() && check?.info && <Preview t={check.info} />}
        </div>
      </div>
    </>
  );
}

function Problem({ p, onLine }: { p: TemplateProblem; onLine: (line: number) => void }) {
  return (
    <li className="flex items-start gap-3 border-b border-line py-2.5">
      <span aria-hidden className={cn("mt-1.5 size-2 shrink-0", p.level === "error" ? "bg-bad" : "bg-warn")} />
      <span className="min-w-0 flex-1 break-words">{p.message}</span>
      {p.line && (
        <button type="button" onClick={() => onLine(p.line!)} className="caps shrink-0 text-dim hover:text-paper">
          Line {p.line}
        </button>
      )}
    </li>
  );
}

/** How the app will look in the catalog and what it asks of us. */
function Preview({ t }: { t: TemplateInfo }) {
  const rows: [string, string][] = [
    ["Version", t.version],
    ["Smallest plan", SIZE[t.minSize]],
    ["Visitors reach", `${t.main.service}:${t.main.port}`],
    ["Health check", t.healthPath ?? "None"],
    ["Add-ons", t.addons.join(", ") || "None"],
    ["Backed up", [...t.backup.volumes, ...t.backup.databases].join(", ") || "Nothing"],
    ["Settings", t.settings.map((s) => s.label).join(", ") || "None"],
  ];
  return (
    <section className="border border-line">
      <p className="label border-b border-line px-4 py-3">Preview</p>
      <div className="flex items-start gap-3 p-4">
        <AppGlyph glyph={t.glyph} color={t.color} size={40} />
        <div className="min-w-0">
          <p className="font-semibold">{t.name}</p>
          <p className="text-sm text-dim">{t.tagline}</p>
        </div>
      </div>
      <dl className="border-t border-line px-4 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 border-b border-line py-2.5 last:border-b-0">
            <dt className="shrink-0 text-dim">{k}</dt>
            <dd className="min-w-0 text-right break-words">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
