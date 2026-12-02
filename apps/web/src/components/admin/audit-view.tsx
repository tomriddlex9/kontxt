"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { AuditEventSchema } from "@/lib/contracts/schemas";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorState } from "@/components/shared/error-state";
import { Button } from "@/components/ui/button";
import { AuditTable } from "./audit-table";
export function AuditView() {
  const query = useQuery({
    queryKey: ["audit"],
    queryFn: async () => AuditEventSchema.array().parse(await api("/audit")),
  });
  return (
    <>
      <PageHeader
        title="Access and audit"
        description="Recorded actions within your authorized domains. Global account and credential administration requires an administrator."
        actions={
          <Button
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            Refresh events
          </Button>
        }
      />
      {query.error && (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      )}{" "}
      {query.data ? (
        <AuditTable events={query.data} />
      ) : (
        query.isPending && (
          <p role="status" className="text-sm">
            Loading audit events…
          </p>
        )
      )}
    </>
  );
}
