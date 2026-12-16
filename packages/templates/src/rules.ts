// What may happen to a template version, and what customers see of an app. Shared by the API and the web mocks.
import type { AdminApp, CatalogApp, TemplateInfo, TemplateStatus } from "@vps/types";

/** draft > tested > published > retired. A version that is not wanted can be retired from any step. */
const MOVES: Record<TemplateStatus, TemplateStatus[]> = {
  draft: ["tested", "retired"],
  tested: ["published", "retired"],
  published: ["retired"],
  retired: [],
};
export const movesFrom = (status: TemplateStatus) => MOVES[status];

/** Can be ordered: a published version, a licence that allows selling, and switched on. */
export const sellable = (a: Pick<AdminApp, "published" | "license" | "enabled">) => a.enabled && !!a.published && a.license.commercialHosting === "yes";

/** The catalog fields a published template sets on its app. */
export const appFields = (t: TemplateInfo) => ({
  name: t.name,
  category: t.category,
  tagline: t.tagline,
  description: t.description,
  features: t.features,
  website: t.website,
  glyph: t.glyph,
  color: t.color,
  license: t.license,
  version: t.version,
  minSize: t.minSize,
});

/**
 * The apps a customer sees. Left out: licences that forbid hosting, apps staff switched off, and apps whose first
 * template is still being written. The rest either can be ordered or say "Not available yet".
 */
export function customerCatalog(apps: AdminApp[]): CatalogApp[] {
  return apps
    .filter((a) => a.license.commercialHosting !== "no")
    .filter((a) => !(!a.enabled && a.published && a.license.commercialHosting === "yes"))
    .filter((a) => !(a.versions > 0 && !a.published))
    .map((a) => {
      const app: Partial<AdminApp> = { ...a, available: sellable(a) };
      delete app.enabled;
      delete app.installs;
      delete app.published;
      delete app.versions;
      return app as CatalogApp;
    });
}
