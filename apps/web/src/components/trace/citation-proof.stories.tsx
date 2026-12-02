import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { CitationProof } from "./citation-proof";
const meta = {
  title: "Trace/CitationProof",
  component: CitationProof,
  args: {
    source: "Remote Work Policy v1.3 · page 2",
    rules: [
      {
        id: "remote_R2",
        source_rule_id: "R2",
        kp: "kp_remote_002",
        kp_version: "1.3",
        text: "The annual remote-work cap is 30 days.",
        status: "not_met",
        page: 2,
      },
    ],
    citations: [{ kp: "kp_remote_002", version: "1.3", page: 2 }],
  },
} satisfies Meta<typeof CitationProof>;
export default meta;
type Story = StoryObj<typeof meta>;
export const RecordedRule: Story = {};
export const MissingHistoricalVersion: Story = {
  args: {
    rules: [
      {
        ...meta.args.rules[0],
        kp_version: undefined,
        source_rule_id: undefined,
      },
    ],
    citations: [],
  },
};
export const CitationWithoutSeparateRule: Story = { args: { rules: [] } };
