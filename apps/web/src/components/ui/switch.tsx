"use client";
import * as React from "react";
import * as Primitive from "@radix-ui/react-switch";
import { cn } from "@/lib/utils";
export interface SwitchProps extends React.ComponentPropsWithoutRef<
  typeof Primitive.Root
> {
  label?: string;
}
export const Switch = React.forwardRef<
  React.ElementRef<typeof Primitive.Root>,
  SwitchProps
>(({ className, label, ...props }, ref) => (
  <Primitive.Root
    ref={ref}
    aria-label={label}
    className={cn(
      "relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full border border-line-strong bg-sunken transition-colors disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-brand-strong data-[state=checked]:bg-brand-strong",
      className,
    )}
    {...props}
  >
    <Primitive.Thumb className="block size-3.5 translate-x-[1px] rounded-full bg-white transition-transform data-[state=checked]:translate-x-[15px]" />
  </Primitive.Root>
));
Switch.displayName = "Switch";
