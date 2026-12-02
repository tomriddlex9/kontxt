# Live connector and integration verification matrix

This matrix is the release truth for the accepted broad source scope. Initial status is **not verified**. Metadata registration, imported SDKs, unit tests, simulators and local fixture reads are separate evidence and never establish a live-provider pass. The first implementation milestone does not attempt these gates.

## Required matrix

| Family | Actual acceptance required | Initial evidence status |
| --- | --- | --- |
| CSV | App streaming upload → parsing/profile → reviewed product → snapshot → authorized runtime consumption. | Not verified; not run in this documentation milestone. |
| XLSX | Actual values-only workbook sheet/range selection, types/grain and rejected unsupported formulas/macros. | Not verified. |
| JSON | Actual uploaded records, nesting/shape restrictions, typed normalization and runtime provenance. | Not verified. |
| JSONL | Actual streamed lines, malformed-line bounds, limits and atomic failure. | Not verified. |
| Parquet | Actual uploaded typed file, schema/decimal/date handling and bounded materialization. | Not verified. |
| PostgreSQL | Supplied read-only account, discovery/schema, typed bounded live reads, revocation and materialization where supported. | Not verified; approved account/fixture reference required. |
| MySQL | Supplied read-only account and real server behavior, types/identifiers, paging and failure paths. | Not verified; approved account/fixture reference required. |
| SQL Server | Supplied account, encrypted/certificate-validated connection, real driver/server reads and type behavior. | Not verified; approved account/fixture reference required. |
| Databricks | Supplied workspace/catalog/schema and SQL warehouse; real Statement API execution, paging/cancel/cost scope. | Not verified; approved account/fixture reference required. |
| Snowflake | Supplied role/warehouse/database/schema; actual official connector auth, bounded reads and expiry. | Not verified; approved account/fixture reference required. |
| BigQuery | Supplied project/dataset and real parameterized job, cost/query limits and cancellation. | Not verified; approved account/fixture reference required. |
| S3 | Supplied bucket/prefix/object revisions; real list/read and forbidden-prefix behavior. | Not verified; approved account/fixture reference required. |
| Azure Blob | Supplied container/path and real list/read/version behavior. | Not verified; approved account/fixture reference required. |
| ADLS Gen2 | Supplied filesystem/path, real hierarchical permission and paged reads. | Not verified; approved account/fixture reference required. |
| GCS | Supplied bucket/prefix/generation and real read/permission behavior. | Not verified; approved account/fixture reference required. |
| REST | Approved real service/entity paths, actual auth, typed records, rate limits, safe redirects and bounded paging. | Not verified; approved endpoint/fixture reference required. |
| OData | Approved real service metadata/entities, typed select/filter/paging and destination restrictions. | Not verified; approved endpoint/fixture reference required. |
| Hosted embedding gateway | Actual OpenAI-compatible metadata embedding calls; model/dimensions/count/egress controls, expiry and failure. | Not verified; approved endpoint/model profile required. |
| Neo4j | Actual metadata projection/traversal, scoped hydration, revocation, outbox recovery and generation rebuild. | Not verified; approved instance/configuration required. |

Uploaded formats do not need a vendor account; they still require acceptance through the actual application, not just a parser unit test. A local real PostgreSQL/Neo4j instance can establish server integration for that environment; it does not validate a separate hosted account or its permissions. Provider-specific accounts must be tested where listed.

## Access prerequisites

Account owners supply least-privilege read scope, approved synthetic fixtures or explicitly authorized data, endpoint/asset allowlists and query/rate/cost limits. The engineering team does not provision cloud resources or seed production data for convenience. Credentials enter only the implemented secure configuration path; do not paste filled environment files, account secrets or record samples into this matrix.

If an account is unavailable, mark the exact row blocked with a safe owner-role/reference and required input. Continue implementation and local conformance independently. Missing access cannot be replaced by a simulator or silently excluded from the full release gate.

## Common proof for every relevant adapter

Verify connection/discovery versus record rights separately; current caller and cross-BU/domain denial; secret redaction; approved destination enforcement; identity/grain, null/false/zero/leading-zero and date/decimal behavior; bounded paging and collection completeness; source/version/observation provenance; stale/schema-change behavior; expiry/revocation; timeout/retry/cancellation/idempotency; safe errors/logs; and immutable historical packages. Provider-specific capabilities add their own checks. Unsupported capabilities stay false.

## Evidence record

Each completed row records the tested code/adapter revision, generated contract revision, environment class, approved fixture fingerprint/reference, operation list, result and verification time from the actual run. Link safe CI or reviewed evidence; retain safe control IDs, aggregate counts and hashes only. Include skipped/failed checks and an owner for follow-up. No employee values, raw response rows, tokens, questions or full packages.

Suggested states are `not_run`, `blocked`, `failed`, `passed_local_conformance` and `passed_live`; the application's canonical schema owns wire values. A historical pass is rechecked when adapter/auth/read-plan/provider assumptions change. A green generic CI run is not an external-provider pass. Opt-in live-verification entrypoints are still planned and must be implemented/documented before use.

Full release requires every applicable row plus HR/expense end-to-end acceptance and operational recovery on the release candidate. Organizational deployment, real Helio interoperability and owner design signoff remain separate explicit gates.
