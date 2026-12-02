import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { RuleResultList } from "./rule-result-list";
import type { ContextPackage } from "@/lib/contracts/models";
const states: ContextPackage["rules"][number]["status"][] = [
  "met",
  "not_met",
  "missing",
  "skipped",
  "applied",
  "not_applicable",
];
const meta = {
  title: "Trace/RuleResultList",
  component: RuleResultList,
  args: {
    rules: states.map((status, index) => ({
      id: `R${index + 1}`,
      kp: "Recorded policy",
      text: `Recorded rule: ${status.replaceAll("_", " ")}`,
      status,
      page: index + 1,
    })),
  },
} satisfies Meta<typeof RuleResultList>;
export default meta;
type Story = StoryObj<typeof meta>;
export const AllStatuses: Story = {};
export const NoRules: Story = { args: { rules: [] } };
export const AppliedException: Story = {
  args: {
    rules: [
      {
        id: "cap",
        kp: "Remote Work Policy",
        text: "Ordinary cap exceeded",
        status: "not_met",
        page: 2,
        overridden_by: ["exception"],
      },
      {
        id: "exception",
        kp: "Remote Work Policy",
        text: "Approved exception applies",
        status: "applied",
        page: 3,
        kind: "exception",
        effect: "allow",
      },
    ],
  },
};
