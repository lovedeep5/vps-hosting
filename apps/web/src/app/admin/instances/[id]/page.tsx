import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminInstancePage } from "@/components/admin/detail";

export const metadata: Metadata = { title: "Instance" };

export default function Page({ params }: PageProps<"/admin/instances/[id]">) {
  return (
    <Suspense>
      <Detail params={params} />
    </Suspense>
  );
}

async function Detail({ params }: { params: PageProps<"/admin/instances/[id]">["params"] }) {
  const { id } = await params;
  return <AdminInstancePage id={id} />;
}
