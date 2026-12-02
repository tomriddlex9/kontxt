"use client";
import { useEffect, useState } from "react";
export function MockBootstrap({ children }: { children: React.ReactNode }) {
  const enabled =
    process.env.NODE_ENV === "development" &&
    process.env.NEXT_PUBLIC_MOCKS === "on";
  const [ready, setReady] = useState(!enabled);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!enabled) return;
    import("@/mocks/browser")
      .then(({ worker }) => worker.start({ onUnhandledRequest: "bypass" }))
      .then(() => setReady(true))
      .catch(() =>
        setError(
          "Mock fixtures could not start. Reload or run the integrated local services.",
        ),
      );
  }, [enabled]);
  if (error)
    return (
      <p role="alert" className="p-6">
        {error}
      </p>
    );
  return ready ? (
    children
  ) : (
    <div
      role="status"
      aria-label="Starting fixture mode"
      className="m-6 h-40 animate-pulse rounded bg-sunken"
    />
  );
}
