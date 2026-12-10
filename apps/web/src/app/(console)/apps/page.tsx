import type { Metadata } from "next";
import { Catalog } from "@/components/apps/catalog";

export const metadata: Metadata = { title: "Apps" };

export default function AppsPage() {
  return <Catalog />;
}
