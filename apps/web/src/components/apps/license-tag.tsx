import { StatusTag } from "@/components/dashboard/status";
import type { CatalogApp } from "@vps/types";

/** Only "yes" may be installed (PLAN.md section 5). */
export const canInstall = (app: CatalogApp) => app.license.commercialHosting === "yes";

/** `short` drops the license name, for places that already show it. */
export function LicenseTag({ app, short }: { app: CatalogApp; short?: boolean }) {
  const { name, commercialHosting } = app.license;
  if (commercialHosting === "yes") return <StatusTag tone="ok" text={short ? "Allowed" : `${name} license`} />;
  if (commercialHosting === "pending") return <StatusTag tone="bad" text={short ? "Pending" : "License pending"} />;
  return <StatusTag tone="bad" text={short ? "Not allowed" : "Not licensed for hosting"} />;
}
