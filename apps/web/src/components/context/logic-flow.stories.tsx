import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { LogicFlow } from "./logic-flow";
import { StoryWorkspace } from "@/test/story-workspace";
import { contextFixture } from "@/test/workspace-fixture";
const meta = {
  title: "Context/LogicFlow",
  component: LogicFlow,
  decorators: [
    (Story) => (
      <StoryWorkspace>
        <Story />
      </StoryWorkspace>
    ),
  ],
  args: { context: contextFixture },
} satisfies Meta<typeof LogicFlow>;
export default meta;
type Story = StoryObj<typeof meta>;
export const PinnedRules: Story = {};
export const NoPinnedRules: Story = {
  args: { context: { ...contextFixture, pins: [], dataProducts: [] } },
};
export const UnavailableSource: Story = {
  args: {
    context: {
      ...contextFixture,
      pins: [{ kpId: "unavailable", version: "1.0", ruleIds: ["R1"] }],
    },
  },
};
