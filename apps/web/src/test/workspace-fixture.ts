import seed from "@/mocks/fixtures/demo.json";
import { BootstrapSchema, ExampleSchema } from "@/lib/contracts/schemas";
import type { AssemblyState, ContextDetail } from "@/lib/contracts/models";
import { z } from "zod";
export const workspaceFixture = BootstrapSchema.parse({
  contexts: seed.contexts,
  kps: seed.kps,
  dataProducts: seed.dataProducts,
  glossary: seed.glossary,
  employees: seed.employees,
  inbox: seed.inbox,
  runs: seed.runs,
  user: {
    id: "usr_owner",
    email: "owner@context.local",
    name: "Fixture owner",
    employeeId: null,
    roles: ["context_owner"],
    domains: ["HR", "IT"],
    mustChangePassword: false,
  },
});
const context = workspaceFixture.contexts.find(
  (context) => context.id === "ctx_wfa",
)!;
const terms = workspaceFixture.glossary.filter((term) =>
  term.sourceKps.some((kp) => context.pins.some((pin) => pin.kpId === kp)),
);
const data = seed as unknown as Record<string, unknown>;
const examples = z
  .record(z.string(), ExampleSchema.array())
  .safeParse(data.examples);
export const assemblyFixture: AssemblyState = {
  revision: 1,
  describeAccepted: false,
  confirmedRules: [],
  mappings: Object.fromEntries(
    terms.map((term) => [
      term.id,
      { termId: term.id, target: term.target, status: term.status },
    ]),
  ),
  accessRequested: [],
  accessGrants: {},
  conflict: null,
  chainAccepted: false,
  tests: null,
  submitted: false,
  steps: {
    describe: {
      sampleQuestions: [
        context.question,
        "Which conditions apply?",
        "What facts are needed?",
      ],
    },
  },
  examples: examples.success ? (examples.data.ctx_wfa ?? []) : [],
  approvals: [],
  proposals: [],
};
export const contextFixture: ContextDetail = {
  ...context,
  state: "draft",
  assembly: assemblyFixture,
  versions: [{ version: context.version, state: "draft" }],
};
