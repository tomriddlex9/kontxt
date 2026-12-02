import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { it, expect, vi } from "vitest";
import { ChangeProposalDialog } from "./change-proposal";
import { StoryWorkspace } from "@/test/story-workspace";
import { contextFixture } from "@/test/workspace-fixture";
import type { Proposal } from "@/lib/contracts/models";
it("submits human intent edits as a scoped change without mutating original proposal", async () => {
  const original = {
    step: "describe",
    patch: {
      name: contextFixture.name,
      question: contextFixture.question,
      sampleQuestions: [contextFixture.question],
      describeAccepted: true,
    },
  };
  const proposal: Proposal = {
    id: "proposal_fixture",
    agent: "intent",
    subject: contextFixture.id,
    payload: structuredClone(original),
    reason: "Recorded candidate",
    confidence: "medium",
    outcome: "open",
  };
  const save = vi.fn();
  render(
    <StoryWorkspace>
      <ChangeProposalDialog
        proposal={proposal}
        context={contextFixture}
        pending={false}
        onSave={save}
        onClose={() => {}}
      />
    </StoryWorkspace>,
  );
  await userEvent.clear(screen.getByLabelText("Changed Context name"));
  await userEvent.type(
    screen.getByLabelText("Changed Context name"),
    "Human authored title",
  );
  await userEvent.click(
    screen.getByRole("button", { name: "Save changed intent" }),
  );
  expect(save).toHaveBeenCalledWith({
    revision: contextFixture.assembly.revision,
    step: "describe",
    patch: { ...original.patch, name: "Human authored title" },
  });
  expect(proposal.payload).toEqual(original);
});
