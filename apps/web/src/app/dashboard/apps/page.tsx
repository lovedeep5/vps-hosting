import type { Metadata } from "next";
import { ConsolePlaceholder } from "@/components/console/placeholder";

export const metadata: Metadata = { title: "Apps" };

export default function Page() {
  return <ConsolePlaceholder title="Apps" step="U.3" what="Pick an app, choose a size and region, and start the trial." />;
}
