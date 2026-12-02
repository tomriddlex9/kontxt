# Semantic index and graph operations

Status: planned operational boundary; hosted embedding execution, PostgreSQL pgvector metadata indexing and Neo4j projection are not established by this document. Confirm delivered features in the [delivery log](../implementation/delivery-log.md). PostgreSQL remains authoritative. See the [binding specification](../architecture/semantic-bindings.md).

## Configuration and egress

An administrator configures the approved OpenAI-compatible embedding endpoint, model, dimensions, secret reference, timeout/batch limits and metadata egress policy. Do not expose a browser-selected endpoint or plaintext token. The input allowlist contains approved business descriptions, field/term metadata and related non-sensitive semantic text; exclude employee/source row values, raw questions/prompts, credentials and complete packages.

Record model/profile revision, input hash and index generation. Validate response cardinality, dimensions and finite numeric values before activation. An unconfigured or failed provider returns unavailable state; lexical search can remain explicitly lexical but cannot be labelled hosted semantic verification. Retrieval recommends; current authorization and hard type/grain/unit/time checks still apply.

## Indexing and graph projection

Commit authoritative records and outbox events transactionally. Idempotent workers project only metadata and versioned relationships into Neo4j/vector storage. Keep projection generation, applied revision/watermark and safe failure class. Do not copy business rows, secrets or complete KP definitions into the graph.

Every traversal and result hydration intersects current organization/BU/domain/sharing rights, including intermediate edges and impact counts. A graph membership edge or stale access flag cannot grant permission. Hide unauthorized candidates before ranking/explanation, not after returning labels or counts. Revocation/tombstone events remove projection visibility, while current-authority checks protect the lag interval.

## Rebuild and model changes

1. Confirm the authoritative schema revision and approved embedding profile. Select a new isolated projection/index generation; changing model/dimensions must not overwrite an active incompatible index.
2. Replay a stable authoritative metadata snapshot plus subsequent outbox changes. Re-embed only eligible metadata using approved egress and budgets.
3. Validate counts/revisions, scope leakage, tombstones, dimensions and representative typed candidate ranking. Verify failures and model-unavailable behavior.
4. Catch up to the agreed watermark and switch generation atomically. Keep the previous generation available for bounded operational rollback where compatible.
5. Recheck references and approved retention before removing old projection/index data. A projection deletion never deletes authoritative assets or saved evidence.

No rebuild command is claimed to exist yet. The implementation must provide explicit generation selection, bounded batches, idempotent resume, safe progress and validation before operators can exercise this procedure.

## Incident handling

| Incident | Action and invariant |
| --- | --- |
| Embedding provider unavailable | Mark semantic recommendations unavailable; use only clearly identified permitted lexical/template behavior. Do not fabricate vector results. Existing signed runtime packages remain deterministic. |
| Dimension/model mismatch | Reject the batch, retain current valid generation, correct profile/index association and rebuild separately. |
| Projection lag | Show actual lag and suppress stale unsafe recommendations; authorization remains current. Inspect safe outbox identifiers and retry idempotently. |
| Unauthorized metadata visible | Disable affected recommendation/projection access, preserve safe audit evidence and repair scope enforcement; hiding one UI widget is insufficient. |
| Corrupted graph/index | Rebuild from PostgreSQL and approved metadata; do not restore business truth from an untrusted projection. |
| Wrong accepted binding | Create a working Context version, correct binding, rerun deterministic validation/examples and obtain approvals. Never patch a published artifact in place. |

## Operational verification

Before enabling production recommendations, prove actual embedding calls and Neo4j writes/reads with approved metadata, scope isolation, revocation, outage recovery, generation rebuild and current-authority hydration. Update the [live matrix](../verification/live-connector-matrix.md). Unit fixtures and schema declarations do not satisfy these gates. Retain only safe hashes, control IDs, revisions and aggregate counts in operational evidence.
