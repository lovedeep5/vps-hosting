import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";

export const metadata: Metadata = { title: "New instance" };

export default function NewInstancePage() {
  return <ComingSoon crumb="New" title="Choose a size." step="U.3" />;
}
