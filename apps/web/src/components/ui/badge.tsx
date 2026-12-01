import { cn } from "@/lib/utils";

const tone = {
  neutral: "bg-sunken text-ink-2 border-line",
  brand: "bg-brand-wash text-brand-ink border-brand/30",
  warn: "bg-warn-wash text-ink border-warn/25",
  bad: "bg-bad-wash text-bad border-bad/25",
  info: "bg-info-wash text-info border-info/25",
  outline: "bg-transparent text-ink-2 border-line",
} as const;

export type Tone = keyof typeof tone;

export function Badge({
  tone: t = "neutral",
  dot,
  className,
  children,
}: {
  tone?: Tone;
  dot?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-[22px] items-center gap-1.5 rounded-full border px-2 text-xs font-medium",
        tone[t],
        className,
      )}
    >
      {dot && <span className="size-1.5 rounded-full bg-current" aria-hidden />}
      {children}
    </span>
  );
}
