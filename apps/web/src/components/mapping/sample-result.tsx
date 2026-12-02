import type { MappingSampleResult } from "@/lib/contracts/models";
import { ErrorState } from "@/components/shared/error-state";
export function MappingSampleState({
  result,
  pending = false,
  error,
  employeeName,
}: {
  result?: MappingSampleResult;
  pending?: boolean;
  error?: unknown;
  employeeName?: string;
}) {
  return (
    <div aria-live="polite" aria-busy={pending} className="mt-3 space-y-3">
      {pending && (
        <div
          role="status"
          aria-label="Resolving mapping sample"
          className="h-16 animate-pulse rounded bg-sunken"
        >
          <span className="sr-only">Resolving test sample</span>
        </div>
      )}
      {error != null && <ErrorState error={error} />}{" "}
      {result && (
        <div className="rounded border border-line bg-surface p-3 text-sm">
          <p className="font-medium">
            {result.available
              ? result.masked
                ? "Resolved sample · personal data masked"
                : "Resolved sample"
              : result.reason === "source_unavailable"
                ? "Test source unavailable"
                : result.reason === "invalid_input"
                  ? "Invalid provided test value"
                  : "Sample fact missing"}
          </p>
          {result.available && (
            <p className="mt-2 break-words">
              Value:{" "}
              {result.masked
                ? "[Masked personal data]"
                : typeof result.value === "object"
                  ? JSON.stringify(result.value)
                  : String(result.value)}
            </p>
          )}
          <p className="mt-2 text-xs text-ink-2">
            Recorded sample for {employeeName ?? result.employeeId}
          </p>
          <p className="mt-2 text-xs text-ink-2">
            Source: {result.source}
            {result.asOf ? ` · As of ${result.asOf}` : ""}
            {result.cached ? " · Cached" : ""}
          </p>
          <p className="mt-2 text-xs text-ink-2">
            This tests a mapping against synthetic data. It does not decide
            policy eligibility, grant access or record passing examples.
          </p>
        </div>
      )}
    </div>
  );
}
