"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import type { EgressStatus } from "@/lib/contracts/models";
import { api } from "@/lib/api/client";
export function KpSyncBadge({ enabled }: { enabled: boolean }) {
  const status = useQuery({
    queryKey: ["egress-status"],
    queryFn: () => api<EgressStatus>("/settings/egress"),
    enabled,
    refetchInterval: 60000,
  });
  if (!enabled) return null;
  const label = status.isError
    ? "KP sync unavailable"
    : !status.data
      ? "Checking KP sync"
      : !status.data.configured
        ? "KP sync unconfigured"
        : status.data.lastError
          ? "KP sync needs review"
          : status.data.lastReconcileAt
            ? "KP snapshot received"
            : "Awaiting KP snapshot";
  return (
    <Link
      href="/settings?tab=egress"
      className="hidden rounded-full border border-line bg-raised px-2 py-1 text-xs text-ink-2 lg:inline-flex"
      aria-label={label}
      title={
        status.data?.lastReconcileAt
          ? `Last reconciliation: ${status.data.lastReconcileAt}`
          : label
      }
    >
      {label}
    </Link>
  );
}
