"use client";
import { Button } from "@/components/ui/button";
import { EngineerOnly } from "./engineer";
import { ApiError } from "@/lib/api/client";
export function ErrorState({
  error,
  retry,
}: {
  error: unknown;
  retry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="my-4 rounded-lg border border-bad/30 bg-bad-wash p-4"
    >
      <p className="text-sm font-medium">
        {error instanceof Error
          ? error.message
          : "The request could not be completed. Please retry."}
      </p>
      {error instanceof ApiError && error.traceId && (
        <EngineerOnly>
          <p className="mt-1 font-mono text-xs">Trace {error.traceId}</p>
        </EngineerOnly>
      )}
      {retry && (
        <Button className="mt-3" onClick={retry}>
          Retry
        </Button>
      )}
    </div>
  );
}
