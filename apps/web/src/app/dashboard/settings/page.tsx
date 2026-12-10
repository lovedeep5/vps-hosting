import type { Metadata } from "next";
import { ConsolePlaceholder } from "@/components/console/placeholder";

export const metadata: Metadata = { title: "Settings" };

export default function Page() {
  return <ConsolePlaceholder title="Settings" step="U.7" what="Profile, password, notifications and team." />;
}
