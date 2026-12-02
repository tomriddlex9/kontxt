import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { SuggestedContextCard } from "./suggested-context-card";
import { contextFixture } from "@/test/workspace-fixture";
const meta = {
  title: "Context/SuggestedCard",
  component: SuggestedContextCard,
  args: {
    context: {
      ...contextFixture,
      state: "suggested",
      suggestedFrom: "egress",
      suggestedReason: "A pinned policy received a new approved version.",
    },
  },
} satisfies Meta<typeof SuggestedContextCard>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Egress: Story = {};
export const Handoff: Story = {
  args: { context: { ...meta.args.context, suggestedFrom: "handoff" } },
};
export const UnspecifiedOrigin: Story = {
  args: { context: { ...meta.args.context, suggestedFrom: undefined } },
};
