import type { Metadata } from "next";
import { GoogleCallback } from "@/components/auth/google-callback";

export const metadata: Metadata = { title: "Signing in" };

export default function Page() {
  return <GoogleCallback />;
}
