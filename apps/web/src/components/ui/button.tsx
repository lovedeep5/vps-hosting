import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

// Style guide buttons: square, mono uppercase, 48px (sm 36px), hairline ghost, yellow primary.
// Use buttonVariants() on <Link> for navigation buttons.
const buttonVariants = cva(
  "caps inline-flex shrink-0 select-none items-center justify-center gap-2.5 whitespace-nowrap border " +
    "transition-[transform,border-color,background-color,color] duration-150 active:scale-[.97] " +
    "disabled:pointer-events-none disabled:opacity-40 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "border-yellow bg-yellow text-on",
        ghost: "border-line bg-transparent text-paper hover:border-paper",
        inverse: "border-paper bg-paper text-ink",
        dark: "border-on bg-on text-on-2",
        icon: "border-line text-dim hover:border-dim hover:text-paper",
      },
      size: {
        default: "h-12 px-[22px]",
        sm: "h-9 px-3.5",
        icon: "size-11",
      },
    },
    defaultVariants: { variant: "ghost", size: "default" },
  },
);

function Button({
  className,
  variant,
  size,
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return <ButtonPrimitive data-slot="button" className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

export { Button, buttonVariants };
