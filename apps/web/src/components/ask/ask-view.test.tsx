import { render, screen, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { workspaceFixture } from "@/test/workspace-fixture";
import { AskView } from "./ask-view";

let runs = workspaceFixture.runs;
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/hooks/use-workspace", () => ({
  useWorkspace: () => ({ ...workspaceFixture, runs }),
  useRefreshWorkspace: () => vi.fn(),
}));
vi.mock("@/lib/hooks/use-runtime-contexts", () => ({
  useRuntimeContexts: () => ({
    isSuccess: true,
    isPending: false,
    isError: false,
    data: [{ id: "ctx_wfa", name: "Work from abroad", version: "1.3" }],
  }),
}));
afterEach(cleanup);

describe("recent questions", () => {
  it("shows the empty state when history contains only tests and structured requests", () => {
    const run = workspaceFixture.runs[0];
    runs = [
      { ...run, mode: "test" },
      { ...run, id: "structured", mode: "live", question: "" },
    ];
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AskView />
      </QueryClientProvider>,
    );
    expect(
      screen.getByText(
        "Your saved runs will appear here after you ask a question.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });
});
