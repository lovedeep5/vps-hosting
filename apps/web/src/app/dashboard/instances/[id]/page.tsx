import type { Metadata } from "next";
import { Suspense } from "react";
import { InstancePage } from "@/components/console/instance/instance-page";

export const metadata: Metadata = { title: "Instance" };

export default function Page({ params }: PageProps<"/dashboard/instances/[id]">) {
  return (
    <Suspense>
      <Detail params={params} />
    </Suspense>
  );
}

async function Detail({ params }: { params: PageProps<"/dashboard/instances/[id]">["params"] }) {
  const { id } = await params;
  return <InstancePage id={id} />;
}
