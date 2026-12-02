"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { cn } from "@/lib/utils";

export function StatCard({
  label,
  value,
  icon,
  href,
  active,
  items,
  tone,
}: {
  label: string;
  value: number | string;
  icon: React.ReactNode;
  href: string;
  active?: boolean;
  items?: { label: string; sub?: string; href: string }[];
  tone?: "warn" | "bad";
}) {
  const [dismissed, setDismissed] = useState(false);
  const trigger = useRef<HTMLAnchorElement>(null);
  return (
    <div
      className="group relative"
      onPointerEnter={() => setDismissed(false)}
      onFocusCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setDismissed(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          trigger.current?.focus();
          setDismissed(true);
        }
      }}
    >
      <Link
        ref={trigger}
        href={href}
        aria-current={active ? "true" : undefined}
        className={cn(
          "flex h-full min-h-[88px] flex-col justify-between gap-2 rounded-lg border bg-raised px-4 py-3 transition-colors",
          active ? "border-ink" : "border-line hover:border-line-strong",
        )}
      >
        <div className="flex items-start justify-between gap-2 text-[13px] text-ink-2">
          {label}
          <span
            className={cn(
              "shrink-0 pt-0.5 [&_svg]:size-4",
              tone === "warn"
                ? "text-ink-2"
                : tone === "bad"
                  ? "text-bad"
                  : "text-ink-2",
            )}
            aria-hidden
          >
            {icon}
          </span>
        </div>
        <div className="tabular text-2xl font-semibold text-ink">{value}</div>
      </Link>
      {!dismissed && items && items.length > 0 && (
        <div className="invisible absolute left-0 top-full z-30 hidden w-72 max-w-[calc(100vw-32px)] pt-1.5 opacity-0 transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100 md:block">
          <div className="rounded-lg border border-line bg-raised p-1 shadow-[var(--shadow-pop)]">
            {items.slice(0, 5).map((it) => (
              <Link
                key={it.href + it.label}
                href={it.href}
                className="block rounded-md px-2.5 py-1.5 hover:bg-sunken"
              >
                <div className="truncate text-[13px] text-ink">{it.label}</div>
                {it.sub && <div className="text-xs text-ink-2">{it.sub}</div>}
              </Link>
            ))}
            <Link
              href={href}
              className="mt-1 block border-t border-line px-2.5 py-1.5 text-center text-xs text-ink-2 hover:text-ink"
            >
              View all
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
