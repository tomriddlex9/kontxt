import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { ContextCard } from "./context-card";
import { contextFixture } from "@/test/workspace-fixture";
const meta = {
  title: "Context/Card",
  component: ContextCard,
  args: {
    context: contextFixture,
    sourceNames: ["Working Hours Policy", "Remote Work Policy"],
  },
} satisfies Meta<typeof ContextCard>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Draft: Story = {};
export const Live: Story = {
  args: { context: { ...contextFixture, state: "live" } },
};
export const AwaitingApproval: Story = {
  args: { context: { ...contextFixture, state: "in_review" } },
};
export const NeedsAttention: Story = {
  args: {
    context: {
      ...contextFixture,
      state: "needs_attention",
      needsAttention:
        "Review a new source version before changing this Context.",
    },
  },
};
export const PartialSources: Story = {
  args: { sourceNames: ["Unavailable source"] },
};
export const NoRecordedAnswers: Story = {
  args: { context: { ...contextFixture, answers7d: [] } },
};

export const Expiring: Story = {
  args: { context: { ...contextFixture, state: "expiring" } },
};
export const Retired: Story = {
  args: { context: { ...contextFixture, state: "retired" } },
};
