import {
  SourceConnectionV2Schema,
  SourceScopeOptionsV2Schema,
} from "@/lib/contracts/schemas";

// Authored component/test examples are validated by the same public contracts
// as service responses; these are not runtime MSW or provider fixtures.
export const sourceExample = SourceConnectionV2Schema.parse({
  schemaVersion: "2",
  id: "source_example",
  name: "Employee warehouse",
  kind: "postgres",
  scope: {
    organizationId: "org_example",
    businessUnitId: "bu_people",
    domain: "HR",
  },
  ownerId: "usr_data",
  configuration: {},
  status: "unconfigured",
  credentialReferenceConfigured: false,
  capabilities: {
    discovery: false,
    profiling: false,
    liveRead: false,
    materialization: false,
    incrementalRefresh: false,
    changeDataCapture: false,
    timeTravel: false,
  },
  verification: { local: { status: "not_run" }, live: { status: "not_run" } },
  createdAt: "2026-12-02T00:00:00Z",
  updatedAt: "2026-12-02T00:00:00Z",
});
export const sourceScopeExamples = SourceScopeOptionsV2Schema.parse({
  schemaVersion: "2",
  items: [
    {
      scope: sourceExample.scope,
      organizationName: "Example organization",
      businessUnitName: "People",
      canCreate: true,
      owners: [{ id: "usr_data", name: "Data owner" }],
    },
  ],
}).items;
