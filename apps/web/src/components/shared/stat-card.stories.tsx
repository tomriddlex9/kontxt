import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { CircleCheck } from "lucide-react";
import { StatCard } from "./stat-card";
const meta = {
  title: "Shared/StatCard",
  component: StatCard,
  args: {
    label: "Live Contexts",
    value: 2,
    icon: <CircleCheck />,
    href: "/contexts?state=live",
    items: [
      {
        label: "Work from abroad after leave",
        sub: "HR · v1.3.0",
        href: "/contexts/ctx_wfa",
      },
    ],
  },
} satisfies Meta<typeof StatCard>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Active: Story = { args: { active: true } };
export const NoItems: Story = { args: { value: 0, items: [] } };
export const Warning: Story = {
  args: { label: "Needs attention", tone: "warn" },
};
export const Failure: Story = { args: { label: "Failed runs", tone: "bad" } };
