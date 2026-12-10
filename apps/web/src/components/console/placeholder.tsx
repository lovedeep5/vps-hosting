import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { BASE } from "./nav";

/** Stand-in for console screens built in later Phase U steps. */
export function ConsolePlaceholder({ title, step, what }: { title: string; step: string; what: string }) {
  return (
    <>
      <h1 className="text-[32px] tracking-[-.035em]">{title}</h1>
      <div className="mt-8 border border-dashed border-line p-10">
        <p className="label">Step {step}</p>
        <p className="mt-3 max-w-[520px] text-dim">{what}</p>
        <Link href={BASE} className={`${buttonVariants({ variant: "ghost", size: "sm" })} mt-6`}>
          Back to overview
        </Link>
      </div>
    </>
  );
}
