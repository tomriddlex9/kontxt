import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { FactsTable } from "./facts-table";
const meta = {
  title: "Trace/FactsTable",
  component: FactsTable,
  args: {
    facts: [
      {
        term: "Leave balance",
        value: 0,
        unit: "days",
        source: "Synthetic HRIS",
        as_of: "2026-12-02T00:00:00Z",
        cached: false,
      },
    ],
  },
} satisfies Meta<typeof FactsTable>;
export default meta;
type Story = StoryObj<typeof meta>;
export const ZeroValue: Story = {};
export const Empty: Story = { args: { facts: [] } };
export const Missing: Story = {
  args: { facts: [{ ...meta.args.facts[0], value: null }] },
};
export const Cached: Story = {
  args: { facts: [{ ...meta.args.facts[0], cached: true }] },
};
