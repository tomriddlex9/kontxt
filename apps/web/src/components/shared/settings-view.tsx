"use client";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import type { Settings } from "@/lib/contracts/models";
import { api } from "@/lib/api/client";
import { PageHeader } from "./page-header";
import { ErrorState } from "./error-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Panel } from "@/components/shared/panel";
export function SettingsView({ tab: _tab }: { tab: string }) {
  const query = useQuery({
    queryKey: ["settings"],
    queryFn: () => api<Settings>("/settings"),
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
        description="Defaults for new Context versions. Live versions keep their approved settings."
      />
      {query.error && (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      )}{" "}
      {!query.data ? (
        <div
          aria-label="Loading configuration"
          className="h-60 animate-pulse rounded-lg bg-sunken"
        />
      ) : (
        <form onSubmit={form.handleSubmit((values) => save.mutate(values))}>
          <Panel className="divide-y divide-line">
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
            <label className="flex items-center justify-between gap-4 p-4 text-sm">
              Enable KP egress ingestion
              <input
                type="checkbox"
                className="size-4"
                {...form.register("egressEnabled")}
              />
            </label>
            <div className="p-4 text-sm text-ink-2">
              Local agents use deterministic proposal adapters. Production model
              and egress providers are configured separately.
            </div>
          </Panel>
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
