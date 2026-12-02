import { Database } from "lucide-react";
import type {
  SourceConnectionV2,
  SourceScopeOptionsV2,
} from "@/lib/contracts/models";
import { Panel } from "@/components/shared/panel";
import { Empty } from "@/components/shared/empty";
import { ErrorState } from "@/components/shared/error-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  sourceKindLabels,
  sourceStatusLabels,
  sourceStatusTones,
} from "./source-labels";

export function SourceRegistry({
  sources,
  scopes = [],
  selectedId,
  loading = false,
  error,
  onRetry,
  onSelect,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
}: {
  sources: SourceConnectionV2[];
  scopes?: SourceScopeOptionsV2["items"];
  selectedId?: string;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  onSelect: (id: string) => void;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
}) {
  return (
    <section aria-label="Registered sources" className="min-w-0 space-y-3">
      {Boolean(error) && <ErrorState error={error} retry={onRetry} />}
      {loading ? (
        <Panel className="divide-y divide-line">
          <div
            role="status"
            aria-label="Loading sources"
            className="space-y-5 p-4"
          >
            {[0, 1, 2].map((n) => (
              <div key={n} className="space-y-2">
                <Skeleton className="h-5 w-1/2" />
                <Skeleton className="h-4 w-3/4" />
              </div>
            ))}
          </div>
        </Panel>
      ) : sources.length ? (
        <Panel className="overflow-hidden">
          <ul className="divide-y divide-line">
            {sources.map((source) => {
              const scope = scopes.find(
                (item) =>
                  item.scope.organizationId === source.scope.organizationId &&
                  item.scope.businessUnitId === source.scope.businessUnitId &&
                  item.scope.domain === source.scope.domain,
              );
              return (
                <li key={source.id}>
                  <button
                    type="button"
                    aria-pressed={selectedId === source.id}
                    onClick={() => onSelect(source.id)}
                    className={`flex w-full items-start gap-3 px-4 py-4 text-left transition-colors hover:bg-surface ${selectedId === source.id ? "bg-brand-wash" : ""}`}
                  >
                    <Database
                      className="mt-0.5 size-4 shrink-0 text-ink-2"
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-sm font-medium text-ink">
                        {source.name}
                      </span>
                      <span className="mt-1 block text-[13px] text-ink-2">
                        {sourceKindLabels[source.kind]}
                      </span>
                      <span className="mt-1 block text-xs text-ink-2">
                        {scope
                          ? `${scope.organizationName} / ${scope.businessUnitName} / `
                          : ""}
                        {source.scope.domain}
                      </span>
                    </span>
                    <Badge
                      tone={sourceStatusTones[source.status]}
                      className="shrink-0"
                    >
                      {sourceStatusLabels[source.status]}
                    </Badge>
                  </button>
                </li>
              );
            })}
          </ul>
        </Panel>
      ) : !error ? (
        <Empty
          title="No sources registered"
          body="Registered source metadata for this domain will appear here. Add a source to assign its scope and data owner."
        />
      ) : null}
      {hasMore && (
        <Button disabled={loadingMore} onClick={onLoadMore} className="w-full">
          {loadingMore ? "Loading more sources…" : "Load more sources"}
        </Button>
      )}
    </section>
  );
}
