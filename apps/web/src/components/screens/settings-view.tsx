"use client";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import type {
  Settings,
  EgressStatus,
  EgressReconcileResult,
} from "@/lib/contracts/models";
import { api, json } from "@/lib/api/client";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorState } from "@/components/shared/error-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Panel } from "@/components/shared/panel";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
export function SettingsView({ tab }: { tab: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const query = useQuery({
    queryKey: ["settings"],
    queryFn: () => api<Settings>("/settings"),
  });
  const egress = useQuery({
    queryKey: ["egress-status"],
    queryFn: () => api<EgressStatus>("/settings/egress"),
    enabled: tab === "egress",
  });
  const reconcile = useMutation({
    mutationFn: () =>
      api<EgressReconcileResult>("/settings/egress:reconcile", json({})),
    onSuccess: (result) => {
      toast.success(
        result.status === "complete"
          ? "Knowledge mirror reconciled"
          : "Reconciliation completed with quarantined events",
      );
      void egress.refetch();
    },
  });
  const form = useForm<Omit<Settings, "agentAdapter">>({ values: query.data });
  const save = useMutation({
    mutationFn: (values: Omit<Settings, "agentAdapter">) => {
      const {
        reviewDays,
        maxChainDepth,
        autoAcceptRegistryMappings,
        agentsEnabled,
        egressEnabled,
      } = values;
      return api<Settings>("/settings", {
        method: "PATCH",
        body: JSON.stringify({
          reviewDays,
          maxChainDepth,
          autoAcceptRegistryMappings,
          agentsEnabled,
          egressEnabled,
        }),
      });
    },
    onSuccess: () => {
      toast.success("Settings saved");
      void query.refetch();
    },
  });
  return (
    <>
      <PageHeader
        title="Configuration"
        description="Global administrator configuration and defaults for new Context versions. Live versions keep their approved settings."
      />
      {query.error && (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      )}{" "}
      {!query.data ? (
        <div
          role="status"
          aria-label="Loading configuration"
          className="h-60 animate-pulse rounded-lg bg-sunken"
        />
      ) : (
        <form onSubmit={form.handleSubmit((values) => save.mutate(values))}>
          <Tabs
            value={tab}
            onValueChange={(value) => {
              const p = new URLSearchParams(params.toString());
              p.set("tab", value);
              router.replace(`?${p}`);
            }}
          >
            <TabsList>
              <TabsTrigger value="defaults">Context defaults</TabsTrigger>
              <TabsTrigger value="agents">Agents</TabsTrigger>
              <TabsTrigger value="lifecycle">Lifecycle</TabsTrigger>
              <TabsTrigger value="egress">KP egress</TabsTrigger>
            </TabsList>
            <TabsContent value="defaults">
              <Panel>
                <label className="flex items-center justify-between gap-4 p-4 text-sm">
                  Maximum chain depth
                  <Input
                    className="w-24"
                    type="number"
                    min={0}
                    max={2}
                    {...form.register("maxChainDepth", {
                      valueAsNumber: true,
                      required: true,
                    })}
                  />
                </label>
                <p className="border-t border-line p-4 text-sm text-ink-2">
                  Every required example must pass. Every rule and required
                  outcome needs coverage before publication.
                </p>
              </Panel>
            </TabsContent>
            <TabsContent value="agents">
              <Panel className="divide-y divide-line">
                <label className="flex items-center justify-between gap-4 p-4 text-sm">
                  Reuse confirmed registry mappings
                  <input
                    type="checkbox"
                    className="size-4"
                    {...form.register("autoAcceptRegistryMappings")}
                  />
                </label>
                <label className="flex items-center justify-between gap-4 p-4 text-sm">
                  Enable development agent proposals
                  <input
                    type="checkbox"
                    className="size-4"
                    {...form.register("agentsEnabled")}
                  />
                </label>
                <p className="p-4 text-sm text-ink-2">
                  Local adapters prepare proposals. People accept changes and
                  scoped owners approve publication.
                </p>
              </Panel>
            </TabsContent>
            <TabsContent value="lifecycle">
              <Panel>
                <label className="flex items-center justify-between gap-4 p-4 text-sm">
                  Review interval in days
                  <Input
                    className="w-24"
                    type="number"
                    min={1}
                    max={365}
                    {...form.register("reviewDays", {
                      valueAsNumber: true,
                      required: true,
                    })}
                  />
                </label>
                <p className="border-t border-line p-4 text-sm text-ink-2">
                  New policy versions keep existing Context pins intact and
                  create review work for owners.
                </p>
              </Panel>
            </TabsContent>
            <TabsContent value="egress">
              <Panel className="p-4">
                <label className="flex items-center justify-between gap-4 text-sm">
                  Enable KP egress ingestion
                  <input
                    type="checkbox"
                    className="size-4"
                    {...form.register("egressEnabled")}
                  />
                </label>
                {egress.data && (
                  <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-xs text-ink-2">Snapshot source</dt>
                      <dd>
                        {egress.data.configured
                          ? "Configured"
                          : "Not configured"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-ink-2">Transport</dt>
                      <dd>Signed HTTP snapshot</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-ink-2">
                        Last reconciliation
                      </dt>
                      <dd>{egress.data.lastReconcileAt ?? "Not run"}</dd>
                    </div>
                  </dl>
                )}
                {!egress.data?.configured && (
                  <p className="mt-3 text-sm text-ink-2">
                    Configure the signed Helio snapshot source in the server
                    environment before reconciling.
                  </p>
                )}
                {egress.error && (
                  <ErrorState
                    error={egress.error}
                    retry={() => void egress.refetch()}
                  />
                )}{" "}
                {reconcile.error && <ErrorState error={reconcile.error} />}{" "}
                {egress.data?.lastError && (
                  <p role="alert" className="mt-3 text-sm text-bad">
                    {egress.data.lastError}
                  </p>
                )}
                {reconcile.data && (
                  <p className="mt-3 text-sm">
                    Applied {reconcile.data.applied}, duplicates{" "}
                    {reconcile.data.duplicates}, quarantined{" "}
                    {reconcile.data.quarantined}.
                  </p>
                )}
                <Button
                  className="mt-4"
                  type="button"
                  disabled={reconcile.isPending || !egress.data?.configured}
                  onClick={() => reconcile.mutate()}
                >
                  {reconcile.isPending
                    ? "Reconciling…"
                    : "Reconcile Knowledge Products"}
                </Button>
              </Panel>
            </TabsContent>
          </Tabs>
          {save.error && <ErrorState error={save.error} />}
          <Button
            className="mt-4"
            variant="primary"
            type="submit"
            disabled={save.isPending}
          >
            {save.isPending ? "Saving…" : "Save changes"}
          </Button>
        </form>
      )}
    </>
  );
}
