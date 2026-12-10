import { AuthShell } from "@/components/auth/auth-shell";
import { MockPanel } from "@/components/dev/mock-panel";
import { Toaster } from "@/components/ui/toaster";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AuthShell>{children}</AuthShell>
      <Toaster />
      <MockPanel />
    </>
  );
}
