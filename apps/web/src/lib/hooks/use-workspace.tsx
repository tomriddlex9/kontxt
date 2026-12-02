"use client";
import { createContext, useContext, type ReactNode } from "react";
import { useQuery, useQueries, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { Bootstrap } from "@/lib/api/models";
import { ErrorState } from "@/components/shared/error-state";
const Workspace = createContext<Bootstrap | null>(null);
export function WorkspaceProvider({
  initialData,
  children,
}: {
  initialData: Bootstrap;
  children: ReactNode;
}) {
  const query = useQuery({
    queryKey: ["bootstrap", initialData.user.id],
    queryFn: () => api<Bootstrap>("/bootstrap"),
    initialData,
  });
  return (
    <Workspace.Provider value={query.data}>
      {query.isError && (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      )}
      {children}
    </Workspace.Provider>
  );
}
export function useWorkspace() {
  const value = useContext(Workspace);
  if (!value) throw new Error("WorkspaceProvider is required");
  return {
    ...value,
    findContext: (id: string) => value.contexts.find((x) => x.id === id),
    findKp: (id: string) => value.kps.find((x) => x.id === id),
    findDataProduct: (id: string) =>
      value.dataProducts.find((x) => x.id === id),
    allFields: () =>
      value.dataProducts.flatMap((dp) =>
        dp.tables.flatMap((t) =>
          t.fields.map((f) => ({ ...f, dp, table: t.name })),
        ),
      ),
    findField: (id: string) =>
      value.dataProducts
        .flatMap((dp) =>
          dp.tables.flatMap((t) =>
            t.fields.map((f) => ({ ...f, dp, table: t.name })),
          ),
        )
        .find((f) => f.id === id),
  };
}
export function useRefreshWorkspace() {
  const client = useQueryClient();
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ["bootstrap"] }),
      client.invalidateQueries({ queryKey: ["runtime-contexts"] }),
    ]).then(() => undefined);
}

/** Override mirrored current KPs with the exact versions a Context pins. */
export function PinnedKnowledgeProvider({
  pins,
  children,
}: {
  pins: import("@/lib/contracts/models").KpPin[];
  children: ReactNode;
}) {
  const workspace = useContext(Workspace);
  const queries = useQueries({
    queries: pins.map((pin) => ({
      queryKey: ["knowledge", pin.kpId, pin.version],
      queryFn: () =>
        api<import("@/lib/contracts/models").Kp>(
          `/knowledge/${pin.kpId}?v=${encodeURIComponent(pin.version)}`,
        ),
    })),
  });
  if (!workspace) throw new Error("WorkspaceProvider is required");
  const failed = queries.find((query) => query.isError);
  if (failed)
    return (
      <ErrorState error={failed.error} retry={() => void failed.refetch()} />
    );
  if (queries.some((query) => query.isPending))
    return (
      <div
        role="status"
        aria-label="Loading pinned knowledge"
        className="h-48 animate-pulse rounded-lg bg-sunken"
      />
    );
  const byId = new Map(queries.map((query) => [query.data!.id, query.data!]));
  return (
    <Workspace.Provider
      value={{
        ...workspace,
        kps: workspace.kps.map((kp) => byId.get(kp.id) ?? kp),
      }}
    >
      {children}
    </Workspace.Provider>
  );
}
