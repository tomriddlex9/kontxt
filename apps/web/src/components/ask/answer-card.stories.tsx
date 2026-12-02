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

export const ZeroValue: Story = {
  args: {
    pkg: {
      ...missingPackage,
      wording: undefined,
      outcome: { type: "value", value: 0, status: "answered", unit: "USD" },
      missing: [],
    },
  },
};
export const Classification: Story = {
  args: {
    pkg: {
      ...missingPackage,
      wording: undefined,
      outcome: {
        type: "classification",
        value: "Priority",
        status: "answered",
      },
      missing: [],
    },
  },
};
export const Checklist: Story = {
  args: {
    pkg: {
      ...missingPackage,
      wording: undefined,
      outcome: {
        type: "checklist",
        value: ["Manager approval", "Secure laptop"],
        status: "answered",
      },
      missing: [],
    },
  },
};
export const NotApplicable: Story = {
  args: {
    pkg: {
      ...missingPackage,
      wording: undefined,
      outcome: {
        type: "value",
        value: null,
        status: "not_applicable",
        unit: "USD",
      },
      missing: [],
    },
  },
};
