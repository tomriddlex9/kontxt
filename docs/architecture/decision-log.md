# Source and semantic architecture decision log

Status: accepted direction; implementation and verification are tracked separately. This log records repository evidence and user-selected scope, without reconstructing unrecorded conversations or approval timestamps. The [baseline decisions](decisions.md) remain authoritative for existing behavior outside the explicit additions below.

## Accepted choices

| ID | Choice | Consequence / acceptance boundary |
| --- | --- | --- |
| SRC-001 | Distinguish source connection, asset/revision, Data Product, immutable product version and observation/snapshot. | Registering credentials or discovering a table cannot certify business meaning or grant runtime access. |
| SRC-002 | Broad first release includes CSV, XLSX, JSON, JSONL, Parquet; PostgreSQL, MySQL, SQL Server; Databricks, Snowflake, BigQuery; S3, Azure Blob, ADLS Gen2, GCS; REST and OData. | Each listed family needs actual acceptance and live-provider evidence where applicable. A narrower implemented milestone does not redefine release completion. |
| SRC-003 | Use hybrid serving chosen per approved product version. | Uploads materialize; databases default live; warehouses, objects and APIs default materialized. Mode changes affect the reviewed read plan. |
| SRC-004 | Isolate source SDKs and parsing in a Python connector service. | One capability-based adapter port serves authorized discovery, ingestion and runtime reads; outcomes remain in Go CEL. |
| SRC-005 | Use supplied accounts and approved data; do not provision cloud accounts/resources. | Missing credentials block the affected live gate, not independent local engineering. Simulators never satisfy a live gate. |
| SRC-006 | Compatible data refresh may activate under an approved product contract and refresh policy. | Type, meaning, identity, normalization, relationship or read-plan changes need a new product version and impact review. |
| SRC-007 | Default retention is 30 days for unreferenced source artifacts; retain the existing 90-day saved-run default and evidence protections. | Recheck references before deletion; immutable definitions, approvals and audit survive retention. |
| SEM-001 | Bind terms within Context version and intent; keep glossary meaning separate from mapping. | A country term can bind to residence, work or destination according to intent. No universal column mapping is implied. |
| SEM-002 | Support direct, multi-attribute, derived, knowledge-only and request-input binding kinds. | Typed identity, grain, time, units and cardinality constraints are checked before acceptance and publication. |
| SEM-003 | Agents suggest bindings; authorized people accept and publish. | Templates, semantic similarity and model confidence cannot bypass approval, authorization or deterministic validation. |
| SEM-004 | Use hosted OpenAI-compatible embeddings through an admin-configured gateway. | Egress is policy-approved metadata only. Record model/dimensions/input hashes and fail honestly when unconfigured. No production employee values or questions are embedded. |
| SEM-005 | PostgreSQL is authoritative; Neo4j is a dedicated metadata relationship projection. | Transactional outbox, idempotent rebuilds, scoped traversal and lag visibility are required. Graph/index outages do not become permission grants or change published execution. |
| SEM-007 | Use PostgreSQL pgvector for approved metadata vector retrieval. | Hosted gateway computes embeddings; pgvector stores versioned metadata vectors and Neo4j stores relationship projections. Neither is enabled by the first source-metadata slice. |
| SEM-006 | Go CEL owns derived execution and outcomes. | Python/UI may validate shape and request/render packages, never invent business results. Offline CEL checks are not production validation. |
| GOV-001 | Preserve immutable v1 signed artifacts and add explicit v2 contracts. | Existing packages are not rewritten or silently reinterpreted; v2 execution requires its own compilation and compatibility proof. |
| GOV-002 | Enforce organization, BU, domain and explicit sharing consent at every relevant read. | Administering source metadata does not confer business-record access; recheck before fixture/cache/index/source reads. |
| UX-001 | Preserve the six-step Context assembly flow and add guided source/product/binding experiences. | Show capability, configuration, verification, freshness and publication independently; retain keyboard-accessible table alternatives. |
| DEL-001 | Deliver documentation before dependent schema/behavior edits, then maintain it per milestone. | Every milestone updates status, tests, limitations and agent handoff. Planned commands and features must be labelled. |
| DEL-002 | Preserve HR acceptance and add expense eligibility in the same release. | End-to-end evidence must include both domains, typed identifiers, missing/stale behavior, permissions and exact package provenance. |

These are accepted scope choices for the current implementation work. Individual approval times and unnamed discussion participants were not recorded in the repository and are not inferred here. Detailed contracts are in [source products](source-data-products.md), [bindings](semantic-bindings.md) and the [delivery plan](../implementation/source-bindings-plan.md).

## Explicit exclusions and unresolved choices

This release does not include generic CDC, Kafka/Event Hubs, arbitrary SQL/scripts, source writeback or automatic cloud provisioning. SSO, production Helio integration, organizational deployment and external notification delivery retain their separate integration/signoff gates.

Embedding endpoint/model/dimensions, account owners, approved datasets, provider budgets, deployment sizing and provider-specific credential methods require configuration or verification evidence. The architecture selects their boundaries; it does not fabricate an operational configuration. PostgreSQL pgvector is the selected metadata vector store; its actual schema, indexing, dimensions and runtime integration still require implementation and verification.

## Baseline evolution

Git establishes the following history on 2026-12-02. Commit subjects identify changes; they are not evidence of an unrecorded rationale or user approval.

| Revision | Recorded development |
| --- | --- |
| `c9f0f48` | Initial project commit. |
| `bf2ca20` | Initial runnable application. |
| `c2faded` | Transport and durable runtime work. |
| `41376be` | Workflows and scoped access. |
| `e46b8fe` | Image and mapped-port CSRF fixes. |
| `3a8e6e4` | Requirements audit. |
| `c1d44d6` | Scaffold and security work. |
| `dda3e95` | Storybook concurrent accessibility-check fix. |
| `1abe952` | UI review work. |
| `7544e86` | CI Buf authentication configuration fix. |
| `71c2796` | Mapping path exact allowlist. |
| `69ee892` | Merge of [PR #1](https://github.com/tomriddlex9/kontxt/pull/1); baseline for this new release. |

The [delivery log](../implementation/delivery-log.md) separates observed validation from the new implementation. Add a new row with evidence when a later change is complete; do not rewrite historical results as if they tested new code.
