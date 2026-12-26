import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "@radix-ui/react-slot";
import { cn } from "@/lib/utils";

const button = cva(
  "inline-flex items-center justify-center gap-2 font-medium tracking-wide transition-colors duration-150 disabled:opacity-50 disabled:pointer-events-none min-h-11 px-5 text-sm rounded-[var(--radius)]",
  {
    variants: {
      variant: {
        primary: "bg-burgundy text-white hover:bg-oxblood",
        champagne: "bg-champagne text-oxblood hover:bg-[#e0c08a]",
        outline: "border border-border-strong text-text hover:bg-surface-2",
        outlineLight: "border border-champagne/60 text-ivory hover:bg-white/10",
        ghost: "text-text hover:bg-surface-2",
        danger: "bg-danger text-white hover:opacity-90",
      },
      size: { md: "", sm: "min-h-9 px-3", lg: "min-h-12 px-7 text-[15px]" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof button> & { asChild?: boolean };

export function Button({ className, variant, size, asChild, ...props }: ButtonProps) {
  const Comp = asChild ? Slot : "button";
  return <Comp className={cn(button({ variant, size }), className)} {...props} />;
}

/** Class string for link-styled buttons: <Link className={buttonClass({variant:"primary"})}>. */
export const buttonClass = (v?: VariantProps<typeof button>) => button(v);
