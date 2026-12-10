import type { Metadata } from "next";
import { Suspense } from "react";
import { AppDetail, AppDetailSkeleton } from "@/components/apps/app-detail";

export const metadata: Metadata = { title: "App" };

export default function AppPage({ params }: PageProps<"/apps/[id]">) {
  return (
    <Suspense fallback={<AppDetailSkeleton />}>
      <Detail params={params} />
    </Suspense>
  );
}

async function Detail({ params }: { params: PageProps<"/apps/[id]">["params"] }) {
  const { id } = await params;
  return <AppDetail id={id} />;
}
