# Context Studio product overview

Status: original local baseline at `69ee892`, plus the verified working-tree M1 source metadata registration/catalog foundation. Actual connectors and expanded semantic binding execution remain accepted/planned. Read [delivery status](implementation/delivery-log.md) and [live verification](verification/live-connector-matrix.md) before describing capabilities to a user.

## Purpose

Context Studio connects approved business knowledge to authorized business facts and serves correct, explainable, governed **Context packages**. A Context is an independently owned and versioned business asset. It is reusable by people, applications, and agents; it is not owned by one chatbot.

Every feature must improve correctness, explainability, governance, or machine usability. Rules determine outcomes. Agents accelerate authoring with proposals; authorized people accept, approve, and publish. Missing or stale required facts produce explicit unavailable/missing behavior rather than a guessed answer.

## Product boundaries

| Capability | Owns | Does not imply |
| --- | --- | --- |
| Knowledge Product management, upstream | Policy extraction, source evidence, business rules, policy ownership and approvals | Context Studio may edit the upstream authoritative policy. Studio currently mirrors received versions. |
| Context definition, Studio | Intents, relevant KP/DP references, bindings, formulas, examples, approvals, and immutable publication | A suggested mapping or graph relationship grants access or is ready for runtime. |
| Context orchestration, Go | Approved Manifest resolution, authorized reads, deterministic formulas/CEL, packages and traces | Runtime can invent a binding, bypass current grants, or use an unreviewed source alternative. |

The supplied reference's 30–45 second target concerns business-review usability. It is separate from runtime latency or a connector's network deadline.

## Personas

| Persona | Responsibilities |
| --- | --- |
| Context owner | Defines supported intents; reviews mappings and examples; maintains Context versions. |
| Policy owner | Confirms correct use of exact policy rules and versions. |
| Data owner | Certifies product meaning, keys, fields, freshness and permitted use; grants scoped access. |
| Reviewer/approver | Reviews their assigned scope and records rationale. |
| Asker | Receives an answer with rules, facts, citations, and an explicit missing-fact owner where needed. |
| App/agent caller | Receives the same governed package under its current registered scopes. |
| Platform administrator | Maintains accounts, configuration, connection operations and provider settings. Administrative configuration is not an automatic business-data grant. |

## Vocabulary

| Object | Meaning |
| --- | --- |
| Source connection | One configured file, database, warehouse, object store, or API source; credential references stay server-side. |
| Connector | An adapter implementing declared discovery/read/refresh capabilities for a source type. |
| Source asset/revision | A discovered sheet/table/view/object/entity and an identifiable schema/content revision. |
| Data Product | Business-owned, certified access to meaningful entities and attributes; one connection may expose several products. |
| Data Product version | Immutable schema, semantics, normalization, identity, relationships and read plan. |
| Snapshot/observation | Particular data values with observed/source timestamps; not the product's semantic definition. |
| Business term | A reviewed definition and synonyms. It does not impose one universal physical mapping. |
| Semantic binding | A Context-version- and intent-specific interpretation of a term using exact KP/DP versions, attributes, inputs or a derived definition. |
| Binding template | Reusable reviewed guidance with explicit applicability; it never silently approves a new Context. |
| Intent | A named business question/outcome with representative questions and input/output contracts. A new Context may support several related intents. |
| Manifest | Signed, immutable executable form of the approved Context. |
| Context package | Exact saved outcome, conditions, evidence, versions, citations and trace for one run. |

## Existing local application

The baseline includes email/password accounts, domain roles, catalog/detail screens, six-step Assembly, source mapping samples, named access/approval flows, publication and lifecycle, Ask/saved runs, Knowledge, Data & glossary, Inbox, configuration, administration, REST/RPC/MCP, Temporal and Go CEL/OPA. Test and live fixture directories are separate. All four named synthetic employee outcomes are covered.

Its catalog contains HRIS, Leave, Remote work, Device inventory and Payroll metadata. Runtime fixture adapters cover HRIS, Leave, Remote work and Device inventory. Adding catalog metadata currently does not ingest a workbook or establish a real database connection. The deployed proposal adapters are deterministic development adapters. A separate lexical/fuzzy mapping prototype is not a production semantic embedding service. Baseline graph/vector availability must not be inferred from React Flow diagrams or a pgvector-capable database image.

## Expanded user journeys

**Source/data owner:** Add source → upload/connect → discover authorized assets → inspect schema and masked preview → confirm identifiers/types/business definitions → select serving/freshness policy → certify and publish Data Product version → monitor refresh and changes.

**Context owner:** Describe intent(s) → select exact KP and DP versions → review proposed Context-specific bindings → define typed calculations/relationships → execute intent-scoped examples → request scoped approvals → publish an immutable version.

**Consumer:** Select a permitted published Context/intent → provide validated entity selectors and inputs → receive deterministic output → inspect why/provenance → reopen the exact historical package. Ambiguous intent or inputs require clarification.

**Change owner:** Receive schema/meaning/dependency impact → compare affected bindings and Contexts → create reviewed replacement versions. Data-only refreshes may activate under the approved refresh policy; they must not silently alter the contract's meaning.

## Demonstration products

Preserve the HR leave/remote-work flow and add expense eligibility. The latter uses Employee Employment, Expense Claims/receipt evidence, Approvals & Exceptions and Reference Data. Related future product definitions include Organization & Reporting, Leave Balances & Requests, Work Location & Mobility, Device & Security Posture, and Projects & Cost Allocation. Policy thresholds remain with the pinned KP unless a policy explicitly authorizes a separately versioned reference source.

Completion of the expanded release requires the [live-provider acceptance gate](verification/live-connector-matrix.md). Cloud deployment, directory SSO, real Helio transport and organizational security/pilot approval are separate from this connector release unless explicitly added later.
