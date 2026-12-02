# Context Studio repository instructions

Read `docs/Helio Context Layer — Product, UX & Architecture Plan.md` and the area instructions before changing behavior. Frontend rules live in `apps/web/AGENTS.md`.

- Use Context terminology in UI, identifiers, APIs, tests, and documentation.
- `packages/contracts/schemas/models.schema.json` owns shared document shapes. Change schemas first and run `pnpm codegen`; never hand-edit generated models or fixtures.
- Keep outcome evaluation in Go CEL. Frontend and Python render/request packages, never invent outcomes.
- Agents propose; authorized people accept, approve, and publish. Published versions are immutable.
- Keep secrets, tokens, raw questions, prompts, and employee values out of logs.
- Protect domain boundaries and do not bypass authorization for fixture or cached reads.
- Run checks relevant to changes and report failures accurately. The offline CEL subset is not production validation.
- Preserve user work. No destructive Git cleanup or automatic commits.

## Sources and semantic bindings

Read `docs/README.md` and the relevant current-status entries before source-platform work. The accepted v2 design is in `docs/implementation/source-bindings-plan.md`; planned behavior is not evidence that an adapter exists.

- Keep v1 wire contracts, published Manifests, signatures and historical packages unchanged. New v2 contracts are additive and generated from the canonical schema.
- Distinguish a source connection, discovered asset, Data Product contract version, data snapshot, and Context-specific semantic binding. Registering metadata never establishes connectivity or grants data access.
- Require current organization, business-unit and domain authorization before source metadata, owner choices, samples, cached reads, graph traversal and semantic retrieval. Platform roles do not imply membership in another business unit.
- Public source documents contain nonsecret configuration only. Never return credentials or secret references, accept caller-supplied readiness/evidence, or label a simulator result as live verification.
- Bindings belong to Context versions and applicable intents. The shared glossary holds definitions; a Context-specific mapping is not a universal replacement for other Contexts.
- Neo4j is a rebuildable metadata projection. Embeddings recommend authorized candidates; people accept bindings; Go CEL evaluates outcomes.
- Keep live-provider verification explicitly incomplete until supplied accounts and approved test data pass the required checks. Do not provision external resources automatically.
- Update decision, delivery and verification documentation with observed evidence at each milestone. Separate accepted plans, implemented behavior, local checks and live-provider results.
