import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { ContextCard } from "./context-card";
import lifecycle from "@/mocks/fixtures/lifecycle.json";
import { ContextSchema } from "@/lib/contracts/schemas";
import type { ContextState } from "@/lib/contracts/models";
const lifecycleContext = (state: ContextState) =>
  ContextSchema.parse(
    lifecycle.contexts.find((context) => context.state === state),
  );
const contextFixture = lifecycleContext("draft");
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
export const Suggested: Story = {
  args: { context: lifecycleContext("suggested") },
};
export const Live: Story = {
  args: { context: lifecycleContext("live") },
};
export const AwaitingApproval: Story = {
  args: { context: lifecycleContext("in_review") },
};
export const NeedsAttention: Story = {
  args: {
    context: lifecycleContext("needs_attention"),
  },
};
export const PartialSources: Story = {
  args: { sourceNames: ["Unavailable source"] },
};
export const NoRecordedAnswers: Story = {
  args: { context: { ...contextFixture, answers7d: [] } },
};

export const Expiring: Story = {
  args: { context: lifecycleContext("expiring") },
};
export const Retired: Story = {
  args: { context: lifecycleContext("retired") },
};
