import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

/** Placeholder for screens built in later Phase U steps. */
export function ComingSoon({ crumb, title, step }: { crumb: string; title: string; step: string }) {
  return (
    <section className="pt-[88px] pb-14">
      <p className="label">Console / {crumb}</p>
      <h1 className="mt-[18px]">{title}</h1>
      <p className="mt-5 max-w-[460px] text-[17px] text-dim">This screen is built in step {step}.</p>
      <Link href="/" className={`${buttonVariants({ variant: "ghost" })} mt-8`}>
        Back to instances
      </Link>
    </section>
  );
}
