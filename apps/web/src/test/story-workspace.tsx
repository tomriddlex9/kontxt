import * as Tooltip from "@radix-ui/react-tooltip";
import { useState, Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Decorator } from "@storybook/nextjs-vite";
import { WorkspaceProvider } from "@/lib/hooks/use-workspace";
import { workspaceFixture } from "./workspace-fixture";
export function StoryWorkspace({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: Infinity, retry: false } },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <WorkspaceProvider initialData={workspaceFixture}>
        <Tooltip.Provider>
          <Suspense>{children}</Suspense>
        </Tooltip.Provider>
      </WorkspaceProvider>
    </QueryClientProvider>
  );
}
export const withWorkspace: Decorator = (Story) => (
  <StoryWorkspace>
    <Story />
  </StoryWorkspace>
);
