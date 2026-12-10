import type { Metadata } from "next";
import { ConsolePlaceholder } from "@/components/console/placeholder";

export const metadata: Metadata = { title: "Instance" };

export default function Page() {
  return <ConsolePlaceholder title="Instance" step="U.4" what="Overview, backups, environment, domain and logs for one instance, plus the update flow." />;
}
