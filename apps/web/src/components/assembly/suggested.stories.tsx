import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { Suggested } from "./suggested";
import { withWorkspace } from "@/test/story-workspace";
const meta = {
  title: "Assembly/SuggestionBadge",
  component: Suggested,
  decorators: [withWorkspace],
  args: {
    agent: "Intent agent",
    reason: "Proposed from the pinned policy scope. A person must review it.",
    accepted: false,
    onAccept: () => {},
  },
} satisfies Meta<typeof Suggested>;
export default meta;
type Story = StoryObj<typeof meta>;
export const SuggestedProposal: Story = {};
export const Reviewed: Story = { args: { accepted: true } };
export const ExplanationOnly: Story = { args: { onAccept: undefined } };
