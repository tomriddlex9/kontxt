import { renderHook, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { it, expect, vi } from "vitest";
import { useApiClients } from "./use-api-clients";
import type { ApiClient } from "@/lib/contracts/models";
const client: ApiClient = {
  id: "client_fixture",
  name: "Fixture app",
  kind: "app",
  domains: ["HR"],
  contextIds: ["ctx_wfa"],
  employeeIds: ["E1042"],
  rateLimitPerSecond: 20,
  active: true,
  grantVersion: 1,
  createdAt: "2026-12-02T00:00:00Z",
  syncStatus: "synced",
};
it("keeps one-time secrets out of the mutation cache", async () => {
  const credential = { client, clientSecret: "synthetic-one-time-secret" };
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async (_input, init) =>
        new Response(
          JSON.stringify(init?.method === "POST" ? credential : []),
          { status: 200 },
        ),
    ),
  );
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const receive = vi.fn();
  const { result } = renderHook(() => useApiClients(receive), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
  let saved;
  await act(async () => {
    saved = await result.current.action.mutateAsync({
      type: "create",
      body: {
        name: client.name,
        kind: client.kind,
        domains: client.domains,
        contextIds: client.contextIds,
        employeeIds: client.employeeIds,
      },
    });
  });
  expect(receive).toHaveBeenCalledWith(credential);
  expect(saved).toEqual(client);
  expect(
    JSON.stringify(
      queryClient
        .getMutationCache()
        .getAll()
        .map((item) => item.state.data),
    ),
  ).not.toContain(credential.clientSecret);
  queryClient.clear();
});
