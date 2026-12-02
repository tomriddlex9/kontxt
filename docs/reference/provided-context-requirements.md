# Provided business reference: requirements interpretation

This document summarizes the user-supplied attachment titled “WHY Enable trusted decisioning and automation…” received for the source/Data Product/semantic-binding discussion. It was read from the supplied local attachment, not from a public specification. The original private file and raw discussion are not copied into the repository. This is a requirements interpretation; it does not assert that every described upstream product capability is implemented here.

## Product intent

The reference calls for a reusable, governed Context capability independent of a single assistant or application. A business owner defines a Context and one or more intents, selects relevant Knowledge Products and Data Products, establishes semantic bindings and derived information, and publishes for authorized orchestration/consumption. The business experience should be simple while ownership, semantics and architecture remain explicit underneath.

The roughly 30–45 second review aspiration describes a person's ability to understand rules, dependencies, conflicts and proposed actions. It is not a measured backend runtime SLA or an automatic approval timer. Recommendations and confidence explain where review is needed; they cannot override a person's required approval.

## Requirements and implementation destination

| Reference concern | Repository interpretation and destination |
| --- | --- |
| Independently managed KPs with ownership, rules, terms, inputs, provenance and versions | Keep versioned immutable KP artifacts and centralized authorized discovery; do not merge all runtime knowledge into one monolithic editable artifact. [System boundary](../architecture/system-overview.md). |
| BU-owned semantic/KP assets with enterprise consistency and consent | Enforce organization/BU/domain scope and explicit sharing independently of common catalogue/graph membership. [Source access](../architecture/source-data-products.md#permissions-and-secrets). |
| Graph linking terms, KPs, attributes and DPs | Use a dedicated Neo4j metadata projection from PostgreSQL, not a business-record store or permission authority. [Semantic specification](../architecture/semantic-bindings.md). |
| Recommendations with reasons, confidence and human review | Combine explicit templates/lexical/semantic retrieval with hard constraints and owner acceptance; confidence is evidence for review, not an outcome. |
| KPM extraction, source evidence, prompts, selective regeneration and KP governance | Treat KPM as an upstream ownership boundary. Consume trusted published artifacts/events; do not expand source connectors into policy extraction or replace KPM review. |
| Context identity, ownership, audience, lifecycle and multiple intents | Add explicit Context-version/intent entities without silently modifying existing signed v1 artifacts. |
| Reusable KPs/DPs with Context-specific bindings | Glossary owns definitions; bindings are first-class, versioned Context/intent membership. A semantic term has no universal technical column. |
| Direct/multi-attribute/derived/knowledge-only binding types | Add typed kind-specific contracts and validation; include request-input binding where the approved implementation requires caller facts. |
| Context-derived terms and formula builder | Use restricted typed plans with Go CEL execution, explicit grain/time/identity and exact provenance. UI/Python do not calculate authoritative outcomes. |
| Logical subgraph and isolation | Membership describes dependencies; current authorization determines access. Protect intermediate edges, counts, recommendations, caches and historical reads. |
| Validation, pinned published KP/DP versions and change impact | Review types/units/identity/grain, missing/conflicting bindings and derived completeness before publication; compatible data refresh stays within an approved product contract. |
| Context review/publication and business actions | Preserve explicit accept/approve/publish commands, immutable artifacts, working copies and affected evidence invalidation. |
| Expense-eligibility demonstration | Add expense acceptance while retaining HR; policy-owned rules/thresholds remain in pinned KPs, not guessed in connectors or UI. |

## Relationship to the source release

The reference primarily describes business assets and semantics; source technology scope was clarified separately to include uploads, databases, lakehouses/warehouses, object stores and APIs. [Accepted decisions](../architecture/decision-log.md) and the [source plan](../implementation/source-bindings-plan.md) specify those choices and their mandatory actual-provider verification. A discovered source asset is not automatically a governed Data Product.

Where the reference discusses dynamic discovery/binding, this implementation keeps published runtime deterministic: agents may recommend, people approve versioned bindings, the compiler pins exact dependencies, and Go executes the published plan. Authoring graph retrieval does not silently rebind a live Context. Where a proposed reference feature belongs to future KPM or deployment work, its boundary remains explicit rather than being labelled complete.

The reference's overlapping MVP and future sections are not a substitute for the accepted delivery gates. Original product/frontend guides remain preserved. New choices and status are maintained through the architecture, decision log, delivery log and verification matrix so another coding agent can distinguish intent from implementation.
