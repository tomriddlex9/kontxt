import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { SourceRegistry } from "./source-registry";
import { sourceExample, sourceScopeExamples } from "@/test/source-v2";
import type { SourceConnectionV2 } from "@/lib/contracts/models";
import { ApiError } from "@/lib/api/client";
const meta = {
  title: "Data/Sources/Registry",
  component: SourceRegistry,
  args: {
    sources: [sourceExample],
    scopes: sourceScopeExamples,
    onSelect: () => {},
    onRetry: () => {},
  },
} satisfies Meta<typeof SourceRegistry>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Registered: Story = {};
export const Loading: Story = { args: { sources: [], loading: true } };
export const Empty: Story = { args: { sources: [] } };
export const Error: Story = {
  args: {
    sources: [],
    error: new ApiError(
      "service_unavailable",
      "Sources are unavailable. Check local services and retry.",
      undefined,
      503,
    ),
  },
};
export const PermissionDenied: Story = {
  args: {
    sources: [],
    error: new ApiError(
      "forbidden",
      "This scope is unavailable. Contact your administrator.",
      undefined,
      403,
    ),
  },
};
export const StaleData: Story = {
  args: {
    error: new ApiError(
      "service_unavailable",
      "Refresh failed. Showing the last loaded source metadata.",
      undefined,
      503,
    ),
  },
};
export const EveryStatus: Story = {
  args: {
    sources: (
      [
        "unconfigured",
        "unverified",
        "ready",
        "disabled",
        "error",
      ] as SourceConnectionV2["status"][]
    ).map((status, index) => ({
      ...sourceExample,
      id: `source_example_${index}`,
      name: `${sourceExample.name} ${index + 1}`,
      status,
    })),
    selectedId: "source_example_0",
  },
};
export const Paginated: Story = {
  args: { hasMore: true, onLoadMore: () => {} },
};
