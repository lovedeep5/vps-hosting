import type { Metadata } from "next";
import { AdminInstances } from "@/components/admin/instances";

export const metadata: Metadata = { title: "Instances" };

export default function Page() {
  return <AdminInstances />;
}
