# Local architecture decisions

## Context terminology and schema ownership

The v2 product and frontend guides govern this repository. Context is the central object. The detailed stages in product-plan section 14 define delivery order; the earlier “one push” statement means one eventual product release.

Canonical shared documents live in `packages/contracts/schemas/models.schema.json`. One deterministic generator produces TypeScript types, Zod validators, Pydantic models, Go document structs, and MSW fixtures. Protobuf owns transport envelopes; JSON document payloads are schema-validated by adapters. Generated files must not be edited manually.

## Service boundaries

Next.js owns rendering, the browser session cookie, and same-origin request mediation. Studio owns credential verification, revocable sessions, design-time persistence, and governance. Go owns deterministic execution and data access. The Go evaluator does not ask an agent or Studio to choose an outcome.

The Python project hosts separate API/worker entrypoints. The Go project hosts runtime/gateway/MCP code. This is a modular monorepo, not a collection of independent repositories.

Domain policy and lifecycle checks live in application/domain code; HTTP, database, model, and workflow clients are boundary adapters. Product components receive contract data and callbacks; screens/hooks own fetching. Do not use generic repository abstractions for every helper.

## Local identity

The initial delivery uses email/password accounts, without public signup. Admins provision accounts and assign domain roles. Argon2id hashes protect passwords; opaque session identifiers are hashed at rest. The browser receives only an HttpOnly, SameSite cookie. Short-lived Ed25519 access claims authorize calls to the Go runtime; unsigned employee headers are not identities.

The local implementation persists sessions with identity data in PostgreSQL. This deliberately avoids adding a second session authority to Valkey. Valkey remains available for runtime caching and workflow integration. Role/password changes revoke sessions.

Preview requests must preserve the initiating actor, require explicit permission, and run with the target subject's data rights. Engineer view is a display preference, never permission to read additional data.

## Persistence and migrations

The local implementation uses relational identity, lifecycle, ownership, run, event, and audit metadata with JSON snapshots for rich versioned domain documents. This preserves immutable reviewed content while keeping the first implementation tractable. It differs from the product plan's fully normalized 34-table target; normalization can be introduced with migrations if real query/scale requirements justify it.

Ordered SQL migrations run explicitly with checksum verification and a migration role. Application processes use a separate restricted role. Domain RLS covers Contexts, versions, catalog documents, runs, and agent events. Authentication tables must be readable before a domain is established; their operations are constrained by application authorization. Audit records permit inserts and reads, with updates/deletes prohibited. Global chain appends serialize through a PostgreSQL advisory transaction lock.

Published content is immutable in both application code and a database trigger. A working copy is a separate version. Any edit that changes reviewed content invalidates affected test and approval evidence.

## Runtime trust

The local development key generator creates separate access and Manifest key pairs. Manifest signing covers a compact, recursively key-sorted JSON body with signature/hash fields excluded. JWS claims bind Context ID, version, and body hash. Cross-language tests verify this exact serialization. Do not generalize this subset to unrestricted JSON canonicalization without test vectors.

The gateway authorizes before reading cached/source values. Missing data is an explicit outcome, not permission to guess. False security facts must produce a denial; missing condition facts must not silently remove conditions.

Local source files are synthetic, explicitly enabled fixtures. Test/live access and cache scopes remain distinct even when they use the same local test source. Historical run views load the saved package and never recompute from current data.

## Operational records

Operational JSON logs, append-only governance audit, and replayable run traces are separate records. Correlate with request/trace/span and Context/run IDs. Do not log passwords, tokens, cookies, raw questions/prompts, employee values, or complete packages.

The optional OTel Collector profile accepts local OTLP signals. Merely running the collector does not prove all application spans or alerting targets are implemented. Readiness reports dependency availability; liveness reports process availability.

## Deferred integrations

User-approved initial scope is local Docker Compose and synthetic fixtures. No cloud resources, directory SSO, real source credentials, external notifications, or private production LLM endpoints are provisioned. These adapters must fail clearly when unconfigured and must never advertise simulated behavior as production integration.

## Runtime persistence and versions

Go 1.27.4 is the minimum runtime toolchain after dependency scanning. Manifest plans and hot fact caches are process-local and rebuildable; accepted runs, signed dynamically published Manifests, and retirement tombstones have encrypted, fsynced local storage. Publication validates and compiles before persisting, then activates only after the durable write. Restore verifies signatures before listening. Losing a cache never authorizes a source read or changes an exact published version.

The durable callback spool acknowledges deletion only after Studio accepts the exact run with HTTP 201. Duplicate callbacks must match the saved package and caller/mode. Retired or deactivated identities do not erase already-authorized historical evidence.

## Workflow boundaries

Temporal histories contain identifiers, trace context and reviewed artifact fingerprints, not employee records, prompts, credentials or complete packages. The database transaction accepts work into an outbox before asynchronous dispatch. Activities recheck current owner capability, retry idempotently and persist proposals separately from accepted state. Human approvals remain explicit commands; a timer cannot approve or publish. Long approval waits roll over bounded histories while preserving their original deadline.

## Machine principals

App and agent callers are distinct principals with hashed one-time secrets and explicit Context/domain/employee scopes. They cannot authenticate as human users. Short-lived client claims are checked against a durable current grant version and a signed Manifest's named callers; rotation or disable revokes old claims. Human ownership and sessions still reference real users. An internal callback may record a historical run from a now-disabled known principal without granting new execution rights.
