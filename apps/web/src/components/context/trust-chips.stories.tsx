import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { TrustChips } from "./trust-chips";
import { contextFixture } from "@/test/workspace-fixture";
const meta = {
  title: "Context/TrustChips",
  component: TrustChips,
  args: { context: contextFixture },
} satisfies Meta<typeof TrustChips>;
export default meta;
type Story = StoryObj<typeof meta>;
export const RecordedTests: Story = {
  args: { context: { ...contextFixture, examples: { pass: 11, total: 11 } } },
};
export const NotRun: Story = {
  args: {
    context: {
      ...contextFixture,
      examples: { pass: 0, total: 0 },
      answers7d: [],
    },
  },
};
export const FailedExamples: Story = {
  args: { context: { ...contextFixture, examples: { pass: 8, total: 11 } } },
};
export const MissingReviewDate: Story = {
  args: { context: { ...contextFixture, reviewBy: "" } },
};
