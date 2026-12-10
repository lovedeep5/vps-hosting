import type { Metadata } from "next";
import { ConsoleShell } from "@/components/console/console-shell";
import { MockPanel } from "@/components/dev/mock-panel";

export const metadata: Metadata = { title: { template: "%s · Console", default: "Console" } };

export default function DashboardLayout({ children }: LayoutProps<"/dashboard">) {
  return (
    <>
      <ConsoleShell>{children}</ConsoleShell>
      <MockPanel />
    </>
  );
}
