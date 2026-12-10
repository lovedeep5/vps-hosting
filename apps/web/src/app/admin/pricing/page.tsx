import type { Metadata } from "next";
import { AdminPricing } from "@/components/admin/pricing";

export const metadata: Metadata = { title: "Pricing" };

export default function Page() {
  return <AdminPricing />;
}
