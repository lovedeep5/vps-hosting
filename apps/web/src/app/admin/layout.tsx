import type { Metadata } from "next";
import { AdminGate } from "@/components/admin/ui";
import { ConsoleShell } from "@/components/console/console-shell";
import { MockPanel } from "@/components/dev/mock-panel";

export const metadata: Metadata = { title: { template: "%s · Admin", default: "Admin" } };

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <>
      <ConsoleShell area="admin">
        <AdminGate>{children}</AdminGate>
      </ConsoleShell>
      <MockPanel />
    </>
  );
}
