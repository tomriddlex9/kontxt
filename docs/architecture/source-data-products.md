# Sources and versioned Data Products

Status: accepted target specification. The [M1 metadata foundation](#first-implementation-slice) is implemented and verified in the working tree; execution adapters and the broader release remain planned. This is not a claim that a source connector is already implemented or live-verified. Use the [verification matrix](../verification/live-connector-matrix.md) for that distinction.

## Objects and lifecycle

| Object | Required meaning |
| --- | --- |
| Source connection | One owner/scoped configuration, source kind, environment, capability declaration, endpoint/asset allowlist and server-side credentials reference. Public reads return redacted configuration only. |
| Source asset | One discovered workbook sheet/table/range, SQL table/view, object, or API entity. Keep source-native identifiers separate from stable product/field identities. |
| Asset revision | Immutable schema/content identity, content or schema fingerprint, provenance and source timestamps. A new observation is not automatically a schema change. |
| Data Product | Stable business-owned identity, purpose, BU/domain, certification and allowed discovery/use. A connection may supply multiple products. |
| Product version | Immutable reviewed field definitions, logical/native types, units, classifications, identity keys, record grain, relationships, normalizations, selected assets, read plan and freshness/refresh policy. |
| Snapshot | An atomic set of data values conforming to a product version, with validation evidence, source/observed timestamps and source revisions. |
| Ingestion/refresh job | Durable state and safe control identifiers for an idempotent operation. Workflow history contains no source rows or credentials. |

Configured, connection-tested, authorized, certified, runtime-available and live-verified are distinct facts. No status may imply another. Human owners publish product definitions and material changes. A pre-approved refresh policy may activate compatible new data after its required checks.

## First-release source matrix

| Source | Assets and implementation | Default serving |
| --- | --- | --- |
| Upload | CSV, XLSX, JSON/JSONL and Parquet; bounded parsing with DuckDB/PyArrow/openpyxl as appropriate | Materialized |
| PostgreSQL | Psycopg; permitted tables/views, metadata, selected fields and parameterized reads | Live; materialization selectable |
| MySQL | PyMySQL; permitted tables/views, typed keys and bounded reads | Live; materialization selectable |
| SQL Server | Microsoft `mssql-python`; permitted tables/views, encrypted connection and certificate validation | Live; materialization selectable |
| Databricks | Authorized catalog/schema metadata and SQL warehouse Statement Execution API | Materialized; live explicitly selectable |
| Snowflake | Official Python connector with source-specific authentication and selected role/warehouse | Materialized; live explicitly selectable |
| BigQuery | Official client, selected project/datasets, parameterized jobs and cost controls | Materialized; live explicitly selectable |
| S3 | Official AWS client; allowed bucket/prefix/object revisions | Scheduled materialization |
| Azure Blob / ADLS Gen2 | Official Azure clients; allowed container/filesystem/path revisions | Scheduled materialization |
| GCS | Official client; allowed bucket/prefix/generation | Scheduled materialization |
| REST | HTTPX; reviewed entity paths/schema, bounded pagination and approved endpoints | Scheduled materialization |
| OData | HTTPX and bounded safe metadata parsing; reviewed entities/select/filter/paging | Scheduled materialization |

Kafka/Event Hubs, generic CDC, arbitrary source writeback and arbitrary user code are outside this release. This does not remove the separately implemented signed KP event seam.

## Connector port

Each adapter declares supported capabilities rather than implementing fake successful stubs. Operations are connection test, authorized discovery, schema inspection, bounded masked profiling, typed read and supported materialization. Requests include exact source asset/product version, projection, typed selector/filter, pagination, mode and applicable temporal constraints. Results distinguish records/next cursor, source revision, source-updated time, observed time, warnings and safe error classes.

The adapter implementation lives once in the isolated connector service. Studio submits authorized control operations; Temporal executes durable jobs; Go invokes the common read boundary. Do not duplicate a workbook or vendor SDK implementation in the frontend and Go runtime.

External SQL is generated from reviewed identifiers and typed parameters, with database-enforced least privilege. Initial products expose selected tables/views; the business UI does not accept arbitrary SQL or scripts. REST redirects and pagination links must stay within the connection's approved destination policy. Source content cannot select a new endpoint or credential.

## File upload and normalization

Add an authenticated same-origin streaming upload path with a default 50 MiB file limit. Do not raise the ordinary JSON API's existing 2 MB limit. Authorize before consuming the body; enforce actual byte limits, content validation and bounded expansion/rows/columns/profiling. Preserve original uploads in private encrypted storage, referenced by opaque identifiers rather than user-controlled paths.

Users select the sheet/table/range, header row, identifier keys, date interpretation and column types. Preserve leading-zero identifiers and distinguish blank, null, zero and false. Duplicate keys must be evaluated against the selected record grain: a line-item product may need a composite key rather than an employee key. Values-only XLSX is the initial contract; reject macros, external dependencies and unresolved formula cells with actionable guidance. Never execute workbook code or embedded formulas.

Ingestion specifies replace, append or key-based update semantics. Validate before atomic activation. Parsing errors, schema mismatches and partial downloads cannot become a successful snapshot. Return masked diagnostics and aggregate counts, without echoing sensitive invalid cells into logs or error responses.

## Serving and refresh

Hybrid mode is chosen in the approved product version. Uploaded files are materialized; relational sources default live; warehouses/APIs/object sources default to materialization. Refresh schedule, maximum staleness, query deadlines and resource/cost limits must be visible and approved. UI must distinguish catalog freshness text from measured observation/source freshness.

Compatible data-only refreshes create new snapshots/observations under the pinned contract. Changes in types, units, keys, relationships, normalizations, meaning or read plan require a new product version and dependent Context impact review. A newer version must never silently replace a published pin. Source compatibility must actually exist: a pin cannot manufacture a deleted upstream field. Keep an authorized compatible adapter/view or fail explicitly until the owner publishes a reviewed replacement.

Never serve an incomplete snapshot. On failed refresh, retain the last valid snapshot only within its allowed staleness. Do not interpret an empty response, forbidden response and source outage as equivalent states. Historical runs retain their exact observations and provenance and are not recomputed.

## Permissions and secrets

Metadata discovery and record access are separately authorized. Effective use intersects current caller, source allowlist, Context, KP/DP, field, entity and BU/sharing rights. Credentials may have broader native privileges than a product; that never broadens the consumer's access. Require current authorization before caches, profiling and source reads. An administrator may operate a connection without automatically receiving business-data rights.

Store credentials by encrypted reference, rotate them without returning plaintext, and keep secret material out of Manifests, graph/index records, workflow histories, local verification evidence and browser caches. Enforce TLS/endpoint restrictions, bounded retries/deadlines and cancellation. Test/live credentials and datasets remain distinct.

## Retention

Keep active snapshots and artifacts referenced by active/required dependencies. Delete unreferenced source artifacts after the approved 30-day default; preserve immutable definitions, approvals and audit. Saved runs retain the existing 90-day default and evidence-protection rules. Before deletion, recheck references transactionally; record safe aggregate audit evidence. Losing a cache or projection must not delete an authoritative source revision.

## Proposed control interfaces

New interfaces are versioned additions; exact shapes come from generated canonical models. They are not currently implemented merely because they are listed here.

| Interface family | Behavior |
| --- | --- |
| `/v2/sources` and source detail | Register/read/update scoped configuration and redacted capability/verification status. |
| Source test/discovery commands | Accept an idempotent durable job and return `202` plus its identifier. |
| Upload/artifact commands | Stream bounded content, finalize verified revision, then schedule discovery/profile work. |
| `/v2/data-products` and version commands | Review drafts, compare revisions, certify, publish and deprecate immutable versions. |
| Product snapshot/refresh commands | Validate compatible data and atomically activate under the approved refresh policy. |
| Job/event interfaces | Poll or resume safe progress; never expose private row payloads. |

See [semantic bindings](semantic-bindings.md) for consumption and [implementation tasks](../implementation/source-bindings-plan.md) for compatibility/migration gates.

## First implementation slice

The docs-first gate for the initial implementation covers metadata registration only. Schema-first additions are `SourceConnectionV2`, `SourceConnectionCreateV2`, `SourceScopeV2`, `SourceCapabilitiesV2`, `SourceVerificationV2`, `SourceAssetV2`, `DataProductVersionV2`, `SourceSnapshotV2`, `SemanticBindingV2` and `DerivedDefinitionV2`. A type's presence does not establish its workflow or runtime availability.

Implement `GET /v2/source-scopes`, `GET/POST /v2/sources`, `GET /v2/sources/{id}` and `POST /v2/sources/{id}:disable`. Scope all reads and mutations using current PostgreSQL organization, BU and domain authorization. Validate and redact configuration; never accept plaintext secrets through registration. Return actual unavailable capabilities and verification `not_run`. Registration and disabling are metadata operations; no credential test, discovery, ingestion or live source query occurs.

The frontend exposes this foundation at `/data?tab=sources`, using generated types and allowlisted same-origin BFF routes. Show unavailable connector operations honestly and retain existing Data Product behavior. Do not connect these new types to v1 published package execution. Tests cover authorized success, cross-scope denial, unsafe configuration and credential rejection, safe rendering and disabled behavior. This metadata-only slice is verified: see the [working-tree delivery evidence](../implementation/delivery-log.md#m1-working-tree-verification-checkpoint), including the final 22-test production browser pass. M2's actual connector/credential/job boundary is next.

The initial backend scope authority is the per-domain `studio_source_membership` table. A one-time additive migration assigns existing users/domains to `org_local` / `bu_default`; seed grants apply only when creating new demo users and must not restore revoked or deleted memberships. Users created later through v1 administration deliberately have no source scopes until explicitly provisioned; there is no BU membership administration UI in this slice. Existing domain roles alone do not implicitly grant a new source scope.

Initial registration permits HTTPS metadata configuration only. It rejects credential-bearing URLs, query/fragment components and control characters. `secretReference` returns explicit HTTP 501 while credential storage is unavailable. Source metadata is immutable at the database boundary except for idempotent disable; future edit/test/discovery commands are not implied by registration.
