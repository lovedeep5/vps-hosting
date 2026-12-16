import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminAppPage } from "@/components/admin/app-detail";

export const metadata: Metadata = { title: "App" };

export default function Page({ params }: PageProps<"/admin/catalog/[id]">) {
  return (
    <Suspense>
      <App params={params} />
    </Suspense>
  );
}

async function App({ params }: { params: PageProps<"/admin/catalog/[id]">["params"] }) {
  const { id } = await params;
  return <AdminAppPage id={id} />;
}
