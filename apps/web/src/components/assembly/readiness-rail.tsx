import type { Readiness } from "@/lib/contracts/models";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/shared/error-state";
export function ReadinessRail({
  readiness,
  loading = false,
  error,
  onFix,
  onRetry,
}: {
  readiness?: Readiness;
  loading?: boolean;
  error?: unknown;
  onFix: (blocker: Readiness["blockers"][number]) => void;
  onRetry: () => void;
}) {
  return (
    <section
      className="rounded-lg border border-line bg-raised p-4"
      aria-label="Readiness"
    >
      <h2 className="text-sm font-semibold" aria-live="polite">
        {error && readiness
          ? "Last recorded readiness"
          : loading && !readiness
            ? "Checking readiness…"
            : `Readiness${readiness ? ` · ${readiness.blockers.length} to do` : ""}`}
      </h2>
      {loading && !readiness && (
        <div
          className="mt-3 space-y-3 animate-pulse"
          role="status"
          aria-label="Loading readiness"
        >
          <div className="h-8 rounded bg-sunken" />
          <div className="h-8 rounded bg-sunken" />
        </div>
      )}
      {error != null && <ErrorState error={error} retry={onRetry} />}
      {readiness && (
        <ul className="mt-3 divide-y divide-line">
          {readiness.blockers.map((blocker) => (
            <li
              key={blocker.id}
              className="flex items-start justify-between gap-2 py-3 text-xs"
            >
              <span>{blocker.text}</span>
              <Button size="sm" onClick={() => onFix(blocker)}>
                {blocker.fix || "Fix"}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {readiness?.ready && (
        <p className="mt-3 text-sm text-brand-ink">
          {error
            ? "The last check was ready; retry to confirm the current artifact."
            : "Ready to send for approval"}
        </p>
      )}
      {!loading && !readiness && error == null && (
        <p className="mt-3 text-sm text-ink-2">
          No readiness result recorded.{" "}
          <button className="underline" onClick={onRetry}>
            Check readiness
          </button>
        </p>
      )}
    </section>
  );
}
