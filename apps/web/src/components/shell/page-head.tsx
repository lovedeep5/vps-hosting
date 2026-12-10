import { Reveal } from "@/components/motion";
import { cn } from "@/lib/utils";

/** Page header from the style guide: crumb label, big title, optional lede and a right-hand side slot. */
export function PageHead({
  crumb,
  title,
  lede,
  side,
  className,
}: {
  crumb: React.ReactNode;
  title: React.ReactNode;
  lede?: React.ReactNode;
  side?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-8 pt-[88px] pb-14", className)}>
      <div className="min-w-0">
        <Reveal index={0}>
          <p className="label">{crumb}</p>
        </Reveal>
        <Reveal index={1} className="mt-[18px]">
          {typeof title === "string" ? <h1>{title}</h1> : title}
        </Reveal>
        {lede && (
          <Reveal index={2}>
            <div className="mt-5 max-w-[460px] text-[17px] text-dim">{lede}</div>
          </Reveal>
        )}
      </div>
      {side && <Reveal index={3}>{side}</Reveal>}
    </div>
  );
}
