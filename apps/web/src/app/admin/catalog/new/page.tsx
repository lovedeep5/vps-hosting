import type { Metadata } from "next";
import { TemplateEditor } from "@/components/admin/template-editor";

export const metadata: Metadata = { title: "New app" };

export default function Page() {
  return <TemplateEditor />;
}
