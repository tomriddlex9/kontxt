# Coding agent handoff

Start with root `AGENTS.md`, the instructions in the affected area, [documentation index](README.md), [product overview](product-overview.md), and the [source/binding plan](implementation/source-bindings-plan.md). This file is a working orientation, not an exemption from those requirements.

## Where the project stands

`main` at `69ee892` is the original local Context Studio baseline. The working tree's M1 source metadata foundation is implemented and verified: generated v2 documents, scoped source registration/list/detail/disable and Sources catalog only. The broader source/product/binding architecture remains planned. Types, UI descriptions and service scaffolds do not establish source tests, ingestion, discovery, runtime reads, embeddings or graph availability. Consult the [delivery log](implementation/delivery-log.md) and [live matrix](verification/live-connector-matrix.md) for actual evidence.

Baseline verification counts are historical: 85 frontend tests, 137 Studio tests, 21 production E2E tests and 150 unique Storybook states. Do not report those as checks you ran, or as proof for later working-tree changes. Production Go CEL and exact signed artifacts remain authoritative; offline subsets and proposals are not production validation.

## Repository map and ownership

| Area | Responsibility |
| --- | --- |
| `apps/web` | Next.js product UI, session-aware same-origin BFF, contract rendering; read its area instructions. |
| `packages/contracts/schemas` | Canonical shared JSON document shapes; generation owns consumer models and fixtures. |
| `packages/contracts` | Generated/shared contracts and transport definitions; inspect local instructions. |
| `services/studio` | Python identity, governance, design-time persistence, outbox/Temporal workers and source control plane. |
| `services/orchestrator` | Go runtime, deterministic CEL, Manifest trust, REST/RPC/MCP, runtime authorization and saved packages. |
| `services/connectors` | New isolated connector foundation; inspect actual files/status before assuming an SDK or operation works. |
| `infra` | Local Compose, migrations and infrastructure configuration; use additive migrations and preserve volumes. |
| `tools` | Deterministic generators and local verification/operational helpers. |
| `docs` | Original guides, accepted architecture, implementation/evidence and runbooks. |

Read existing files and current Git diff before editing. Other agents may be changing the same working tree. Do not reset, discard, stash, commit or clean user work automatically. Delegate distinct files/areas and agree shared generated models/API names before consumer work.

## Non-negotiable boundaries

- Use Context terminology and existing product vocabulary.
- Change canonical schemas first; run `pnpm codegen`; never hand-edit generated consumers/fixtures.
- Keep outcomes and executable derivations in Go CEL. Python/UI request and render packages.
- Agents propose; authorized people accept, approve and publish. Published versions are immutable.
- Preserve v1 signed artifacts. Add explicit v2 contracts and compilation paths; no silent backfill of business meaning.
- Authorize current caller before fixture, cache, source, graph and index reads. Graph membership and metadata administration are not access grants.
- Keep secrets, credentials, raw questions/prompts and employee/source values out of logs, workflow histories and verification notes.
- Capability and verification states must be truthful. A configured form or mocked endpoint is not a live integration.

## Next implementation steps

Start M2's shared connector/credential/job boundary before enabling source operations. Preserve M1's verified current-membership checks, database restrictions, capability honesty and v1 immutability. Develop upload normalization and provider families against that one port. Add governed DP versions before consuming them in Context bindings and v2 execution. Use [milestone acceptance](implementation/source-bindings-plan.md) to prevent a scaffold from being reported as full release. M1's final checks were 170 Studio tests, 107 frontend tests and 22 production E2E tests, with Go race/CEL/lint and contract checks; see the delivery log for exact scope, prior failures and environment limitations rather than treating counts as future verification.

For a task, identify: current model/API and immutable compatibility constraints; current policy scope; persistence and outbox changes; failure states; relevant tests; migration/recovery effect; docs/status updates. Do the independent work when an account is missing, then record the exact external gate instead of weakening it.

## Verification and reporting

Use the current Makefile and [local runbook](runbooks/local-development.md). Common existing checks are `pnpm codegen:check`, `make check`, `make typecheck-studio`, `make test-studio-postgres`, `make lint-go`, `pnpm build` and `pnpm e2e`. Required environments differ; inspect commands first. Do not run destructive volume cleanup or unbounded provider queries as a shortcut. Tests against a live account require the approved fixture/read scope and secure credential references.

Return a concise account of changed behavior, changed files, actual commands/results, skips/failures and remaining release gates. Do not claim all tests pass when only a subset ran. Do not copy private logs into the repository. Update the [decision log](architecture/decision-log.md) only for an actual accepted choice; unresolved options stay explicit.
