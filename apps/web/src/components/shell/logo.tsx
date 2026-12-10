import Link from "next/link";

/** Three skewed bars, last one yellow (style guide mark). */
export function Logo() {
  return (
    <Link href="/" className="caps flex items-center gap-2.5 font-bold">
      <span className="flex items-end gap-[3px]" aria-hidden>
        <i className="block h-2.5 w-[5px] -skew-x-[18deg] bg-paper" />
        <i className="block h-3.5 w-[5px] -skew-x-[18deg] bg-paper" />
        <i className="block h-[18px] w-[5px] -skew-x-[18deg] bg-yellow" />
      </span>
      YourBrand
    </Link>
  );
}
