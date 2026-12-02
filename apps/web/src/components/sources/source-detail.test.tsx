import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { SourceDetail } from "./source-detail";
import { sourceExample, sourceScopeExamples } from "@/test/source-v2";

it("keeps local evidence distinct from live verification and source readiness", () => {
  render(
    <SourceDetail
      source={{
        ...sourceExample,
        verification: {
          local: {
            status: "passed",
            checkedAt: sourceExample.createdAt,
            evidenceId: "evidence_local",
          },
          live: { status: "not_run" },
        },
      }}
      scope={sourceScopeExamples[0]}
    />,
  );
  expect(
    screen.getByText("Local verification").parentElement,
  ).toHaveTextContent("Passed");
  expect(
    screen.getByText("Live provider verification").parentElement,
  ).toHaveTextContent("Not run");
  expect(screen.getAllByText("Not configured").length).toBeGreaterThan(0);
  expect(screen.getByText("Connector setup is planned")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: /test|discover|upload/i }),
  ).not.toBeInTheDocument();
  expect(screen.queryByText(sourceExample.id)).not.toBeInTheDocument();
});
it("hides disabling when not authorized and removes the action when disabled", () => {
  const { rerender } = render(
    <SourceDetail source={sourceExample} canDisable={false} />,
  );
  expect(
    screen.queryByRole("button", { name: "Disable source" }),
  ).not.toBeInTheDocument();
  rerender(
    <SourceDetail
      source={{ ...sourceExample, status: "disabled" }}
      canDisable
    />,
  );
  expect(screen.getByText("Disabled")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Disable source" }),
  ).not.toBeInTheDocument();
});
