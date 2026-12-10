import type { Metadata } from "next";
import { ConsoleCatalog } from "@/components/console/catalog";

export const metadata: Metadata = { title: "Apps" };

export default function Page() {
  return <ConsoleCatalog />;
}
