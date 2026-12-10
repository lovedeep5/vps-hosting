import type { Metadata } from "next";
import { AdminCatalog } from "@/components/admin/catalog";

export const metadata: Metadata = { title: "Catalog" };

export default function Page() {
  return <AdminCatalog />;
}
