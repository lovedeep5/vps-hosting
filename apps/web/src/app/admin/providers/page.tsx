import type { Metadata } from "next";
import { AdminProviders } from "@/components/admin/providers";

export const metadata: Metadata = { title: "Providers" };

export default function Page() {
  return <AdminProviders />;
}
