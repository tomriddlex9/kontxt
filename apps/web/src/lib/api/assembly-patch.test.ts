import { it, expect } from "vitest";
import { projectAssemblyPatch } from "./assembly-patch";
import { contextFixture } from "@/test/workspace-fixture";
it("projects reversible edits without changing authoritative readiness or the saved snapshot", () => {
  const before = structuredClone(contextFixture);
  const projected = projectAssemblyPatch(contextFixture, "describe", {
    name: "Edited question",
    describeAccepted: true,
  });
  expect(projected.name).toBe("Edited question");
  expect(projected.assembly.describeAccepted).toBe(true);
  expect(projected.assembly.steps.describe.name).toBe("Edited question");
  expect(contextFixture).toEqual(before);
  expect(projected.state).toBe(contextFixture.state);
  expect(projected.assembly.revision).toBe(contextFixture.assembly.revision);
});
