# Context Studio implementation and delivery plan

## Scope and source of truth

Implement the application described in `Helio Context Layer — Product, UX & Architecture Plan.md` and `FRONTEND_GUIDE_1.md` as a local Docker Compose application first. The approved identity model is application email/password login with seeded and administrator-created users, without public signup. Cloud provisioning, SSO, production connectors and private model endpoints are later integrations. Deterministic local adapters must remain visibly identified.

`implementation-status.md` tracks verification and remaining work. Original product documents describe the intended product; architecture decisions record deliberate local substitutions. Do not treat a populated fixture screen as completed backend behavior.

## Repository and dependency direction

```text
apps/web/
  src/app/                 routes, server rendering and same-origin BFF
  src/components/          feature UI, shared product primitives and owned UI controls
  src/lib/api/             transport and mutation helpers
  src/lib/hooks/           resource queries, commands and job progress
  src/lib/server/          upstream mediation, identity and tracing
  src/lib/contracts/       generated document models and validators
  src/mocks/               explicit fixture service and MSW handlers
  e2e/                     real-service, fixture and accessibility acceptance
services/studio/
  app/api/                 HTTP adapters, validated commands and authentication dependencies
  app/application/         Context use cases, projections, catalog, test execution, clients and operations
  app/domain/              pure output comparison and coverage policies
  app/infrastructure/      SQLAlchemy metadata, transactions and migrations
  app/agents/              bounded proposal adapters
  app/workflows/           deterministic Temporal definitions and idempotent activities
  app/workers/             worker process and outbox relay
  tests/                   authorization, lifecycle, proposal and durability checks
services/orchestrator/
  cmd/                     process composition and configuration
  internal/manifest/       signed wire format and validation
  internal/engine/         compiled plans, binding, joins, CEL and package composition
  internal/gateway/        field-authorized data access, separate test/live sources and caching
  internal/policy/         embedded OPA policies
  internal/identity/       verified human/preview/machine claims
  internal/httpapi/        shared REST/MCP/RPC adapters and durable recovery
  internal/delivery/       encrypted fsynced storage
  internal/observability/  OpenTelemetry setup
packages/contracts/        canonical JSON Schemas, protobuf, generated models and contract tests
packages/theme/            shared Helio CSS tokens
db/                       ordered SQL migrations and canonical synthetic seed data
infra/                     Compose, initialization and optional collector configuration
tools/                     codegen, keys, signed events, integration/load/restore verification
docs/                      product requirements, decisions, delivery status and runbooks
```

Feature code depends on contracts and domain policies. Domain policies do not depend on HTTP, databases, workflows or UI. Service composition wires concrete adapters. Small compatibility imports preserve developer entrypoints while implementation moves into explicit layers. Avoid generic repositories or service abstractions that merely wrap every database call.

```mermaid
flowchart LR
  Browser -->|opaque session cookie| Web[Next.js BFF]
  Web -->|session| Studio[Studio API]
  Web -->|short access claim| Runtime[Go runtime]
  Studio --> DB[(PostgreSQL)]
  Studio -->|transactional outbox| Worker[Temporal worker]
  Worker -->|proposals and evidence| DB
  Studio -->|signed reviewed Manifest| Runtime
  Runtime --> Gateway[OPA and data gateway]
  Gateway --> Test[Test fixture sources]
  Gateway --> Live[Live fixture sources]
  Runtime --> Spool[Encrypted durable spool]
  Spool -->|idempotent callback| Studio
```

## Delivery sequence and acceptance gates

1. **Foundation and contracts.** Normalize the workspace, Context vocabulary, theme, toolchains and commands. Generate TypeScript/Zod/Python/Go documents and protobuf transports. Keep canonical employee, policy, catalog and example fixtures in one source. Gate on deterministic generation, exact JSON round trips and installable locked dependencies.
2. **Identity and persistence.** Implement revocable sessions, admin provisioning, temporary passwords and domain authorization. Apply ordered checksum-verified migrations using a migration identity; serve through the restricted application role and domain RLS. Gate on unauthenticated denial, cross-domain denial, immutable published content and verifiable append-only audit.
3. **Product UI and persisted commands.** Complete catalog/detail/version rail, six Assembly steps, mapping canvas, Ask/packages, knowledge/data/glossary, Inbox, history, configuration and administration. Keep loading, empty, error and permission states explicit. Route changes and action buttons must execute real commands or clearly identify an unavailable integration. Gate on fixture and real-service browser paths, keyboard use, mobile layout and axe checks.
4. **Deterministic runtime.** Compile signed exact-version Manifests; authorize before cache/source access; fetch selected fields with deadlines; join approved records; evaluate CEL; apply explicit exception precedence; produce eligibility, value, classification and checklist packages with provenance and units. Share execution across REST, MCP and RPC. Gate on 60+ golden cases, absent/false/null boundaries, typed output tests, signatures, joins/chains, all transports and race checks.
5. **Governed publication.** Execute examples through the real runtime in isolated test mode. Require authored expected values/status/units, predicate and outcome coverage, named scoped owner approvals, and exact artifact hashes. Any reviewed content change invalidates evidence. Publish only after durable activation; preserve historical packages. Gate on full clone → Assembly → eleven examples → test/live grants → scoped approvals → publish → Ask acceptance.
6. **Durable workflows and ingestion.** Accept work transactionally before dispatch. Run all nine proposal adapters, test execution, approval waits, publication delivery, signed egress handling and optional snapshot reconciliation with retry and replay. Stream persisted event IDs and support reconnect/poll recovery. Gate on permission revocation, stale drafts, worker/Temporal unavailability, idempotent retry and no automatic proposal acceptance or approval.
7. **Machine callers and privacy.** Create distinct app/agent principals with one-time secrets, bounded explicit scopes, short-lived claims, current-grant revocation and rate limits. A client must also be named in the signed Manifest. Apply field-tag masking after internal evaluation and prevent PII expressions from becoming public outputs. Gate on create/rotate/disable, old-token denial, cross-employee/context/domain denial, MCP/RPC equivalence, redaction and no credential retention in browser query caches or test artifacts.
8. **Operational hardening.** Complete correlated logs/traces, measured health, deduplicated local alerts, protected retention, durable runtime storage, backups and recovery tools. Gate on production web/container builds, dependency scans, bounded load, source timeout/failure, runtime restart, database restore and precise runbooks. Record measured local results without extrapolating production capacity.

## Engineering rules

- Change the canonical schema first, regenerate, and validate both producers and consumers. Transport envelopes carry documents; adapters enforce the canonical document contract.
- Keep rules and numeric decisions in Go CEL. Python orchestrates approved work; frontend renders and submits typed commands. Natural-language parsing cannot choose an outcome.
- Use exact immutable policy and Context versions. Keep source rule IDs and compiled rule IDs distinct and preserve their relationship in packages.
- Use optimistic revisions for mutable Assembly commands. A queued test also pins its artifact fingerprint; a delayed worker cannot silently test a newer draft.
- Treat accepted, requested, granted, tested, approved and published as different states. Never infer one from another.
- An exception needs an explicit effect and named overrides. An allow exception can suppress only its declared boolean failures; it cannot erase missing facts or a denial exception.
- Keep test/live authorization, connectors, caches and packages separate. A test clock override is unavailable to live callers.
- Keep activity side effects idempotent and terminal events durable. Bound Temporal history and runtime storage. Fail closed on unknown principals, bad signatures, corrupt storage, missing configuration and unsafe contracts.
- Do not normalize the entire product into dozens of tables speculatively. The local schema uses relational ownership/lifecycle/identity and immutable JSON version documents; introduce further normalization with evidence and migrations.

## Logging and operational records

Operational logs, governance audit and saved packages serve different purposes. Emit structured service/version/environment/event fields and safe request/trace/span IDs, route templates, status, duration and error class. Propagate W3C trace context between web, Studio, workers and Go. Tag each runtime step with its product requirement number.

Never log passwords, cookies, access/client secrets, raw prompts/questions, employee values or complete packages. Disable automatic authenticated browser traces/screenshots/error DOM capture. Return safe error codes and recovery guidance; keep parser/upstream details and credentials out of responses.

Audit state-changing commands in the same database transaction. Serialize hash-chain appends and prohibit audit updates/deletes. Store exact packages for historical views; never recompute them from current source data. Protect active operational evidence during retention. Encrypt pending runtime records, dynamic Manifests, current client grants and retirement markers; preserve their key with private backups.

Health and alerts use measured data. Expected missing facts are distinct from connector failures. A quiet or unconfigured egress connection is not an invented healthy connection or proof of lag. Display the local adapter and configuration state accurately.

## Verification and handoff

Run `make check`, `pnpm build`, the real-service/fixture/browser suites and Storybook accessibility checks. Exercise `tools/dev/integration-check.py`, `tools/dev/postgres-check.py`, `make load-check` and `make restore-check` against the final local services. Rebuild and start the three application images as nonroot containers. Check restart recovery before declaring a milestone complete.

Commit coherent verified milestones on `codex/context-studio`. Publish to the confirmed GitHub destination after approval; retain local commits when publication is blocked. Document remaining human/organizational acceptance separately from executable local tests. No cloud resource or production deployment is part of this local delivery.
