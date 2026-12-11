import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminJobPage } from "@/components/admin/detail";

export const metadata: Metadata = { title: "Job" };

export default function Page({ params }: PageProps<"/admin/jobs/[id]">) {
  return (
    <Suspense>
      <Detail params={params} />
    </Suspense>
  );
}

async function Detail({ params }: { params: PageProps<"/admin/jobs/[id]">["params"] }) {
  const { id } = await params;
  return <AdminJobPage id={id} />;
}
