import { cn } from "@/lib/utils";

/** Hairline grid: 1px lines between cells, no gaps, no radius. Children are the cells. */
export function Cells({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "grid border-t border-l border-line *:min-w-0 *:border-r *:border-b *:border-line *:bg-ink *:p-7 max-[640px]:*:p-5",
        className,
      )}
      {...props}
    />
  );
}

/** Small coloured square used in labels and legends. */
export function Swatch({ className }: { className?: string }) {
  return <span aria-hidden className={cn("mr-2 inline-block size-2 align-[1px]", className)} />;
}
