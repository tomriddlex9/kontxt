import { Slot } from "./slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import * as React from "react";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-ink text-white hover:bg-ink/85",
        destructive: "bg-bad text-white hover:bg-bad/90",
        outline: "border border-line bg-raised text-ink hover:bg-surface",
        link: "text-ink underline-offset-4 hover:underline",
        primary: "bg-ink text-white hover:bg-ink/85",
        secondary:
          "border border-line bg-raised text-ink hover:border-line-strong hover:bg-surface",
        ghost: "text-ink-2 hover:bg-sunken hover:text-ink",
        brand: "bg-brand-ink text-white hover:bg-brand-ink/90",
        danger:
          "border border-line bg-raised text-bad hover:border-bad/40 hover:bg-bad-wash",
      },
      size: {
        default: "h-8 rounded-md px-3 text-[13px]",
        "icon-sm": "size-7 rounded-md",
        "icon-lg": "size-10 rounded-lg",
        sm: "h-7 rounded-md px-2.5 text-[13px]",
        md: "h-8 rounded-md px-3 text-[13px]",
        lg: "h-10 rounded-lg px-4 text-sm",
        icon: "size-8 rounded-md",
      },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

export interface ButtonProps
  extends
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size }), className)}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";
