import type { Metadata } from "next";
import { AdminCredit } from "@/components/admin/credit";

export const metadata: Metadata = { title: "Credit" };

export default function Page() {
  return <AdminCredit />;
}
