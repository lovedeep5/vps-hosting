import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";

export const metadata: Metadata = { title: "Instance" };

// Does not read params yet (built in U.4), so the page stays fully static.
export default function InstancePage() {
  return <ComingSoon crumb="Instances" title="Instance detail." step="U.4" />;
}
