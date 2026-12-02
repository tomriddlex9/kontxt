import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { StatePill } from "./state-pill";
const meta = {
  title: "Context/State",
  component: StatePill,
  args: { state: "draft" },
} satisfies Meta<typeof StatePill>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Draft: Story = {};
export const Suggested: Story = { args: { state: "suggested" } };
export const AwaitingApproval: Story = { args: { state: "in_review" } };
export const Live: Story = { args: { state: "live" } };
export const NeedsAttention: Story = { args: { state: "needs_attention" } };
export const Expiring: Story = { args: { state: "expiring" } };
export const Retired: Story = { args: { state: "retired" } };
