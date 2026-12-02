import type { ContextPackage } from "@/lib/contracts/models";
export const missingPackage: ContextPackage = {
  run_id: "run_saved",
  context: {
    id: "ctx_wfa",
    name: "Work from abroad after leave",
    version: "1.3.0",
  },
  outcome: { type: "eligibility", value: "cant_decide" },
  conditions: [],
  rules: [
    {
      id: "IS5",
      kp: "Information Security Policy",
      text: "Company laptop enrolled in VPN",
      status: "missing",
      page: 9,
    },
  ],
  facts: [
    {
      term: "Company laptop",
      value: null,
      source: "Device inventory",
      as_of: "2026-12-02T00:00:00Z",
      cached: false,
    },
  ],
  missing: [{ fact: "Laptop record", owner: "ISG" }],
  citations: [{ kp: "Information Security Policy", version: "1.0", page: 9 }],
  trace_id: "trace_saved",
  wording: "Can't decide: Meera's laptop record is missing.",
  steps: [],
  inputs: {
    employee_id: "E1301",
    days: 5,
    start_date: "2026-12-14",
    abroad_days: 8,
    destination: "London",
  },
};
