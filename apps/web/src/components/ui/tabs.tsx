"use client";
import * as React from "react";
import * as Primitive from "@radix-ui/react-tabs";
import { cn } from "@/lib/utils";
export const Tabs = React.forwardRef<
  React.ElementRef<typeof Primitive.Root>,
  React.ComponentPropsWithoutRef<typeof Primitive.Root>
>(({ className, ...props }, ref) => (
  <Primitive.Root ref={ref} className={cn("min-w-0", className)} {...props} />
));
Tabs.displayName = "Tabs";
export const TabsList = React.forwardRef<
  React.ElementRef<typeof Primitive.List>,
  React.ComponentPropsWithoutRef<typeof Primitive.List>
>(({ className, ...props }, ref) => (
  <Primitive.List
    ref={ref}
    className={cn(
      "flex min-w-0 max-w-full items-center gap-5 overflow-x-auto border-b border-line",
      className,
    )}
    {...props}
  />
));
TabsList.displayName = "TabsList";
export const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof Primitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof Primitive.Trigger> & { count?: number }
>(({ className, children, count, ...props }, ref) => (
  <Primitive.Trigger
    ref={ref}
    className={cn(
      "relative -mb-px flex h-10 shrink-0 whitespace-nowrap items-center gap-1.5 border-b-2 border-transparent text-[13px] font-medium text-ink-2 transition-colors hover:text-ink disabled:pointer-events-none disabled:opacity-50 data-[state=active]:border-ink data-[state=active]:text-ink",
      className,
    )}
    {...props}
  >
    {children}
    {count !== undefined && (
      <span className="tabular rounded bg-sunken px-1.5 text-[11px] text-ink-2">
        {count}
      </span>
    )}
  </Primitive.Trigger>
));
TabsTrigger.displayName = "TabsTrigger";
export const TabsContent = React.forwardRef<
  React.ElementRef<typeof Primitive.Content>,
  React.ComponentPropsWithoutRef<typeof Primitive.Content>
>(({ className, ...props }, ref) => (
  <Primitive.Content ref={ref} className={cn("pt-5", className)} {...props} />
));
TabsContent.displayName = "TabsContent";
