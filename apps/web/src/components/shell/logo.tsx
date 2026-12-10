import Link from "next/link";

/** Three skewed bars, last one yellow (style guide mark). */
export function Logo({ href = "/", onClick }: { href?: string; onClick?: () => void }) {
  return (
    <Link href={href} onClick={onClick} className="caps flex items-center gap-2.5 font-bold">
      <span className="flex items-end gap-[3px]" aria-hidden>
        <i className="block h-2.5 w-[5px] -skew-x-[18deg] bg-paper" />
        <i className="block h-3.5 w-[5px] -skew-x-[18deg] bg-paper" />
        <i className="block h-[18px] w-[5px] -skew-x-[18deg] bg-yellow" />
      </span>
      YourBrand
    </Link>
  );
}
