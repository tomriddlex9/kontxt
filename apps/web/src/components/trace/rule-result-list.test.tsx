import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { it, expect, vi } from "vitest";
import { RuleResultList } from "./rule-result-list";
import type { ContextPackage } from "@/lib/contracts/models";
const rules: ContextPackage["rules"] = [
  {
    id: "remote_R2",
    source_rule_id: "R2",
    kp: "kp_remote_002",
    kp_version: "1.3",
    text: "Pinned cap is 30 days",
    status: "met",
    page: 2,
  },
  {
    id: "remote_R2",
    source_rule_id: "R2",
    kp: "kp_remote_002",
    kp_version: "1.4",
    text: "Child version cap is 40 days",
    status: "met",
    page: 2,
  },
];
it("links each rule to its explicitly recorded version, even for the same KP and source rule", () => {
  render(
    <RuleResultList
      rules={rules}
      canOpenKnowledge
      knowledgeProducts={[{ id: "kp_remote_002", name: "Remote Work Policy" }]}
    />,
  );
  expect(
    screen.getByRole("link", { name: "Remote Work Policy v1.3 · page 2" }),
  ).toHaveAttribute("href", "/knowledge/kp_remote_002?v=1.3&tab=rules#rule-R2");
  expect(
    screen.getByRole("link", { name: "Remote Work Policy v1.4 · page 2" }),
  ).toHaveAttribute("href", "/knowledge/kp_remote_002?v=1.4&tab=rules#rule-R2");
});
it("shows asker proof entirely from its saved package without fetching the full policy", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  render(
    <RuleResultList
      rules={[rules[0]]}
      citations={[{ kp: "kp_remote_002", version: "1.3", page: 2 }]}
    />,
  );
  await userEvent.click(
    screen.getByRole("button", { name: "View cited rule" }),
  );
  expect(screen.getByRole("dialog")).toHaveTextContent("Pinned cap is 30 days");
  expect(screen.getByRole("dialog")).toHaveTextContent("v1.3");
  expect(fetch).not.toHaveBeenCalled();
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
});
