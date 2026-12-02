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

// Versioned metadata is additive. Existing published v1 documents retain their shape.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  SemanticBindingTargetV2Schema,
  SourceConnectionCreateV2Schema,
  SourceConnectionV2Schema,
  SourceFileFormatV2Schema,
  SourceKindV2Schema,
  SourceScopeOptionsV2Schema,
  SourceSnapshotV2Schema,
  SourceVerificationV2Schema,
} from "../gen/ts/schemas.ts";

const sourceScope = {
  organizationId: "org_local",
  businessUnitId: "bu_default",
  domain: "HR",
};
const sourceCreate = {
  schemaVersion: "2",
  name: "Employee warehouse",
  kind: "databricks",
  scope: sourceScope,
  ownerId: "usr_data",
  configuration: {},
};
const sourceDocument = {
  ...sourceCreate,
  id: "source_contract",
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
  createdAt: "2026-12-02T00:00:00+00:00",
  updatedAt: "2026-12-02T00:00:00.123456Z",
};

test("source creation requires exact authorization scope and rejects server-owned state", () => {
  assert.ok(SourceConnectionCreateV2Schema.safeParse(sourceCreate).success);
  for (const change of [
    { schemaVersion: "1" },
    { scope: { domain: "HR" } },
    { scope: { ...sourceScope, domain: "Legal" } },
    { scope: { ...sourceScope, businessUnitId: "*" } },
    { configuration: undefined },
    { ownerId: "" },
    { name: " " },
    { name: "n".repeat(121) },
    { status: "ready" },
    { verification: sourceDocument.verification },
    { capabilities: sourceDocument.capabilities },
  ]) {
    assert.equal(
      SourceConnectionCreateV2Schema.safeParse({ ...sourceCreate, ...change })
        .success,
      false,
    );
  }
});

test("source configuration rejects credentials, arbitrary options and unsafe endpoint syntax", () => {
  for (const configuration of [
    { password: "test-value" },
    { token: "test-value" },
    { username: "test-user" },
    { headers: { Authorization: "test-value" } },
    { options: {} },
    { sql: "select 1" },
    { endpoint: "https://test-user:test-value@example.test" },
    { endpoint: "https://example.test?token=test-value" },
    { endpoint: "https://example.test#fragment" },
    { host: "example.test", port: 65536 },
    { description: "d".repeat(2001) },
  ]) {
    assert.equal(
      SourceConnectionCreateV2Schema.safeParse({
        ...sourceCreate,
        configuration,
      }).success,
      false,
    );
  }
  assert.ok(
    SourceConnectionCreateV2Schema.safeParse({
      ...sourceCreate,
      configuration: { endpoint: "https://example.test/api", port: 443 },
    }).success,
  );
  assert.ok(
    SourceConnectionCreateV2Schema.safeParse({
      ...sourceCreate,
      secretReference: "secret_opaque",
    }).success,
  );
  assert.equal(
    SourceConnectionCreateV2Schema.safeParse({
      ...sourceCreate,
      secretReference: "https://vault.example.test/secret",
    }).success,
    false,
  );
  assert.equal(
    SourceConnectionV2Schema.safeParse({
      ...sourceDocument,
      secretReference: "secret_opaque",
    }).success,
    false,
  );
});

test("every agreed source kind and file format is accepted without invented adapters", () => {
  const kinds = [
    "upload",
    "postgres",
    "mysql",
    "sqlserver",
    "databricks",
    "snowflake",
    "bigquery",
    "s3",
    "azure_blob",
    "adls_gen2",
    "gcs",
    "rest",
    "odata",
  ];
  for (const kind of kinds) {
    assert.ok(SourceKindV2Schema.safeParse(kind).success);
    assert.ok(
      SourceConnectionCreateV2Schema.safeParse({ ...sourceCreate, kind })
        .success,
    );
  }
  for (const format of ["csv", "xlsx", "json", "jsonl", "parquet"])
    assert.ok(SourceFileFormatV2Schema.safeParse(format).success);
  assert.equal(SourceKindV2Schema.safeParse("kafka").success, false);
  assert.equal(SourceFileFormatV2Schema.safeParse("xlsm").success, false);
});

test("local evidence cannot manufacture live verification or unrun checks", () => {
  assert.ok(SourceConnectionV2Schema.safeParse(sourceDocument).success);
  const passed = {
    status: "passed",
    checkedAt: "2026-12-02T00:00:00Z",
    evidenceId: "evidence_contract",
  };
  const verification = SourceVerificationV2Schema.parse({
    local: passed,
    live: { status: "not_run" },
  });
  assert.equal(verification.local.status, "passed");
  assert.equal(verification.live.status, "not_run");
  for (const invalid of [
    { status: "passed" },
    { status: "not_run", evidenceId: "evidence_contract" },
    { ...passed, status: "failed" },
    { ...passed, status: "failed", errorCode: "raw provider detail" },
  ])
    assert.equal(
      SourceVerificationV2Schema.safeParse({
        local: invalid,
        live: { status: "not_run" },
      }).success,
      false,
    );
  assert.ok(
    SourceVerificationV2Schema.safeParse({
      local: { ...passed, status: "failed", errorCode: "source_unavailable" },
      live: { status: "not_run" },
    }).success,
  );
});

test("scope options expose owner names without identity or role records", () => {
  const value = {
    schemaVersion: "2",
    items: [
      {
        scope: sourceScope,
        organizationName: "Local",
        businessUnitName: "Default",
        canCreate: true,
        owners: [{ id: "usr_data", name: "Data owner" }],
      },
    ],
  };
  assert.ok(SourceScopeOptionsV2Schema.safeParse(value).success);
  assert.equal(
    SourceScopeOptionsV2Schema.safeParse({
      ...value,
      items: [
        {
          ...value.items[0],
          owners: [
            { id: "usr_data", name: "Data owner", email: "owner@example.test" },
          ],
        },
      ],
    }).success,
    false,
  );
});

test("binding kinds enforce exact DP version pins and distinct request/knowledge meaning", () => {
  const attribute = {
    dataProductId: "dp_employee",
    dataProductVersion: "1.0.0",
    attributeId: "employment_country",
  };
  assert.ok(
    SemanticBindingTargetV2Schema.safeParse({ kind: "direct", attribute })
      .success,
  );
  assert.ok(
    SemanticBindingTargetV2Schema.safeParse({
      kind: "multi_attribute",
      attributes: [
        attribute,
        { ...attribute, attributeId: "residence_country" },
      ],
      relationshipIds: [],
    }).success,
  );
  assert.ok(
    SemanticBindingTargetV2Schema.safeParse({
      kind: "derived",
      definition: { id: "derived_tenure", version: "1.0.0" },
    }).success,
  );
  assert.ok(
    SemanticBindingTargetV2Schema.safeParse({
      kind: "knowledge_only",
      meaning: "explanation",
    }).success,
  );
  assert.ok(
    SemanticBindingTargetV2Schema.safeParse({
      kind: "request_input",
      inputName: "travel_country",
      logicalType: "string",
    }).success,
  );
  for (const target of [
    {
      kind: "direct",
      attribute: { dataProductId: "dp_employee", attributeId: "country" },
    },
    { kind: "multi_attribute", attributes: [attribute], relationshipIds: [] },
    {
      kind: "multi_attribute",
      attributes: [attribute, attribute],
      relationshipIds: [],
    },
    { kind: "request_input", inputName: "travel_country", attribute },
    { kind: "knowledge_only", meaning: "explanation", attribute },
  ])
    assert.equal(
      SemanticBindingTargetV2Schema.safeParse(target).success,
      false,
    );
});

test("ready snapshots require validated artifacts rather than a status label", () => {
  const snapshot = {
    schemaVersion: "2",
    id: "snapshot_employee",
    scope: sourceScope,
    dataProduct: { dataProductId: "dp_employee", version: "1.0.0" },
    sourceAssets: [
      {
        assetId: "asset_employee",
        revision: "revision_1",
        schemaFingerprint: "sha256:" + "a".repeat(64),
      },
    ],
    status: "ready",
    observedAt: "2026-12-02T00:00:00Z",
    artifactReference: "artifact_employee",
    contentFingerprint: "sha256:" + "b".repeat(64),
    rowCount: 0,
    validationEvidenceId: "validation_employee",
  };
  assert.ok(SourceSnapshotV2Schema.safeParse(snapshot).success);
  for (const key of [
    "artifactReference",
    "contentFingerprint",
    "rowCount",
    "validationEvidenceId",
  ]) {
    const incomplete = Object.fromEntries(
      Object.entries(snapshot).filter(([name]) => name !== key),
    );
    assert.equal(SourceSnapshotV2Schema.safeParse(incomplete).success, false);
  }
});

test("all v1 definitions remain byte-equivalent as parsed document shapes", () => {
  const schema = JSON.parse(
    readFileSync(
      new URL("../schemas/models.schema.json", import.meta.url),
      "utf8",
    ),
  );
  const legacy = Object.fromEntries(
    Object.entries(schema.$defs).filter(([name]) => !name.endsWith("V2")),
  );
  assert.equal(Object.keys(legacy).length, 72);
  assert.equal(
    createHash("sha256").update(JSON.stringify(legacy)).digest("hex"),
    "d34f6347e2054e59c3dfd5393d774c168d4696deb5808769ca8fafc1780892b6",
  );
});
