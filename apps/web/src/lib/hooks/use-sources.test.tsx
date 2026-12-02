import { renderHook, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, it, expect, vi } from "vitest";
import { useSources } from "./use-sources";
import { sourceExample, sourceScopeExamples } from "@/test/source-v2";
import type { SourceConnectionCreateV2 } from "@/lib/contracts/models";

afterEach(() => vi.unstubAllGlobals());
const body: SourceConnectionCreateV2 = {
  schemaVersion: "2",
  name: sourceExample.name,
  kind: sourceExample.kind,
  scope: sourceExample.scope,
  ownerId: sourceExample.ownerId,
  configuration: {},
};
function setup() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const hook = renderHook(
    ({ domain }: { domain: "HR" | "Finance" }) =>
      useSources("usr_data", domain),
    {
      initialProps: { domain: "HR" },
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  return { ...hook, client };
}
describe("source queries and commands", () => {
  it("uses authorized scopes and forwards keyset pagination with domain filters", async () => {
    const fetch = vi.fn(
      async (path: string) =>
        new Response(
          JSON.stringify(
            path.includes("source-scopes")
              ? { schemaVersion: "2", items: sourceScopeExamples }
              : {
                  schemaVersion: "2",
                  items: [sourceExample],
                  ...(path.includes("cursor=")
                    ? {}
                    : { nextCursor: "cursor_next" }),
                },
          ),
          { status: 200 },
        ),
    );
    vi.stubGlobal("fetch", fetch);
    const { result, rerender, client } = setup();
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
    await act(async () => {
      await result.current.list.fetchNextPage();
    });
    expect(
      fetch.mock.calls.some(
        ([path]) =>
          path.includes("domain=HR") && path.includes("cursor=cursor_next"),
      ),
    ).toBe(true);
    rerender({ domain: "Finance" });
    await waitFor(() =>
      expect(
        fetch.mock.calls.some(
          ([path]) =>
            path.includes("domain=Finance") && !path.includes("cursor="),
        ),
      ).toBe(true),
    );
    client.clear();
  });
  it("rejects public documents containing private references without caching credential values", async () => {
    const marker = "synthetic-private-marker";
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async (path: string, init?: RequestInit) =>
          new Response(
            JSON.stringify(
              init?.method === "POST"
                ? { ...sourceExample, secretReference: marker }
                : path.includes("source-scopes")
                  ? { schemaVersion: "2", items: sourceScopeExamples }
                  : { schemaVersion: "2", items: [] },
            ),
            { status: 200 },
          ),
      ),
    );
    const { result, client } = setup();
    await act(async () => {
      await expect(
        result.current.action.mutateAsync({ type: "create", body }),
      ).rejects.toMatchObject({ code: "invalid_response" });
    });
    expect(
      JSON.stringify(
        client
          .getMutationCache()
          .getAll()
          .map((item) => item.state.data),
      ),
    ).not.toContain(marker);
    expect(
      JSON.stringify(
        client
          .getQueryCache()
          .getAll()
          .map((item) => item.state.data),
      ),
    ).not.toContain(marker);
    client.clear();
  });
  it("does not turn a rejected create into a source or success status", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async (path: string, init?: RequestInit) =>
          new Response(
            JSON.stringify(
              init?.method === "POST"
                ? { code: "forbidden", message: "This scope is unavailable." }
                : path.includes("source-scopes")
                  ? { schemaVersion: "2", items: sourceScopeExamples }
                  : { schemaVersion: "2", items: [] },
            ),
            { status: init?.method === "POST" ? 403 : 200 },
          ),
      ),
    );
    const { result, client } = setup();
    await act(async () => {
      await expect(
        result.current.action.mutateAsync({ type: "create", body }),
      ).rejects.toMatchObject({ code: "forbidden", status: 403 });
    });
    expect(result.current.action.isSuccess).toBe(false);
    expect(
      client.getQueryData([
        "sources-v2",
        "usr_data",
        "detail",
        sourceExample.id,
      ]),
    ).toBeUndefined();
    client.clear();
  });
});
