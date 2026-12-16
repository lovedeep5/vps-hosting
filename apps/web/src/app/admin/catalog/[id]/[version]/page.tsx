import type { Metadata } from "next";
import { Suspense } from "react";
import { TemplateEditor } from "@/components/admin/template-editor";

export const metadata: Metadata = { title: "Template" };

export default function Page({ params }: PageProps<"/admin/catalog/[id]/[version]">) {
  return (
    <Suspense>
      <Version params={params} />
    </Suspense>
  );
}

async function Version({ params }: { params: PageProps<"/admin/catalog/[id]/[version]">["params"] }) {
  const { id, version } = await params;
  return <TemplateEditor appId={id} version={version} />;
}
