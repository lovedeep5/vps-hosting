import { notFound } from "next/navigation";

/** Unknown paths under this area render the area's not-found page inside the shell. */
export default function Missing() {
  notFound();
}
