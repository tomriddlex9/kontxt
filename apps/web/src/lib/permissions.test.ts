import { describe, it, expect } from "vitest";
import { canAccess } from "./permissions";
describe("role navigation", () => {
  it("limits asker to Ask and Inbox", () => {
    expect(canAccess(["asker"], "contexts")).toBe(false);
    expect(canAccess(["asker"], "admin")).toBe(false);
    expect(canAccess(["asker"], "ask")).toBe(true);
  });
  it("allows owners assembly but reserves admin", () => {
    expect(canAccess(["context_owner"], "contexts")).toBe(true);
    expect(canAccess(["context_owner"], "admin")).toBe(false);
  });
  it("allows administrator all areas", () =>
    expect(canAccess(["admin"], "admin")).toBe(true));
});
