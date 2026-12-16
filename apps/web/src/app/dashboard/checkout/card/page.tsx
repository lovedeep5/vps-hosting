import type { Metadata } from "next";
import { CardPage } from "@/components/console/card-page";

export const metadata: Metadata = { title: "Card" };

export default function Page() {
  return <CardPage />;
}
