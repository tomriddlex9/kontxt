"use client";
import { useUi } from "@/lib/store";

/** Renders children only when Engineer view is on. */
export function EngineerOnly({ children }: { children: React.ReactNode }) {
  const on = useUi((s) => s.engineerView);
  return on ? <>{children}</> : null;
}

export function Code({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <code
      className={`rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[12px] text-ink ${className}`}
    >
      {children}
    </code>
  );
}
