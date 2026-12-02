import { it, expect } from "vitest";
import { policyReference } from "./policy-reference";
const known = [{ id: "kp_remote_002", name: "Remote Work Policy" }];
it("preserves explicit rule versions independently of citation order", () => {
  expect(policyReference("kp_remote_002", "1.3", known).version).toBe("1.3");
  expect(policyReference("kp_remote_002", "1.4", known).version).toBe("1.4");
  expect(
    policyReference("kp_remote_002", undefined, known).version,
  ).toBeUndefined();
});
it("only recognizes legacy composite identities when the KP is known", () => {
  expect(policyReference("kp_remote_002@1.3", undefined, known)).toEqual({
    id: "kp_remote_002",
    name: "Remote Work Policy",
    version: "1.3",
  });
  expect(
    policyReference("Unknown policy@1.3", undefined, known).id,
  ).toBeUndefined();
});
