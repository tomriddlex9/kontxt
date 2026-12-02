# System architecture and trust boundaries

Status: accepted target for the source/binding release; the baseline at `69ee892` does not yet implement these new services/interfaces. Historical choices are in [local decisions](decisions.md); changes are tracked in the [decision log](decision-log.md).

## Components

```mermaid
flowchart LR
  Person[Browser] -->|opaque session cookie| BFF[Next.js BFF]
  BFF --> Studio[Studio API]
  BFF -->|verified runtime claim| Go[Go runtime and OPA gateway]
  Studio --> PG[(Governance PostgreSQL)]
  PG --> Outbox[Transactional outbox]
  Outbox --> Worker[Temporal activities]
  Worker --> Connectors[Connector service]
  Worker --> Graph[(Neo4j metadata projection)]
  Worker --> Index[(PostgreSQL pgvector metadata)]
  Worker --> Embed[Hosted embedding gateway]
  Studio -->|signed reviewed Manifest| Go
  Go -->|authorized typed read| Connectors
  Connectors --> External[Approved source assets]
  Connectors --> Serving[(Snapshot serving database)]
  Connectors --> Vault[Private artifact and credential storage]
  Go --> Spool[Encrypted durable spool]
  Spool -->|idempotent exact package| Studio
```

| Component | Responsibility and boundary |
| --- | --- |
| Next.js | Render contract data, submit same-origin commands, stream bounded authenticated uploads, and mediate sessions. No credentials in browser state; no invented outcomes. |
| Studio API | Authoritative definitions, users/scopes, source ownership, products/versions, intents, bindings, reviews, approval, audit and publication commands. |
| Connector service | One implementation of source discovery, profiling, ingestion, restricted reads and snapshot serving. Heavy SDKs/parsers stay outside the Studio API image. It never evaluates business outcomes. |
| Temporal | Durable identifier-only discovery, ingest, refresh, graph/index and verification work. Activities recheck current capability and reviewed fingerprints, and retry idempotently. |
| Go runtime/gateway | Validate signed plans and caller inputs; authorize before any cache/read; execute relationships and formulas/CEL; preserve exact evidence and packages. |
| Governance PostgreSQL | Authoritative lifecycle/ownership/approval/version/audit metadata and immutable documents. Migrations use an explicit migration identity. |
| Serving database | Separate logical database and restricted role for snapshots; source/business records must not become broadly readable governance documents. |
| Neo4j | Rebuildable metadata and dependency projection. No source records or credential material; no direct browser access. |
| Semantic index | PostgreSQL pgvector stores versioned vectors of authorized, approved metadata under an explicit embedding-provider profile and egress policy. |

## Authority and read flow

PostgreSQL owns accepted state. Outbox events carry identifiers and revisions to derived graph/index projections. Projection completion is not approval. Before showing a candidate or traversing a Context subgraph, enforce current permissions and exact Context/BU/version constraints; stale projection content cannot authorize a read. Graph/index failures may make suggestions incomplete, but cannot change a signed runtime plan or force an invented result.

Runtime uses the approved published plan rather than asking the graph or model to invent a source choice. The Go gateway supplies a bounded typed request to the connector boundary after authorization. Connector access also validates the service authority and permitted source/product/field/entity scope. A generic internal token must not turn a caller-supplied asset identifier into unrestricted source access. Current grants are checked before cached results as well as live reads.

The new serving path may use a dedicated snapshot store and connector configuration/secret resolution. Keep runtime independent of semantic model calls, unreviewed graph traversal, and Studio authoring workflows. Do not bypass a source's native permissions when an application-layer grant exists.

## Ownership and dependency direction

Feature code depends on canonical contracts and domain policy. Domain code must not depend on web, SDK, workflow or database clients. Source SDKs are adapters behind capability-based ports; protocol-specific configuration is validated before a command is accepted. Avoid importing Studio ORM/session internals into a connector plugin.

The root implementation owns shared contracts and service composition. Studio owns governance commands. Connector adapters own physical reads and type normalization. Go owns policy evaluation, approved formula execution and outcome composition. Frontend screens/hooks own queries and commands; area components receive typed data and callbacks.

## Identity and isolation

Keep the existing revocable session and verified human/preview/machine distinction. Add business-unit ownership independently of functional domains. Data visibility is the intersection of caller, Context, KP, DP, field and entity rights, including explicit sharing consent. Graph membership, embedding similarity, configured source credentials and administrator status do not grant business-data access.

Preserve initiating actor identity during Preview; attenuate subject rights. Machine identities remain separate from people. Cross-system identity relationships require explicit keys/approved crosswalks; do not fuzzy-match people or identifiers.

## Compatibility and rollout

Retain original v1 wire behavior, recorded packages and signed bytes. Add explicit v2 product/binding/runtime contracts and transport adapters for intents, entity selectors and collections. Backfill mutable relational scope metadata without editing published JSON or signatures. Default existing records to a clearly identified local business unit. Legacy synthetic fixture allowances must not authorize a real connector.

Deploy additively, behind capabilities. Each adapter remains unavailable/unverified until its actual implementation and verification gates are met. Disabling a new adapter preserves the older application; it does not delete data or rewrite published versions.

## Operations

Use separate operational logs, governance audit and exact saved packages. Log event, safe identifiers, route template, duration, status and error class. Never log records, raw questions/prompts, credentials, SQL parameter values or complete packages. Keep these out of traces, workflow histories, test recordings and exceptions as well.

Measure source latency/error/freshness, refresh age, outbox lag, graph/index revision lag, bounded job failures and materialization activation. Health must distinguish unconfigured, unknown, unavailable and verified; a running container alone is not a functioning connector. See [connector operations](../runbooks/connectors.md) and [graph/index operations](../runbooks/semantic-index-and-graph.md).
