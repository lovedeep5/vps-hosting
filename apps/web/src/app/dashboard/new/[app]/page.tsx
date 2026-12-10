import type { Metadata } from "next";
import { Suspense } from "react";
import { NewInstance } from "@/components/console/new-instance";

export const metadata: Metadata = { title: "New instance" };

export default function Page({ params }: PageProps<"/dashboard/new/[app]">) {
  return (
    <Suspense>
      <Order params={params} />
    </Suspense>
  );
}

async function Order({ params }: { params: PageProps<"/dashboard/new/[app]">["params"] }) {
  const { app } = await params;
  return <NewInstance appId={app} />;
}
