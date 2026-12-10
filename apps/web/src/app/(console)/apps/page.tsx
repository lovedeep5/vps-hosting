import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";

export const metadata: Metadata = { title: "Apps" };

export default function AppsPage() {
  return <ComingSoon crumb="Apps" title="Pick an app." step="U.2" />;
}
