import type { Metadata } from "next";
import { BillingPage } from "@/components/console/billing-page";

export const metadata: Metadata = { title: "Billing" };

export default function Page() {
  return <BillingPage />;
}
