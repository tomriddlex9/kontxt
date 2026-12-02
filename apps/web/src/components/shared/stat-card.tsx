"use client";
import Link from "next/link";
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
  return (
    <div className="group relative">
      <Link
        href={href}
        aria-current={active ? "true" : undefined}
        className={cn(
          "flex h-[88px] flex-col justify-between rounded-lg border bg-raised px-4 py-3 transition-colors",
          active ? "border-ink" : "border-line hover:border-line-strong",
        )}
      >
        <div className="flex items-center justify-between text-[13px] text-ink-2">
          {label}
          <span
            className={cn(
              "[&_svg]:size-4",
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
      {items && items.length > 0 && (
        <div className="invisible absolute hidden md:block left-0 top-[calc(100%+6px)] z-30 w-72 rounded-lg border border-line bg-raised p-1 opacity-0 shadow-[var(--shadow-pop)] transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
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
      )}
    </div>
  );
}
