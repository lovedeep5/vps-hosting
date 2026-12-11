import type { Metadata } from "next";
import { Suspense } from "react";
import { CreateTeam } from "@/components/auth/create-team";

export const metadata: Metadata = { title: "Name your team" };

export default function Page() {
  return (
    <Suspense>
      <CreateTeam />
    </Suspense>
  );
}
