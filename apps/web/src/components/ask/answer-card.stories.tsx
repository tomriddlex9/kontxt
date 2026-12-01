import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { AnswerCard } from "./answer-card";
import { missingPackage } from "@/test/package-fixture";
const meta = {
  title: "Ask/AnswerCard",
  component: AnswerCard,
  args: { pkg: missingPackage, expanded: true },
} satisfies Meta<typeof AnswerCard>;
export default meta;
type Story = StoryObj<typeof meta>;
export const MissingData: Story = {};
export const YesWithConditions: Story = {
  args: {
    pkg: {
      ...missingPackage,
      outcome: { type: "eligibility", value: "yes_with_conditions" },
      wording: "Yes, with conditions.",
      missing: [],
      conditions: [
        {
          text: "Manager approval is required",
          source: "Remote Work Policy · Rule 4",
        },
      ],
    },
  },
};
export const No: Story = {
  args: {
    pkg: {
      ...missingPackage,
      outcome: { type: "eligibility", value: "no" },
      wording: "No. The annual limit would be exceeded.",
      missing: [],
    },
  },
};
