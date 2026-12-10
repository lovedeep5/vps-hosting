import type { Metadata } from "next";
import { ConsolePlaceholder } from "@/components/console/placeholder";

export const metadata: Metadata = { title: "Billing" };

export default function Page() {
  return <ConsolePlaceholder title="Billing" step="U.5" what="Plan per instance, invoices and payment method." />;
}
