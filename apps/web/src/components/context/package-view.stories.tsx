import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { PackageView } from "./package-view";
import { missingPackage } from "@/test/package-fixture";
const meta = {
  title: "Context/PackageView",
  component: PackageView,
  args: { pkg: missingPackage },
} satisfies Meta<typeof PackageView>;
export default meta;
type Story = StoryObj<typeof meta>;
export const MissingFact: Story = {};
export const RecordedValue: Story = {
  args: {
    pkg: {
      ...missingPackage,
      wording: undefined,
      outcome: { type: "value", value: 0, status: "answered", unit: "USD" },
      missing: [],
    },
  },
};
export const NoRecordedEvidence: Story = {
  args: {
    pkg: {
      ...missingPackage,
      wording: undefined,
      outcome: { type: "value", value: null, status: "cant_decide" },
      rules: [],
      facts: [],
      citations: [],
      steps: [],
    },
  },
};
