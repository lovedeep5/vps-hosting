import type { Metadata } from "next";
import { Suspense } from "react";
import { Checkout } from "@/components/console/checkout";

export const metadata: Metadata = { title: "Checkout" };

export default function Page({ params }: PageProps<"/dashboard/checkout/[id]">) {
  return (
    <Suspense>
      <Pay params={params} />
    </Suspense>
  );
}

async function Pay({ params }: { params: PageProps<"/dashboard/checkout/[id]">["params"] }) {
  const { id } = await params;
  return <Checkout id={id} />;
}
