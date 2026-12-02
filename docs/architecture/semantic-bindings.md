# Context-specific semantic bindings

Status: accepted target design; the baseline uses authored mappings and labelled deterministic proposals, not a production embedding service or Neo4j semantic store. Read [the implementation plan](../implementation/source-bindings-plan.md) and [verification matrix](../verification/live-connector-matrix.md) for delivery state.

## Binding authority

The shared glossary owns a term's definition, synonyms and source references. A semantic binding owns its interpretation within an exact Context version and one or more applicable intents. Accepting a binding must not overwrite the global interpretation of the term or mutate another Context. A reusable template is separately reviewed guidance with explicit domain/BU/product-version/type/unit/grain applicability, not automatic acceptance authority.

Each binding records its identity, Context version, intent references, term, exact KP version, exact DP version and attributes, binding kind, identity/relationship/cardinality constraints, type/unit/time meaning, optional derived definition, owner, lifecycle, approval evidence and audit/provenance. Published bindings participate in the reviewed artifact fingerprint.

| Kind | Meaning and validation |
| --- | --- |
| Direct | One term resolves to an approved attribute with compatible entity, type, unit and temporal meaning. |
| Multi-attribute | Several approved attributes jointly satisfy a term; record grouping/relationship/cardinality explicitly. |
| Derived | A typed approved expression uses declared attributes, request inputs or pinned constants with recorded dependencies. |
| Knowledge-only | The term is explanatory knowledge or an explicitly pinned policy constant and needs no source attribute. It cannot silently satisfy a required runtime fact. |
| Request input | A declared typed input comes from the request and remains subject to schema and subject authorization. |

“Employee country” must distinguish employment country, residence and travel destination. “Employee tenure” must define its reference date, employment episodes and policy treatment of rehires/service breaks. Similar strings and matching technical types alone do not establish equivalence. Identity matching uses approved keys/crosswalks, never fuzzy employee matching.

## Recommendation pipeline

1. Establish the actor, selected Context/intent/version and current permitted metadata scope.
2. Retrieve applicable approved templates and lexical/synonym candidates.
3. Retrieve vector candidates from the authorized metadata index.
4. Check entity identity, types, units, record grain, cardinality, relationship keys, temporal semantics and current asset access.
5. Present alternatives and concrete reasons; unsupported or ambiguous candidates remain unmapped.
6. A person accepts, changes or rejects. Material edits invalidate relevant approval/test evidence.
7. Compile only accepted, authorized, version-pinned definitions into the executable plan.

Business UI uses clear reasons and High/Medium/Needs review language. Numerical retrieval scores stay internal and never imply business validity or bypass review. Evaluations contain versioned positive and negative examples, including plausible wrong fields, invalid units, disallowed assets, missing keys and different time meanings.

## Hosted embeddings

Use a hosted OpenAI-compatible embeddings endpoint behind an administrator-managed provider profile: approved endpoint, model identifier/version configuration, dimensions, credentials reference and metadata-egress policy. Index approved names, definitions, synonyms and permitted schema metadata only. Do not send record values, employee details, credentials, raw questions/prompts, SQL parameter values or whole source artifacts to this job.

Record provider/index configuration revisions and metadata input hashes. Validate vector count, dimensions, numeric finiteness and association with the requested metadata revision. Model/dimension changes create a new index namespace and durable reindex job; old vectors must not be mixed under a new model label. Provider failure never fabricates a vector or silently uses another model. Manual binding and explicitly labelled lexical assistance remain available.

PostgreSQL pgvector is the selected metadata vector retrieval store. Apply current permitted metadata scope before retrieval and recheck hydrated candidates; approximate-search behavior must not leak unauthorized labels, counts or explanations. A pgvector-capable image alone is not an implemented semantic index.

Credentials and actual provider selection values are supplied securely by an administrator. No gateway endpoint, model, credentials or successful live check is assumed to exist today. Hosted gateway verification is a release requirement.

## Neo4j metadata graph

```mermaid
flowchart LR
  C[Context version] -->|supports| I[Intent]
  C -->|has binding| B[Binding version]
  B -->|applies to| I
  B -->|uses term| T[Business term]
  B -->|from| K[KP version]
  B -->|uses attribute| A[DP attribute]
  A -->|belongs to| D[DP version]
  B -->|has formula| F[Derived definition]
```

PostgreSQL is authoritative. Neo4j is a versioned, rebuildable metadata projection maintained through the outbox. Store stable identities, revisions, approved relationships and safe lineage, not complete policy artifacts, source records or secrets. Sharing a DP/term node does not allow traversal into another Context. Scope every retrieval to the selected Context/intent/version, permitted BU/assets and current sharing state; revalidate candidate permissions rather than trusting a projected ACL forever.

Graph or index lag is visible. A stale projection can omit a suggestion, but cannot authorize a read or change a published plan. Rebuild from authoritative versions with idempotent identifiers and a new projection generation; validate before activation. See the [graph/index runbook](../runbooks/semantic-index-and-graph.md).

## Formulas and relationships

The business editor captures a restricted typed expression with declared inputs, source attributes, constants and dependencies. Support arithmetic, dates, comparisons, Boolean/conditional logic and approved bounded aggregation. Validate syntax, type, unit, null behavior, cardinality, cycles, source availability and current access before accepting a definition. Make currency/decimal rounding and calendar/timezone behavior explicit.

Go compiles and evaluates executable formulas with CEL and approved deterministic helpers. Python coordinates and validates authoring requests; frontend renders/sends contract data. Never use Python evaluation, arbitrary SQL or an LLM to decide a business outcome. A formula preview uses the same authorized test gateway/runtime, not a separate frontend evaluator.

Cross-product relationships use approved identity keys and explicit one/optional/many semantics. Aggregation must be over the declared authorized set; truncation cannot silently become a valid sum or count. Ambiguous/missing relationships fail with an explicit owner and reason.

## Publication and runtime v2

V2 adds Context intents, typed entity selectors and collection reads; the baseline v1 employee-specific contracts remain unchanged. V2 packages retain intent, binding and DP versions, observations, source freshness and lineage. New REST/RPC/MCP paths delegate to the same Go use case. Published runtime execution consumes the signed approved plan, not an unreviewed graph search or an embedding decision.

Compatible data refreshes change observations under the pinned product contract. Changes to an intent, binding, formula, DP semantics/schema or read plan require a reviewed replacement Context/product version as applicable. Preserve prior signed bytes and exact historical packages.

## Frontend integration

Keep Describe → Knowledge → Data → Logic → Test → Publish as unlocked tabs. Describe manages intent/input/output applicability; Knowledge selects exact policy versions; Data selects products and reviews bindings, keys and masked samples; Logic reviews formulas and dependency/conflict order; Test executes intent-scoped cases; Publish consolidates versions, evidence and scoped approvals.

The canvas has an editable table alternative. Explain each recommendation in terms of business definition, source, type/unit, freshness, access and reason. Show unavailable, ambiguous, revoked and unverified states explicitly. New intents use schema-driven structured inputs; natural-language ambiguity leads to clarification rather than a guessed selector or outcome.
