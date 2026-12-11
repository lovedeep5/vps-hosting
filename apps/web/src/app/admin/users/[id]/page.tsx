import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminUserPage } from "@/components/admin/detail";

export const metadata: Metadata = { title: "User" };

export default function Page({ params }: PageProps<"/admin/users/[id]">) {
  return (
    <Suspense>
      <Detail params={params} />
    </Suspense>
  );
}

async function Detail({ params }: { params: PageProps<"/admin/users/[id]">["params"] }) {
  const { id } = await params;
  return <AdminUserPage id={id} />;
}
