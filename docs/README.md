# Context Studio documentation

This is the documentation entrypoint for people and coding agents. **The original implemented baseline is commit `69ee892` on `main`; the working tree now includes the verified M1 source metadata foundation. The broader source, Data Product, and semantic binding release remains planned.** A design statement is not evidence that an adapter, API, or integration is available.

The implemented first slice is a source **metadata registration** foundation: additive v2 contracts, authorized source scopes and connection registration/list/detail/disable, plus a Sources tab in the Data catalog. Adapter capabilities remain false, verification remains `not_run`, and connection state remains unconfigured until actual adapters and credential storage are delivered. This slice does not add v2 runtime execution. Read the [interface boundary](architecture/source-data-products.md#first-implementation-slice) and [verification evidence](implementation/delivery-log.md#m1-working-tree-verification-checkpoint). Next is M2's connector, credential and durable-job boundary.

## Read in this order

1. Repository [AGENTS.md](../AGENTS.md), then instructions in the area being changed.
2. [Product overview](product-overview.md) for purpose, personas, terminology, and boundaries.
3. [System architecture](architecture/system-overview.md) for service and trust boundaries.
4. [Source and Data Product specification](architecture/source-data-products.md) and [semantic binding specification](architecture/semantic-bindings.md).
5. [Accepted decisions](architecture/decision-log.md) and the [implementation plan](implementation/source-bindings-plan.md).
6. [Agent handoff](agent-handoff.md), [delivery log](implementation/delivery-log.md), and [live verification matrix](verification/live-connector-matrix.md).

## Document map

| Document | Purpose and authority |
| --- | --- |
| [Original product plan](Helio%20Context%20Layer%20%E2%80%94%20Product,%20UX%20%26%20Architecture%20Plan.md) | Original product intent, original delivery stages, and runtime requirements; preserved as supplied. |
| [Frontend guide](FRONTEND_GUIDE_1.md) | Theme, architecture, vocabulary, accessibility, and frontend conventions; area instructions also live in `apps/web/AGENTS.md`. |
| [Local architecture decisions](architecture/decisions.md) | Deliberate choices for the already implemented local baseline. |
| [Baseline implementation plan](implementation-plan.md) | Historical plan for the original local application. |
| [Baseline implementation status](implementation-status.md), [completion audit](completion-audit.md), [UI delivery review](ui-improvement-plan.md) | Historical implementation and observed validation evidence. Counts describe the revision stated in each record. |
| [Provided Context requirements](reference/provided-context-requirements.md) | Repository-local interpretation and provenance of the later supplied business reference. |
| [Source/binding implementation plan](implementation/source-bindings-plan.md) | Accepted scope, dependency order, engineering tasks, and completion gates for the new release. |
| [Connector runbook](runbooks/connectors.md), [graph/index runbook](runbooks/semantic-index-and-graph.md) | Operational procedures; planned commands are explicitly identified. |
| [Local development runbook](runbooks/local-development.md) | Commands and recovery procedures already available in the baseline. |
| [Live verification matrix](verification/live-connector-matrix.md) | Per-connector verification truth; unavailable credentials or simulator-only checks never establish release completion. |

## Status and precedence

Use `implemented`, `planned`, `live-verified`, `blocked`, and `deferred` precisely. The new user-approved source/binding decisions supersede earlier proposals only for the explicitly identified areas, such as Context-specific bindings, multiple intents, DP contract versions, Neo4j, hosted embeddings, and expanded connector scope. They do not relax schema ownership, authorization, immutable publication, privacy, human approval, or Go CEL ownership.

Canonical shared wire shapes remain in `packages/contracts/schemas/models.schema.json`; consumers must use generated models. If prose and schema disagree, investigate and update the relevant specification before implementing incompatible behavior. Never silently reinterpret an existing signed artifact.

This repository does not contain credentials, copied operational logs, raw conversations, or private test results. Safe historical summaries and links to public CI are maintained in the [delivery log](implementation/delivery-log.md).
