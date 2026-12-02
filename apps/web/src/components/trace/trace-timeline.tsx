"use client";
import type { TraceStep } from "@/lib/types";
import { useUi } from "@/lib/store";
import { cn } from "@/lib/utils";

const dot: Record<TraceStep["status"], string> = {
  ok: "bg-brand-strong",
  warn: "bg-warn",
  fail: "bg-bad",
  error: "bg-bad",
  skip: "bg-line-strong",
};

/** Step-by-step Orchestrator trace with a time bar per step, like a deploy log. */
export function TraceTimeline({
  steps,
  animate = true,
}: {
  steps: TraceStep[];
  animate?: boolean;
}) {
  const engineer = useUi((s) => s.engineerView);
  const max = Math.max(...steps.map((s) => s.ms), 1);
  const total = steps.reduce((a, s) => a + s.ms, 0);
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-raised">
      {steps.length === 0 && (
        <p className="p-4 text-sm text-ink-2">
          No recorded Orchestrator steps in this package.
        </p>
      )}
      <ol>
        {steps.map((s, i) => (
          <li
            key={s.n}
            className={cn(
              "grid grid-cols-[20px_1fr_120px] items-center gap-3 border-b border-line px-4 py-2.5 last:border-b-0 sm:grid-cols-[20px_1fr_200px]",
              animate && "animate-trace",
            )}
            style={animate ? { animationDelay: `${i * 45}ms` } : undefined}
          >
            <span
              className={cn(
                "size-2 justify-self-center rounded-full",
                dot[s.status],
              )}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[13px] text-ink">
                <span className={cn(s.status === "skip" && "text-ink-2")}>
                  {s.label}
                </span>
                <span className="text-xs text-ink-2">
                  {
                    {
                      ok: "Completed",
                      warn: "Warning",
                      fail: "Failed",
                      error: "Error",
                      skip: "Skipped",
                    }[s.status]
                  }
                </span>
                {engineer && (
                  <span className="font-mono text-[11px] text-ink-2">
                    req {s.req}
                  </span>
                )}
              </div>
              <div className="truncate text-xs text-ink-2">{s.detail}</div>
            </div>
            <div className="flex items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-sunken">
                <div
                  className={cn(
                    "h-full rounded-full",
                    s.status === "fail" || s.status === "error"
                      ? "bg-bad"
                      : s.status === "warn"
                        ? "bg-warn"
                        : "bg-ink-3",
                  )}
                  style={{
                    width: `${Math.max(2, (Math.sqrt(s.ms) / Math.sqrt(max)) * 100)}%`,
                  }}
                />
              </div>
              <span className="tabular w-14 text-right text-xs text-ink-2">
                {s.ms} ms
              </span>
            </div>
          </li>
        ))}
      </ol>
      <div className="flex items-center justify-between border-t border-line bg-surface px-4 py-2 text-xs text-ink-2">
        <span>Recorded Orchestrator steps</span>
        <span className="tabular font-medium text-ink">{total} ms total</span>
      </div>
    </div>
  );
}
