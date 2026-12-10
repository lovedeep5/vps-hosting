import { MockPanel } from "@/components/dev/mock-panel";
import { TopNav } from "@/components/shell/top-nav";

export default function ConsoleLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <TopNav />
      <main className="mx-auto max-w-[1440px] px-gut pb-24">{children}</main>
      <MockPanel />
    </>
  );
}
