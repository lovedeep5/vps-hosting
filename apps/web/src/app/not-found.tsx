import type { Metadata } from "next";
import { Logo } from "@/components/shell/logo";
import { NotFoundBlock } from "@/components/shell/error-pages";

export const metadata: Metadata = { title: "Not found" };

export default function NotFound() {
  return (
    <main className="mx-auto grid min-h-dvh max-w-[720px] content-center gap-8 px-gut py-12">
      <Logo />
      <NotFoundBlock home="/dashboard" homeLabel="Go to your console" />
    </main>
  );
}
