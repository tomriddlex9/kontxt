import type {
  SourceConnectionV2,
  SourceScopeOptionsV2,
} from "@/lib/contracts/models";
import { Panel, PanelHeader } from "@/components/shared/panel";
import { EngineerOnly } from "@/components/shared/engineer";
import { ErrorState } from "@/components/shared/error-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  sourceKindLabels,
  sourceStatusLabels,
  sourceStatusTones,
} from "./source-labels";

export function SourceDetail({
  source,
  scope,
  loading = false,
  error,
  onRetry,
  canDisable = false,
  disabling = false,
  onDisable,
}: {
  source?: SourceConnectionV2;
  scope?: SourceScopeOptionsV2["items"][number];
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  canDisable?: boolean;
  disabling?: boolean;
  onDisable?: () => void;
}) {
  if (error) return <ErrorState error={error} retry={onRetry} />;
  if (loading)
    return (
      <Panel className="space-y-4 p-4">
        <div role="status" aria-label="Loading source details">
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="mt-4 h-40 w-full" />
        </div>
      </Panel>
    );
  if (!source)
    return (
      <Panel className="p-5">
        <h3 className="text-sm font-semibold">Source details</h3>
        <p className="mt-2 text-[13px] text-ink-2">
          Select a registered source to review its owner, scope and verification
          evidence.
        </p>
      </Panel>
    );
  const verifiedLabels = {
    not_run: "Not run",
    passed: "Passed",
    failed: "Failed",
  };
  const owner = scope?.owners.find((item) => item.id === source.ownerId);
  const hasCapabilities = Object.values(source.capabilities).some(Boolean);
  return (
    <Panel>
      <PanelHeader
        title={source.name}
        description={sourceKindLabels[source.kind]}
      />
      <div className="space-y-5 p-4">
        <Badge tone={sourceStatusTones[source.status]}>
          {sourceStatusLabels[source.status]}
        </Badge>
        <dl className="space-y-3 text-[13px]">
          <div>
            <dt className="text-ink-2">Scope</dt>
            <dd className="mt-0.5 font-medium">
              {scope
                ? `${scope.organizationName} / ${scope.businessUnitName} / `
                : ""}
              {source.scope.domain}
            </dd>
          </div>
          <div>
            <dt className="text-ink-2">Data owner</dt>
            <dd className="mt-0.5 font-medium">
              {owner?.name ?? "Assigned data owner"}
            </dd>
          </div>
          <div>
            <dt className="text-ink-2">Credential reference</dt>
            <dd className="mt-0.5">
              {source.credentialReferenceConfigured
                ? "Configured; verification required"
                : "Not configured"}
            </dd>
          </div>
        </dl>
        <div className="border-t border-line pt-4">
          <h4 className="text-[13px] font-semibold">Verification evidence</h4>
          <dl className="mt-3 space-y-2 text-[13px]">
            {(["local", "live"] as const).map((kind) => (
              <div
                key={kind}
                className="flex items-center justify-between gap-3"
              >
                <dt>
                  {kind === "local"
                    ? "Local verification"
                    : "Live provider verification"}
                </dt>
                <dd>
                  <Badge
                    tone={
                      source.verification[kind].status === "passed"
                        ? "brand"
                        : source.verification[kind].status === "failed"
                          ? "bad"
                          : "neutral"
                    }
                  >
                    {verifiedLabels[source.verification[kind].status]}
                  </Badge>
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs text-ink-2">
            Local checks do not establish a working live connection or grant
            access to business data.
          </p>
        </div>
        {!hasCapabilities && (
          <div className="rounded-md border border-dashed border-line-strong bg-surface p-3">
            <h4 className="text-[13px] font-semibold">
              Connector setup is planned
            </h4>
            <p className="mt-1 text-[13px] text-ink-2">
              Secure configuration, connection tests, uploads and catalog
              discovery are not available yet. Registering metadata does not
              connect this source to Context facts.
            </p>
          </div>
        )}
        <EngineerOnly>
          <dl className="space-y-2 border-t border-line pt-3 text-xs">
            <div>
              <dt className="text-ink-2">Source ID</dt>
              <dd className="break-all font-mono">{source.id}</dd>
            </div>
            <div>
              <dt className="text-ink-2">Created</dt>
              <dd>{source.createdAt}</dd>
            </div>
          </dl>
        </EngineerOnly>
        {canDisable && source.status !== "disabled" && (
          <div className="border-t border-line pt-3">
            <Button variant="danger" disabled={disabling} onClick={onDisable}>
              {disabling ? "Disabling source…" : "Disable source"}
            </Button>
          </div>
        )}
      </div>
    </Panel>
  );
}
