"use client";
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { useWorkspace } from "@/lib/hooks/use-workspace";
import { useSources } from "@/lib/hooks/use-sources";
import { useUi } from "@/lib/store";
import { ApiError } from "@/lib/api/client";
import { SourceRegistry } from "@/components/sources/source-registry";
import { SourceDetail } from "@/components/sources/source-detail";
import { SourceForm } from "@/components/sources/source-form";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/shared/error-state";
const denied = (error: unknown) =>
  error instanceof ApiError && [401, 403].includes(error.status);

export function SourcesView() {
  const { user } = useWorkspace();
  const domain = useUi((state) => state.domain);
  const params = useSearchParams();
  const router = useRouter();
  const selectedId = params.get("source") ?? undefined;
  const [creating, setCreating] = useState(false);
  // Re-key scoped metadata when the current user's known grants change.
  const viewerKey = JSON.stringify([
    user.id,
    [...user.roles].sort(),
    [...user.domains].sort(),
  ]);
  const { scopes, list, detail, action } = useSources(
    viewerKey,
    domain,
    selectedId,
  );
  const scopeItems = denied(scopes.error) ? [] : (scopes.data?.items ?? []);
  const createOptions = scopeItems.filter(
    (item) => item.scope.domain === domain && item.canCreate,
  );
  const source =
    denied(detail.error) || denied(scopes.error) ? undefined : detail.data;
  const sourceScope = source
    ? scopeItems.find(
        (item) =>
          item.scope.organizationId === source.scope.organizationId &&
          item.scope.businessUnitId === source.scope.businessUnitId &&
          item.scope.domain === source.scope.domain,
      )
    : undefined;
  const canDisable = Boolean(
    source &&
    sourceScope?.canCreate &&
    (user.roles.some((role) => ["admin", "domain_admin"].includes(role)) ||
      (user.roles.includes("data_owner") && source.ownerId === user.id)),
  );
  const select = (id: string) => {
    const next = new URLSearchParams(params.toString());
    next.set("tab", "sources");
    next.set("source", id);
    router.replace(`?${next}`, { scroll: false });
  };
  return (
    <section aria-label="Sources" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold">Sources in {domain}</h2>
          <p className="mt-1 max-w-2xl text-[13px] text-ink-2">
            Register the systems and files that will supply governed data
            products. Metadata registration is available; connector execution is
            planned.
          </p>
        </div>
        {createOptions.length > 0 && !scopes.isFetching && (
          <Button
            variant="primary"
            onClick={() => {
              action.reset();
              setCreating(true);
            }}
          >
            Add source
          </Button>
        )}
      </div>
      {scopes.error && (
        <ErrorState error={scopes.error} retry={() => void scopes.refetch()} />
      )}
      {!scopes.isPending && !scopes.error && !createOptions.length && (
        <p className="text-[13px] text-ink-2">
          Source registration requires source management access in this domain.
          Contact your administrator to assign an active data owner.
        </p>
      )}
      {action.error && !creating && <ErrorState error={action.error} />}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <SourceRegistry
          sources={
            denied(list.error) || denied(scopes.error)
              ? []
              : (list.data?.pages.flatMap((page) => page.items) ?? [])
          }
          scopes={scopeItems}
          selectedId={selectedId}
          loading={list.isPending}
          error={list.error}
          onRetry={() => void list.refetch()}
          onSelect={select}
          hasMore={
            !denied(list.error) && !denied(scopes.error) && list.hasNextPage
          }
          loadingMore={list.isFetchingNextPage}
          onLoadMore={() => void list.fetchNextPage()}
        />
        <SourceDetail
          source={source}
          scope={sourceScope}
          loading={Boolean(selectedId) && detail.isPending}
          error={detail.error}
          onRetry={() => void detail.refetch()}
          canDisable={canDisable}
          disabling={action.isPending}
          onDisable={() => {
            if (source)
              action.mutate(
                { type: "disable", id: source.id },
                { onSuccess: () => toast.success("Source disabled") },
              );
          }}
        />
      </div>
      {creating && (
        <SourceForm
          options={createOptions}
          currentUserId={user.id}
          pending={action.isPending}
          error={action.error}
          onCancel={() => {
            setCreating(false);
            action.reset();
          }}
          onSave={(body) =>
            action.mutate(
              { type: "create", body },
              {
                onSuccess: (registered) => {
                  setCreating(false);
                  toast.success("Source metadata registered");
                  select(registered.id);
                },
              },
            )
          }
        />
      )}
    </section>
  );
}
