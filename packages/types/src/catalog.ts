// App marketplace entries, built from app templates.
import type { SizeId } from "./instances.ts";

/** Whether the app's license lets us sell it as a hosted service. Only "yes" can be installed (PLAN.md section 5). */
export type CommercialHosting = "yes" | "no" | "pending";

/** Icon key for an app without a logo yet. Mapped to an icon in the UI; unknown keys fall back to the initial. */
export type AppGlyph = "pen" | "pulse" | "chart" | "flow" | "git" | "lock" | "cloud" | "mail" | "database" | "box";

/** Brand swatch behind the glyph; one of the style-guide fruit colours. */
export type AppColor = "paper" | "yellow" | "rind" | "blueberry" | "dragonfruit" | "watermelon";

/** A marketplace entry. Built from an app template (data, not code). */
export interface CatalogApp {
  id: string; // slug, e.g. "ghost"
  name: string;
  category: string;
  /** one line for the catalog card */
  tagline: string;
  /** a short paragraph for the detail page */
  description: string;
  /** what the user gets, shown as a list on the detail page */
  features: string[];
  version: string;
  glyph: AppGlyph;
  color: AppColor;
  website: string;
  license: { name: string; commercialHosting: CommercialHosting; url: string };
  /** smallest server size the template supports */
  minSize: SizeId;
  /** monthly price of minSize, minor units */
  fromPrice: number;
  currency: string;
  /** false: listed, but cannot be ordered yet (no published template, or the licence is not cleared) */
  available: boolean;
}
