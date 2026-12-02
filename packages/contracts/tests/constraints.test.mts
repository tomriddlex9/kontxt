import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CreateApiClientSchema,
  UpdateApiClientSchema,
} from "../gen/ts/schemas.ts";

const valid = {
  name: "Internal test client",
  kind: "agent",
  domains: ["HR"],
  contextIds: ["ctx_wfa"],
  employeeIds: ["E1042"],
  rateLimitPerSecond: 20,
};

test("generated client scope validation preserves canonical bounds", () => {
  assert.ok(CreateApiClientSchema.safeParse(valid).success);
  for (const change of [
    { domains: [] },
    { contextIds: ["*"] },
    { employeeIds: [] },
    { employeeIds: ["E1042", "E1042"] },
    { rateLimitPerSecond: 0 },
    { rateLimitPerSecond: 101 },
    { name: "" },
  ])
    assert.equal(
      CreateApiClientSchema.safeParse({ ...valid, ...change }).success,
      false,
    );
  assert.equal(UpdateApiClientSchema.safeParse({}).success, false);
  assert.ok(UpdateApiClientSchema.safeParse({ active: false }).success);
});
