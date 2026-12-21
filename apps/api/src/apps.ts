// The app catalog and its templates: what customers can order, and the staff screens that add and publish apps.
// Rules for templates and visibility are in @vps/templates, shared with the web mocks.
import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply } from "fastify";
import { and, asc, auditLog, catalogApps, desc, eq, inArray, instances, isNull, sqlTag, templateTests, templateVersions, users, type Db } from "@vps/db";
import { appFields, BUILTIN, checkTemplate, customerCatalog, movesFrom, templateFromCommand } from "@vps/templates";
import { startingApps } from "@vps/types/seed";
import type { AdminApp, AdminAppDetail, CatalogApp, TemplateInfo, TemplateStatus, TemplateTest } from "@vps/types";
import { requireStaff } from "./auth.ts";
import { loadPricing } from "./catalog.ts";
import { pgError } from "./sales.ts";

const columns = (f: ReturnType<typeof appFields>) => ({
  name: f.name,
  category: f.category,
  tagline: f.tagline,
  description: f.description,
  features: f.features,
  website: f.website,
  glyph: f.glyph,
  color: f.color,
  licenseName: f.license.name,
  licenseUrl: f.license.url,
  hosting: f.license.commercialHosting,
  version: f.version,
  minSize: f.minSize,
});

/**
 * Adds the starting catalog and our own templates where they are missing. A template we changed becomes a new published
 * version while ours is still the one on sale; once staff publish their own, the admin area owns the app.
 */
export async function seedApps(db: Db) {
  await db.transaction(async (tx) => {
    await tx.execute(sqlTag`select pg_advisory_xact_lock(727003)`);
    for (const a of startingApps) {
      const info = columns({ ...a, license: a.license });
      // apps without a template start switched off, so publishing one later does not put it on sale by itself
      await tx
        .insert(catalogApps)
        .values({ id: a.id, ...info, enabled: false })
        .onConflictDoUpdate({ target: catalogApps.id, set: { ...info, enabled: false }, setWhere: eq(catalogApps.tagline, "") });
    }
    for (const text of BUILTIN) {
      const t = checkTemplate(text).info;
      if (!t) throw new Error("A shipped template does not pass the checks.");
      const versions = await tx.select().from(templateVersions).where(eq(templateVersions.appId, t.id));
      const live = versions.find((v) => v.status === "published");
      if (versions.length && !(live?.by === "system" && live.text !== text)) continue;
      const [app] = await tx.select({ hosting: catalogApps.hosting, enabled: catalogApps.enabled }).from(catalogApps).where(eq(catalogApps.id, t.id));
      const allowed = t.license.commercialHosting === "yes";
      // an update keeps what staff chose, unless the license is what kept the app off sale until now
      const enabled = allowed && (!live || app.hosting !== "yes" || app.enabled);
      await tx.update(catalogApps).set({ ...columns(appFields(t)), enabled }).where(eq(catalogApps.id, t.id));
      if (live) await tx.update(templateVersions).set({ status: "retired", updatedAt: new Date() }).where(eq(templateVersions.id, live.id));
      const number = Math.max(0, ...versions.map((v) => v.number)) + 1;
      await tx.insert(templateVersions).values({ id: `tpl_${randomUUID()}`, appId: t.id, number, text, status: "published", by: "system" });
    }
  });
}

/** Every app as staff see it. */
async function adminApps(db: Db): Promise<AdminApp[]> {
  const [rows, versions, installs, pricing] = await Promise.all([
    db.select().from(catalogApps).orderBy(asc(catalogApps.name)),
    db.select({ appId: templateVersions.appId, number: templateVersions.number, status: templateVersions.status }).from(templateVersions),
    db.select({ appId: instances.appId, n: sqlTag<number>`count(*)::int` }).from(instances).where(isNull(instances.deletedAt)).groupBy(instances.appId),
    loadPricing(db),
  ]);
  const memory = new Map(pricing.sizes.map((s) => [s.id as string, s.memoryGb]));
  return rows.map((a) => {
    const mine = versions.filter((v) => v.appId === a.id);
    const prices = pricing.plans.filter((p) => p.onSale && (memory.get(p.size) ?? 0) >= (memory.get(a.minSize) ?? 0)).map((p) => p.prices[1]);
    return {
      id: a.id,
      name: a.name,
      category: a.category,
      tagline: a.tagline,
      description: a.description,
      features: a.features,
      website: a.website,
      glyph: a.glyph as CatalogApp["glyph"],
      color: a.color as CatalogApp["color"],
      license: { name: a.licenseName, commercialHosting: a.hosting, url: a.licenseUrl },
      version: a.version,
      minSize: a.minSize as CatalogApp["minSize"],
      fromPrice: prices.length ? Math.min(...prices) : 0,
      currency: pricing.currency,
      enabled: a.enabled,
      available: false, // set for customers by customerCatalog
      installs: installs.find((i) => i.appId === a.id)?.n ?? 0,
      published: mine.find((v) => v.status === "published")?.number ?? null,
      versions: mine.length,
    };
  });
}

/** The published template of an app, if it can be ordered at all; null otherwise. */
export async function orderableApp(db: Db, appId: string) {
  const [row] = await db
    .select({ app: catalogApps, templateVersionId: templateVersions.id })
    .from(catalogApps)
    .innerJoin(templateVersions, and(eq(templateVersions.appId, catalogApps.id), eq(templateVersions.status, "published")))
    .where(and(eq(catalogApps.id, appId), eq(catalogApps.enabled, true), eq(catalogApps.hosting, "yes")));
  return row ? { ...row.app, templateVersionId: row.templateVersionId } : null;
}

/** The steps of a template test, in order (apps/worker/src/template-test.ts fills them in). */
const TEST_STEPS = ["Creating a server", "Installing Docker and the agent", "Installing the app", "Checking it answers over https", "Measuring memory", "Removing the server"];

const err = (error: string) => ({ error });
const fail = (reply: FastifyReply, code: number, error: string) => reply.code(code).send(err(error));
const textOf = (body: unknown) => {
  const text = (body as { text?: unknown })?.text;
  return typeof text === "string" ? text : "";
};
/** The first thing that stops a template, with its line. */
const firstError = (text: string) => {
  const p = checkTemplate(text).problems.find((x) => x.level === "error");
  return p ? (p.line ? `Line ${p.line}: ${p.message}` : p.message) : null;
};

/** Register inside the authenticated scope. */
export function appRoutes(api: FastifyInstance, db: Db) {
  const staff = { preHandler: requireStaff };
  const log = (tx: Pick<Db, "insert">, by: string, action: string, appId: string, detail?: string) =>
    tx.insert(auditLog).values({ by, action, targetType: "app", targetId: appId, detail });

  async function detail(appId: string): Promise<AdminAppDetail | null> {
    const app = (await adminApps(db)).find((a) => a.id === appId);
    if (!app) return null;
    const rows = await db
      .select({ v: templateVersions, name: users.name, email: users.email })
      .from(templateVersions)
      .leftJoin(users, eq(users.id, templateVersions.by))
      .where(eq(templateVersions.appId, appId))
      .orderBy(desc(templateVersions.number));
    const tests = await db.select().from(templateTests).where(eq(templateTests.appId, appId)).orderBy(desc(templateTests.createdAt));
    const testOf = (t: typeof templateTests.$inferSelect): TemplateTest => ({
      id: t.id,
      status: t.status,
      steps: t.steps,
      note: t.note ?? undefined,
      error: t.error ?? undefined,
      simulated: t.simulated || undefined,
      result: t.result ?? undefined,
      startedAt: t.startedAt?.toISOString(),
      finishedAt: t.finishedAt?.toISOString(),
    });
    return {
      app,
      versions: rows.map(({ v, name, email }) => ({
        id: v.id,
        number: v.number,
        status: v.status,
        text: v.text,
        updatedAt: v.updatedAt.toISOString(),
        by: v.by === "system" ? "Shipped with the platform" : name || email || v.by,
        test: tests.filter((t) => t.versionId === v.id).map(testOf)[0],
      })),
    };
  }

  api.get("/apps", async () => customerCatalog(await adminApps(db)));

  api.get("/admin/apps", staff, async () => adminApps(db));

  api.get<{ Params: { id: string } }>("/admin/apps/:id", staff, async (req, reply) => (await detail(req.params.id)) ?? fail(reply, 404, "That app does not exist."));

  api.post("/admin/templates/check", staff, async (req) => checkTemplate(textOf(req.body)));

  api.post<{ Body: { command?: unknown } }>("/admin/templates/from-command", staff, async (req, reply) => {
    const command = req.body?.command;
    if (typeof command !== "string" || command.length > 10_000) return fail(reply, 400, 'Paste a command that starts with "docker run".');
    try {
      return templateFromCommand(command);
    } catch (e) {
      return fail(reply, 400, e instanceof Error ? e.message : "That command could not be read.");
    }
  });

  /** A new app starts from a template that passes, switched off and with a draft. */
  api.post("/admin/apps", staff, async (req, reply) => {
    const text = textOf(req.body);
    const t: TemplateInfo | undefined = checkTemplate(text).info;
    if (!t) return fail(reply, 400, firstError(text) ?? "The template does not pass the checks.");
    if (t.id === "new") return fail(reply, 400, 'Pick another x-app.id than "new".');
    try {
      await db.transaction(async (tx) => {
        await tx.insert(catalogApps).values({ id: t.id, ...columns(appFields(t)), enabled: false });
        await tx.insert(templateVersions).values({ id: `tpl_${randomUUID()}`, appId: t.id, number: 1, text, by: req.caller.userId });
        await log(tx, req.caller.userId, "app.create", t.id);
      });
    } catch (e) {
      if (pgError(e).code === "23505") return fail(reply, 409, `An app with the id ${t.id} already exists.`);
      throw e;
    }
    return detail(t.id);
  });

  api.patch<{ Params: { id: string }; Body: { enabled?: unknown } }>("/admin/apps/:id", staff, async (req, reply) => {
    const enabled = req.body?.enabled;
    if (typeof enabled !== "boolean") return fail(reply, 400, "Say whether the app is on sale.");
    const app = (await adminApps(db)).find((a) => a.id === req.params.id);
    if (!app) return fail(reply, 404, "That app does not exist.");
    if (enabled && app.license.commercialHosting !== "yes") return fail(reply, 409, `${app.name} cannot be enabled until its license allows hosting.`);
    if (enabled && !app.published) return fail(reply, 409, `Publish a template for ${app.name} first.`);
    await db.transaction(async (tx) => {
      await tx.update(catalogApps).set({ enabled }).where(eq(catalogApps.id, app.id));
      await log(tx, req.caller.userId, enabled ? "app.enable" : "app.disable", app.id);
    });
    return adminApps(db);
  });

  /** A template for an existing app: its id must be the app's. */
  const belongs = (text: string, appId: string) => {
    if (!text.trim() || text.length > 64 * 1024) return "Paste a Compose file of up to 64 KB.";
    const id = checkTemplate(text).info?.id;
    return id && id !== appId ? `x-app.id is "${id}", but this app is "${appId}".` : null;
  };

  // drafts may have problems (they are being written); testing and publishing may not
  api.post<{ Params: { id: string } }>("/admin/apps/:id/versions", staff, async (req, reply) => {
    const appId = req.params.id;
    const text = textOf(req.body);
    const [app] = await db.select({ id: catalogApps.id }).from(catalogApps).where(eq(catalogApps.id, appId));
    if (!app) return fail(reply, 404, "That app does not exist.");
    const problem = belongs(text, appId);
    if (problem) return fail(reply, 400, problem);
    await db.transaction(async (tx) => {
      await tx.select({ id: catalogApps.id }).from(catalogApps).where(eq(catalogApps.id, appId)).for("update"); // one new number at a time
      const [{ n }] = await tx.select({ n: sqlTag<number>`coalesce(max(${templateVersions.number}), 0)::int` }).from(templateVersions).where(eq(templateVersions.appId, appId));
      await tx.insert(templateVersions).values({ id: `tpl_${randomUUID()}`, appId, number: n + 1, text, by: req.caller.userId });
      await log(tx, req.caller.userId, "template.draft", appId, `version ${n + 1}`);
    });
    return detail(appId);
  });

  const versionOf = async (tx: Pick<Db, "select">, id: string) => (await tx.select().from(templateVersions).where(eq(templateVersions.id, id)).for("update"))[0];

  api.put<{ Params: { id: string } }>("/admin/versions/:id", staff, async (req, reply) => {
    const text = textOf(req.body);
    const done = await db.transaction(async (tx) => {
      const v = await versionOf(tx, req.params.id);
      if (!v) return { code: 404, error: "That version does not exist." };
      if (v.status !== "draft") return { code: 409, error: "Only a draft can be changed. Start a new version." };
      const problem = belongs(text, v.appId);
      if (problem) return { code: 400, error: problem };
      await tx.update(templateVersions).set({ text, by: req.caller.userId, updatedAt: new Date() }).where(eq(templateVersions.id, v.id));
      await log(tx, req.caller.userId, "template.save", v.appId, `version ${v.number}`);
      return { appId: v.appId };
    });
    return "appId" in done ? detail(done.appId!) : fail(reply, done.code, done.error);
  });

  /** Installs the version on a throwaway server and checks it. The worker runs it; a pass marks a draft tested. */
  api.post<{ Params: { id: string } }>("/admin/versions/:id/test", staff, async (req, reply) => {
    const done = await db.transaction(async (tx) => {
      const v = await versionOf(tx, req.params.id);
      if (!v) return { code: 404, error: "That version does not exist." };
      if (v.status === "retired") return { code: 409, error: "A retired version cannot be tested." };
      if (!checkTemplate(v.text).info) return { code: 409, error: firstError(v.text) ?? "The template does not pass the checks." };
      const [busy] = await tx.select({ id: templateTests.id }).from(templateTests).where(and(eq(templateTests.versionId, v.id), inArray(templateTests.status, ["queued", "running"])));
      if (busy) return { code: 409, error: "This version is already being tested." };
      const steps = TEST_STEPS.map((label) => ({ label, state: "pending" as const }));
      await tx.insert(templateTests).values({ id: `tt_${randomUUID()}`, versionId: v.id, appId: v.appId, steps, createdBy: req.caller.userId });
      await log(tx, req.caller.userId, "template.test", v.appId, `version ${v.number}`);
      return { appId: v.appId };
    });
    return "appId" in done ? detail(done.appId!) : fail(reply, done.code, done.error);
  });

  api.post<{ Params: { id: string }; Body: { status?: TemplateStatus } }>("/admin/versions/:id/status", staff, async (req, reply) => {
    const to = req.body?.status;
    const done = await db.transaction(async (tx) => {
      const v = await versionOf(tx, req.params.id);
      if (!v) return { code: 404, error: "That version does not exist." };
      if (to === "tested") return { code: 409, error: "A version is marked tested by running its test." };
      if (!to || !movesFrom(v.status).includes(to)) return { code: 409, error: `A ${v.status} version cannot be marked ${to}.` };
      const check = checkTemplate(v.text);
      if (to !== "retired" && !check.info) return { code: 409, error: firstError(v.text) ?? "The template does not pass the checks." };
      if (to === "published") {
        const fields = appFields(check.info!);
        await tx.update(templateVersions).set({ status: "retired", updatedAt: new Date() }).where(and(eq(templateVersions.appId, v.appId), eq(templateVersions.status, "published")));
        await tx
          .update(catalogApps)
          .set({ ...columns(fields), ...(fields.license.commercialHosting === "yes" ? {} : { enabled: false }) })
          .where(eq(catalogApps.id, v.appId));
      }
      await tx.update(templateVersions).set({ status: to, updatedAt: new Date() }).where(eq(templateVersions.id, v.id));
      await log(tx, req.caller.userId, `template.${to}`, v.appId, `version ${v.number}`);
      return { appId: v.appId };
    });
    return "appId" in done ? detail(done.appId!) : fail(reply, done.code, done.error);
  });
}
