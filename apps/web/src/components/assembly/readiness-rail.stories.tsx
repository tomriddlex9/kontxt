import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { ReadinessRail } from "./readiness-rail";
const meta = {
  title: "Assembly/ReadinessRail",
  component: ReadinessRail,
  args: {
    readiness: {
      ready: false,
      blockers: [
        {
          id: "rule",
          step: "knowledge",
          text: "Confirm the policy rule before testing.",
          fix: "Check rule",
          action: "knowledge",
        },
      ],
    },
    onFix: () => {},
    onRetry: () => {},
  },
} satisfies Meta<typeof ReadinessRail>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Blocked: Story = {};
export const Ready: Story = {
  args: { readiness: { ready: true, blockers: [] } },
};
export const Loading: Story = { args: { readiness: undefined, loading: true } };
export const Unavailable: Story = { args: { readiness: undefined } };
export const Error: Story = {
  args: {
    readiness: undefined,
    error: new globalThis.Error(
      "Readiness could not be loaded. Retry to check the current artifact.",
    ),
  },
};
export const OfflineWithLastCheck: Story = {
  args: {
    readiness: { ready: true, blockers: [] },
    error: new globalThis.Error(
      "The service is offline. The last recorded check remains visible.",
    ),
  },
};
