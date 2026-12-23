import type { Metadata } from "next";
import { AdminBackups } from "@/components/admin/backups";

export const metadata: Metadata = { title: "Backups" };

export default function Page() {
  return <AdminBackups />;
}
