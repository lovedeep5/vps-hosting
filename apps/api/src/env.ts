// The variables a customer adds to their own instance. The template's variables are shown as managed and cannot be
// overridden. Secrets are write-only: they go out empty, and an empty secret coming back keeps the saved value.
// The server agent (Phase 3) will write these next to the template's own when it starts the app.
import type { FastifyInstance } from "fastify";
import { and, eq, instances, isNull, templateVersions, type Db } from "@vps/db";
import { templateEnvKeys } from "@vps/templates";
import type { EnvVar } from "@vps/types";
import { requireTeamAdmin } from "./auth.ts";

const NAME = /^[A-Za-z_]\w{0,127}$/;
const MAX_VARS = 100;
const MAX_VALUE = 8 * 1024;

export function envRoutes(api: FastifyInstance, db: Db, baseDomain: string) {
  const find = async (orgId: string, id: string) =>
    (
      await db
        .select({ name: instances.name, env: instances.env, template: templateVersions.text })
        .from(instances)
        .leftJoin(templateVersions, eq(templateVersions.id, instances.templateVersionId))
        .where(and(eq(instances.id, id), eq(instances.orgId, orgId), isNull(instances.deletedAt)))
    )[0];
  type Row = NonNullable<Awaited<ReturnType<typeof find>>>;

  const managedKeys = (row: Row) => new Set(["APP_URL", ...(row.template ? templateEnvKeys(row.template) : [])]);
  const view = (row: Row): EnvVar[] => [
    ...[...managedKeys(row)].map((key) => ({
      key,
      value: key === "APP_URL" ? `https://${row.name}.${baseDomain}` : "",
      secret: key !== "APP_URL",
      managed: true,
      description: key === "APP_URL" ? "Public address." : "Set by us.",
    })),
    ...row.env.map((v) => ({ key: v.key, value: v.secret ? "" : v.value, secret: v.secret, managed: false })),
  ];

  const missing = { error: "That instance does not exist." };

  api.get<{ Params: { id: string } }>("/instances/:id/env", async (req, reply) => {
    const row = await find(req.caller.orgId, req.params.id);
    return row ? view(row) : reply.code(404).send(missing);
  });

  api.put<{ Params: { id: string }; Body: unknown }>("/instances/:id/env", { preHandler: requireTeamAdmin }, async (req, reply) => {
    const row = await find(req.caller.orgId, req.params.id);
    if (!row) return reply.code(404).send(missing);
    const refuse = (error: string) => reply.code(400).send({ error });
    if (!Array.isArray(req.body) || req.body.length > MAX_VARS) return refuse(`Send a list of up to ${MAX_VARS} variables.`);

    const managed = managedKeys(row);
    const next: typeof row.env = [];
    for (const v of req.body as Partial<EnvVar>[]) {
      if (v?.managed) continue;
      const key = typeof v?.key === "string" ? v.key.trim() : "";
      let value = typeof v?.value === "string" ? v.value : "";
      const secret = v?.secret === true;
      if (!key) continue;
      if (!NAME.test(key)) return refuse(`"${key.slice(0, 60)}" is not a valid name. Use letters, numbers and underscores.`);
      if (managed.has(key)) return refuse(`${key} is set by us and cannot be changed.`);
      if (next.some((o) => o.key === key)) return refuse(`${key} is set twice.`);
      if (value.length > MAX_VALUE) return refuse(`The value of ${key} is too long.`);
      if (secret && !value) {
        const old = row.env.find((o) => o.key === key && o.secret);
        if (!old) return refuse(`Enter a value for ${key}.`);
        value = old.value;
      }
      next.push({ key, value, secret });
    }
    await db.update(instances).set({ env: next }).where(eq(instances.id, req.params.id));
    return view({ ...row, env: next });
  });
}
