"use client";
import type { ComponentProps } from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { cn } from "@/lib/utils";

export function Tabs(props: ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root {...props} className={cn("min-w-0", props.className)} />
  );
}

export function TabsList({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <TabsPrimitive.List
      className={cn(
        "flex min-w-0 max-w-full items-center gap-5 overflow-x-auto border-b border-line",
        className,
      )}
    >
      {children}
    </TabsPrimitive.List>
  );
}

export function TabsTrigger({
  value,
  children,
  count,
}: {
  value: string;
  children: React.ReactNode;
  count?: number;
}) {
  return (
    <TabsPrimitive.Trigger
      value={value}
      className="relative -mb-px flex h-10 shrink-0 whitespace-nowrap items-center gap-1.5 border-b-2 border-transparent text-[13px] font-medium text-ink-2 transition-colors hover:text-ink data-[state=active]:border-ink data-[state=active]:text-ink"
    >
      {children}
      {count !== undefined && (
        <span className="tabular rounded bg-sunken px-1.5 text-[11px] text-ink-2">
          {count}
        </span>
      )}
    </TabsPrimitive.Trigger>
  );
}

export function TabsContent({
  value,
  children,
  className,
}: {
  value: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <TabsPrimitive.Content
      value={value}
      className={cn("pt-5 focus-visible:outline-none", className)}
    >
      {children}
    </TabsPrimitive.Content>
  );
}
