import type { HTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
const tones = {
  neutral: "bg-sunken text-ink-2 border-line",
  brand: "bg-brand-wash text-brand-ink border-brand/30",
  warn: "bg-warn-wash text-ink border-warn/25",
  bad: "bg-bad-wash text-bad border-bad/25",
  info: "bg-info-wash text-info border-info/25",
  outline: "bg-transparent text-ink-2 border-line",
} as const;
export type Tone = keyof typeof tones;
export const badgeVariants = cva(
  "inline-flex h-[22px] items-center gap-1.5 rounded-full border px-2 text-xs font-medium",
  {
    variants: {
      variant: {
        default: tones.neutral,
        secondary: tones.neutral,
        success: tones.brand,
        warning: tones.warn,
        danger: tones.bad,
        destructive: tones.bad,
        info: tones.info,
        neutral: tones.neutral,
        outline: tones.outline,
      },
    },
    defaultVariants: { variant: "neutral" },
  },
);
export interface BadgeProps
  extends HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {
  tone?: Tone;
  dot?: boolean;
  "data-dot"?: boolean;
}
export function Badge({
  tone,
  variant,
  dot,
  "data-dot": dataDot,
  className,
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        badgeVariants({ variant }),
        tone && !variant && tones[tone],
        className,
      )}
      data-dot={dataDot}
      {...props}
    >
      {(dot || dataDot) && (
        <span className="size-1.5 rounded-full bg-current" aria-hidden />
      )}
      {children}
    </span>
  );
}
