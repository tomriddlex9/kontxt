import { render, screen } from "@testing-library/react";
import { it, expect } from "vitest";
import { MappingSampleState } from "./sample-result";
it("renders zero as a resolved fact and redacts masked values defensively", () => {
  const { rerender } = render(
    <MappingSampleState
      result={{
        termId: "g_balance",
        employeeId: "E1042",
        source: "Synthetic source",
        available: true,
        value: 0,
        masked: false,
        cached: false,
      }}
    />,
  );
  expect(screen.getByText("Value: 0")).toBeVisible();
  rerender(
    <MappingSampleState
      result={{
        termId: "g_cert",
        employeeId: "E1042",
        source: "Synthetic source",
        available: true,
        value: "PRIVATE_SYNTHETIC_VALUE",
        masked: true,
        cached: false,
      }}
    />,
  );
  expect(screen.queryByText(/PRIVATE_SYNTHETIC_VALUE/)).not.toBeInTheDocument();
  expect(screen.getByText(/Masked personal data/)).toBeVisible();
});
