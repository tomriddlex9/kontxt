# Source, Data Product and semantic binding implementation plan

Status: accepted implementation plan. Baseline is `69ee892`; the broader v2 release remains incomplete until every applicable gate below has evidence. M1's [metadata foundation](../architecture/source-data-products.md#first-implementation-slice) is implemented and verified in the working tree. Next is M2; M2–M8 remain planned.

## Delivery rules

Read [architecture](../architecture/system-overview.md), [source contracts](../architecture/source-data-products.md), [semantic contracts](../architecture/semantic-bindings.md) and [decisions](../architecture/decision-log.md) first. Write or revise the relevant specification before behavior. Canonical schema changes precede consumer edits and `pnpm codegen`; generated files and fixtures are never hand-edited. Keep v1 signed artifacts immutable, use additive migrations after the current baseline, and never edit an applied migration.

Use isolated ownership during parallel work: contracts/generator, Studio/control plane, connector service, Go runtime, frontend, and docs/verification. Agree generated names before consumers change. Shared migrations and Compose changes have one integration owner. Each task returns changed files, actual checks and limitations; no automatic commits, approvals or publication.

## Milestones and dependencies

| Milestone | Inputs and deliverables | Completion evidence |
| --- | --- | --- |
| M1 — documentation and source metadata | Architecture/specs; additive v2 shapes; BU/domain-scoped source registry; Sources catalog. | **Verified working-tree milestone.** Docs links valid; generation/contract checks passed; authorization/config and PostgreSQL tests passed; final production browser suite passed all 22. Source states show no connectivity claims. [Evidence](delivery-log.md#m1-working-tree-verification-checkpoint). |
| M2 — connector execution foundation | M1; isolated connector image/service, typed port, secret references, capability registry, job/outbox/Temporal integration, bounded transport and health. | Service authentication and current authorization; real failure classes; cancellation/idempotency; no values/secrets in histories/logs; unavailable SDK/config reports unavailable. |
| M3 — uploads and normalized serving | M2; streaming upload, private artifacts, bounded CSV/XLSX/JSON/JSONL/Parquet parsers, profile/mapping UI, materialization and retention. | Actual app upload acceptance for all five formats; malformed/oversized/expanded files; leading-zero IDs/null/false/date/decimal/grain cases; atomic activation and retention protection. |
| M4 — provider adapters | M2/M3; relational, warehouse, object and REST/OData adapters with source-specific auth, metadata, paging and limits. | Local conformance plus every provider's [live matrix](../verification/live-connector-matrix.md) gate; TLS/least privilege/revocation/timeouts/large-page behavior. |
| M5 — governed product versions | M1–M4; DP contract lifecycle, versions/snapshots, typed keys/grain/relationships, refresh policies and drift impact. | Publication authorization; immutable pins; compatible refresh; semantic drift blocks; failed refresh retains only policy-valid last snapshot; current read access. |
| M6 — binding intelligence and projections | M5; Context/intent-scoped binding lifecycle, templates, hosted metadata embeddings, vector index, Neo4j projection and impact views. | Human acceptance; ambiguity/type/unit/grain/time tests; egress restrictions; model/index migrations; scoped graph traversal; rebuild/lag/deletion and provider evidence. |
| M7 — v2 deterministic runtime | M5/M6; v2 Manifest compiler, typed derived plans and identity joins; authorized connector runtime read; equivalent REST/RPC/MCP packages. | Production Go CEL; exact snapshots/provenance; bounded collections and aggregates; missing/stale/denied distinctions; immutable historical runs; v1 regression proof. |
| M8 — product acceptance and release | All prior; full source/product/Context UX, HR and expense scenarios, operational drills, accessibility and release evidence. | All required local/CI/live-provider gates green on the candidate revision; runbooks exercised; existing HR acceptance preserved; no simulated integration labelled live. |

M4 adapters can proceed in parallel by family after the shared M2 port is stable. M5 UI may use contract fixtures before M4 live accounts are ready, but cannot claim live acceptance. M6 projection work and M7 compiler work can proceed against agreed versioned contracts; release still depends on end-to-end evidence.

## M1 task boundary

1. **Contracts owner:** add `SourceConnectionV2`, create input, source scope/capability/verification, asset, product version, snapshot, binding and derived definition shapes. Separate input configuration from redacted output; reject unknown/unsafe fields. Generate TypeScript/Zod, Python, Go and fixtures. Types for later milestones remain inactive.
2. **Studio owner:** additive source-scope/source storage with explicit organization, BU and domain ownership; RLS/current policy before reads/mutations; safe audit metadata; metadata create/list/detail/disable APIs. Use `GET /v2/source-scopes`, `GET/POST /v2/sources`, `GET /v2/sources/{id}` and `POST /v2/sources/{id}:disable`. No network credential tests or reads.
3. **Frontend owner:** preserve Data Product catalog and add `/data?tab=sources`; server-validated scope selection, supported source-family descriptions, honest unconfigured/not-run states, registration and disable behavior. Use generated models, approved UI components and allowlisted same-origin BFF forwarding. No secret-entry form until the credential-reference workflow exists.
4. **Integration owner:** run generation and relevant Python/frontend/Go compatibility checks, inspect migration and API safety, and update the delivery log. Do not wire v2 types into signed v1 runtime merely to satisfy type coverage.

Done means metadata persistence and access controls work and checks are recorded. It does not mean discovery, uploads, live connectivity, certification, refresh, bindings or v2 execution are available.

## Backend work packages

**Control plane:** implement source commands as authorized jobs with idempotency keys and `202` job identifiers where durable work is involved. Track queued/running/completed/failed/cancelled states without row payloads. Persist mutations plus outbox atomically. Activities recheck owner capability; disabling or revocation prevents future use and produces explicit in-flight handling.

**Credential boundary:** choose the actual encrypted secret-store adapter and reference lifecycle before enabling credentials. Separate environment and scope, rotate without disclosing old material, validate endpoints/allowlists and restrict network egress. No plaintext JSON fallback, browser storage or credentials in audit/graph/index.

**Product plane:** separate editable draft from immutable published contract, and contract version from snapshot. Store reviewed field IDs, source/native types, units, nullability, identity/grain, relationships, normalization and source read plans. Validate each observed revision and activate compatible snapshots transactionally. Propagate dependency impact without mutating existing pins.

**Runtime:** authorize before cached, fixture and live reads. A service token authenticates the caller service but is not an entity-data permission. Use exact reviewed plans, bounded identities/projections and stable provenance. Execute CEL in Go; define typed derived functions and prohibit arbitrary SQL/Python. Collections must explicitly prove completeness for aggregates. Maintain v1 response/signature fixtures and transport equivalence.

**Projection plane:** outbox-driven, idempotent metadata indexing; record projection generation and applied revision, scope filters and tombstones. Rebuild graph/vector indexes from authoritative records; atomic cutover and revocation tests. The model gateway is a replaceable embedding boundary with policy-approved metadata and explicit unavailable behavior.

## Frontend work packages

Implement contract-first screens and fixtures, then real adapters: Sources catalog/registration; connection test and discovery jobs; sheet/table/entity selection; profiles and normalization review; product draft/version/refresh history; field/grain/relationship editor; Context intent and bindings; typed derived definition editor; impact/lineage view; explicit human review/publication; runtime preview with exact provenance.

Preserve the six Context assembly steps and their unlocked navigation. Build reusable presentational components with screens/hooks owning requests. Provide loading, empty, partial, stale, unconfigured, denied, revoked, failed, cancelled and unavailable states. Show measured observation/source time separately from catalogue labels. All actions need accessible labels, keyboard paths, focus/error handling and a table alternative to relationship graphics. Follow `apps/web/AGENTS.md` and the original frontend guide.

## Acceptance scenarios

| Scenario | Required evidence |
| --- | --- |
| HR | Existing employee eligibility passes using unchanged v1 baseline; a v2 equivalent selects the correct identity/grain and preserves deterministic outcomes and provenance. |
| Expense | Approved synthetic requests bind requester, expense lines, dates/currency and versioned policy; classification/eligibility conditions remain Go CEL and policy-owned. |
| Ambiguous semantics | Country/date/cost fields offer explained candidates; missing intent/identity is clarified; no embedding score silently chooses a binding. |
| Temporal and multi-row | Employment episodes and expense lines preserve grain, reference time and completeness; duplicates or partial pagination cannot become misleading totals. |
| Authorization | Cross-BU/domain discovery, graph edges, fixtures, snapshots, cache hits and source reads fail consistently; accepted sharing is explicit and revocable. |
| Change | Compatible refresh follows approved policy; incompatible units/schema/read plan triggers a new version and impact review; historical packages stay exact. |
| Failure | Credential expiry, provider timeout, empty/missing facts, forbidden access and stale data stay distinguishable with safe diagnostics. |
| Recovery | Restart jobs without duplicate activation, rebuild projections without source-row copies, restore artifacts with their references, exercise protected retention. |

## Verification and release discipline

Use existing commands appropriate to each change: `pnpm codegen:check`, `make check`, `make typecheck-studio`, `make test-studio-postgres`, `make lint-go`, `pnpm build`, and production `pnpm e2e`. Consult the Makefile for exact environment requirements; a command not run is not a pass. Baseline counts and CI links are historical in the [delivery log](delivery-log.md).

Connector conformance and opt-in live verification entrypoints still need to be implemented; do not claim a proposed `make verify-connectors-live` exists. Live tests run against supplied approved fixtures with secure configuration and bounded cost. Missing supplied accounts are recorded per provider. They block full release completion while independent local work continues.

Update docs, generated artifacts, migrations, tests, fixture honesty and handoff in the same milestone. A release candidate requires all applicable matrix rows and operational gates, not just a green unit suite or successful metadata registration.
