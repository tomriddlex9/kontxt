"use client";
import { ErrorState } from "@/components/shared/error-state";
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  return (
    <main className="mx-auto max-w-xl p-6">
      <h1 className="text-2xl font-semibold">This page could not load</h1>
      <ErrorState error={error} retry={reset} />
    </main>
  );
}
