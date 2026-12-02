import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { ChangeProposalDialog } from "./change-proposal";
import { withWorkspace } from "@/test/story-workspace";
import { contextFixture } from "@/test/workspace-fixture";
const meta = {
  title: "Assembly/ChangeProposal",
  component: ChangeProposalDialog,
  decorators: [withWorkspace],
  args: {
    context: contextFixture,
    pending: false,
    onSave: () => {},
    onClose: () => {},
    proposal: {
      id: "proposal_fixture",
      agent: "intent",
      subject: contextFixture.id,
      payload: {
        step: "describe",
        patch: {
          name: contextFixture.name,
          question: contextFixture.question,
          sampleQuestions: [contextFixture.question],
          describeAccepted: true,
        },
      },
      reason: "Recorded candidate",
      confidence: "medium",
      outcome: "open",
    },
  },
} satisfies Meta<typeof ChangeProposalDialog>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Intent: Story = {};
export const Saving: Story = { args: { pending: true } };
export const Conflict: Story = {
  args: {
    error: new Error(
      "The working artifact changed. Reload and review before saving again.",
    ),
  },
};
export const Mapping: Story = {
  args: {
    proposal: {
      ...meta.args.proposal,
      agent: "mapping",
      subject: "g_tenure",
      payload: {
        kind: "mapping",
        mapping: {
          termId: "g_tenure",
          status: "suggested",
          target: { kind: "question" },
        },
      },
    },
  },
};
