import { describe, expect, it } from "vitest";
import { runLabel } from "./run-label";
import { formatDateTime } from "./format";

describe("saved run presentation", () => {
  it("keeps an actual question and labels a structured request without inventing a question", () => {
    expect(runLabel({ question: "Can I take leave?" }, "Leave")).toBe(
      "Can I take leave?",
    );
    expect(runLabel({ question: "" }, "Leave")).toBe(
      "Structured request: Leave",
    );
    expect(runLabel({ question: "  " })).toBe("Structured request");
  });
  it("renders equivalent timestamps consistently and handles invalid stored metadata", () => {
    expect(formatDateTime("2026-12-02T10:00:00+05:30")).toBe(
      formatDateTime("2026-12-02T04:30:00Z"),
    );
    expect(formatDateTime("2026-12-02T04:30:00Z")).toContain("04:30");
    expect(formatDateTime("2026-12-02 04:30")).toBe(
      formatDateTime("2026-12-02T04:30:00Z"),
    );
    expect(formatDateTime("invalid")).toBe("Date unavailable");
  });
});
