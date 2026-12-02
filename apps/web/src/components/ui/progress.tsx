"use client";
import * as React from "react";
import * as Primitive from "@radix-ui/react-progress";
import { cn } from "@/lib/utils";
export const Progress = React.forwardRef<
  React.ElementRef<typeof Primitive.Root>,
  React.ComponentPropsWithoutRef<typeof Primitive.Root>
>(({ className, value, max = 100, ...props }, ref) => {
  const maximum = max > 0 ? max : 100;
  const current =
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= maximum
      ? value
      : null;
  return (
    <Primitive.Root
      ref={ref}
      max={maximum}
      value={current}
      className={cn(
        "relative h-2 w-full overflow-hidden rounded-full bg-sunken",
        className,
      )}
      {...props}
    >
      <Primitive.Indicator
        className={cn(
          "h-full bg-ink transition-transform",
          current === null
            ? "w-1/3 animate-pulse motion-reduce:animate-none"
            : "w-full",
        )}
        style={
          current === null
            ? undefined
            : { transform: `translateX(-${100 - (current / maximum) * 100}%)` }
        }
      />
    </Primitive.Root>
  );
});
Progress.displayName = "Progress";
