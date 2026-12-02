"use client";
import { ResponsiveContainer } from "recharts";
import type { ComponentProps, ReactNode } from "react";
/** Shared responsive chart surface; semantic content belongs to its product area. */
export function ChartContainer({
  children,
  label,
  className = "",
}: {
  children: ComponentProps<typeof ResponsiveContainer>["children"];
  label: string;
  className?: string;
}) {
  return (
    <div role="img" aria-label={label} className={`h-80 min-w-0 ${className}`}>
      <ResponsiveContainer width="100%" height="100%">
        {children}
      </ResponsiveContainer>
    </div>
  );
}
export function ChartCaption({ children }: { children: ReactNode }) {
  return <p className="mt-3 text-xs text-ink-2">{children}</p>;
}
