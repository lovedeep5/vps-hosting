import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";

export const metadata: Metadata = { title: "Billing" };

export default function BillingPage() {
  return <ComingSoon crumb="Billing" title="Billing." step="U.5" />;
}
