import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AnswerCard } from "./answer-card";
import { missingPackage } from "@/test/package-fixture";
describe("saved Context package", () => {
  it("renders exact recorded wording, missing fact owner and sources", () => {
    render(<AnswerCard pkg={missingPackage} expanded />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(
      missingPackage.wording!,
    );
    expect(screen.getByText("Laptop record · Owner: ISG")).toBeVisible();
    expect(
      screen.getByText("Information Security Policy v1.0 · page 9"),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Open the full run" }),
    ).toHaveAttribute("href", "/contexts/ctx_wfa/runs/run_saved");
  });
  it("only claims notification after the service confirms", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ message: "denied" }), { status: 403 }),
      );
    vi.stubGlobal("fetch", fetch);
    render(<AnswerCard pkg={missingPackage} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Tell me when it's fixed" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("denied");
    expect(
      screen.queryByText("Notification requested"),
    ).not.toBeInTheDocument();
  });
});

describe("generic Context outputs", () => {
  it("renders a value without translating it to an eligibility label", () => {
    render(
      <AnswerCard
        pkg={{
          ...missingPackage,
          wording: undefined,
          outcome: { type: "value", value: 42 },
          missing: [],
        }}
      />,
    );
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("42");
  });
  it("renders classification labels verbatim", () => {
    render(
      <AnswerCard
        pkg={{
          ...missingPackage,
          wording: undefined,
          outcome: { type: "classification", value: "Priority customer" },
          missing: [],
        }}
      />,
    );
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(
      "Priority customer",
    );
  });
  it("preserves a cant-decide status for a missing numeric output", () => {
    render(
      <AnswerCard
        pkg={{
          ...missingPackage,
          wording: undefined,
          outcome: { type: "value", value: null, status: "cant_decide" },
        }}
      />,
    );
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(
      "Can't decide",
    );
  });
});
