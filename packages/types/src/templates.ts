// App templates: one Compose file per app with our settings under `x-app` (docs/specs/phase-2-5-templates.md).
import type { AppColor, AppGlyph, CommercialHosting } from "./catalog.ts";
import type { SizeId } from "./instances.ts";

export type SettingType = "text" | "choice" | "boolean" | "secret" | "generated" | "domain";

/** A value the customer (or we) sets; `key` is the environment variable on the main service. */
export interface TemplateSetting {
  key: string;
  label: string;
  type: SettingType;
  options?: string[];
  default?: string;
  required: boolean;
  /** what changing it later needs */
  change: "restart" | "migration";
}

/** Everything the platform reads out of a template that passed the checks. */
export interface TemplateInfo {
  id: string;
  name: string;
  category: string;
  tagline: string;
  description: string;
  features: string[];
  website: string;
  glyph: AppGlyph;
  color: AppColor;
  license: { name: string; commercialHosting: CommercialHosting; url: string };
  /** image tag of the main service */
  version: string;
  minSize: SizeId;
  main: { service: string; port: number };
  healthPath?: string;
  settings: TemplateSetting[];
  addons: "postgres"[];
  backup: { volumes: string[]; databases: "postgres"[] };
  images: string[];
}

export interface TemplateProblem {
  /** "error" blocks publishing */
  level: "error" | "warn";
  /** 1-based line in the text, when we know it */
  line?: number;
  message: string;
}

export interface TemplateCheck {
  problems: TemplateProblem[];
  /** absent while there is an error */
  info?: TemplateInfo;
}

export type TemplateStatus = "draft" | "tested" | "published" | "retired";

/** A run of the automatic test: a throwaway server, the app installed, checked over https, memory measured. */
export interface TemplateTest {
  id: string;
  status: "queued" | "running" | "passed" | "failed";
  steps: { label: string; state: import("./instances.ts").StepState }[];
  /** while queued: why it has not started */
  note?: string;
  error?: string;
  /** no real server was used */
  simulated?: boolean;
  result?: {
    secondsToHealthy: number;
    memoryTotalMb: number;
    memoryAvailableMb: number;
    swapUsedMb: number;
    diskFreeGb: number;
    /** the plan the test ran on */
    size: string;
  };
  startedAt?: string;
  finishedAt?: string;
}

export interface TemplateVersion {
  id: string;
  number: number;
  status: TemplateStatus;
  /** the Compose file; only a draft can change */
  text: string;
  updatedAt: string;
  /** who saved it last */
  by: string;
  /** the newest test of this version */
  test?: TemplateTest;
}

export interface AdminAppDetail {
  app: import("./admin.ts").AdminApp;
  /** newest first */
  versions: TemplateVersion[];
}
