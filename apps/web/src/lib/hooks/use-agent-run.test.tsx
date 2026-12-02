import { renderHook, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { it, expect, vi } from "vitest";
import { useAgentRun } from "./use-agent-run";
it("treats failed worker events as terminal and refreshes recorded state once", async () => {
  const listeners = new Map<string, (event: MessageEvent) => void>();
  class Source {
    onerror?: () => void;
    close = vi.fn();
    addEventListener(name: string, callback: (event: MessageEvent) => void) {
      listeners.set(name, callback);
    }
  }
  vi.stubGlobal("EventSource", Source);
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            id: "job_fixture",
            agent: "tests",
            status: "running",
            adapter: "deterministic-development",
            proposals: [],
          }),
          { status: 200 },
        ),
    ),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const refreshed = vi.fn();
  const { result, unmount } = renderHook(
    () => useAgentRun("job_fixture", refreshed),
    {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  await waitFor(() => expect(result.current.status).toBe("running"));
  act(() =>
    listeners.get("failed")!(
      new MessageEvent("failed", {
        data: JSON.stringify({ status: "failed" }),
      }),
    ),
  );
  expect(result.current.status).toBe("failed");
  expect(refreshed).toHaveBeenCalledTimes(1);
  act(() =>
    listeners.get("done")!(
      new MessageEvent("done", { data: JSON.stringify({ status: "failed" }) }),
    ),
  );
  expect(refreshed).toHaveBeenCalledTimes(1);
  unmount();
  client.clear();
});
