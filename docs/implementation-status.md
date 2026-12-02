# Implementation status

This records the local implementation and its verification. The product architecture and frontend guides remain the feature specification. Production integrations explicitly excluded from the approved local scope are listed below.

## Implemented locally

- Schema-first TypeScript/Zod/Python/Go documents and generated ConnectRPC/protobuf transports; canonical synthetic fixtures and drift checks.
- pnpm/Turbo workspace, shared theme package, uv/Go dependencies, Make commands, dev container, CI, container builds, and separate local signing keys.
- Email/password login, admin-created accounts, Argon2id, revocable opaque sessions, temporary-password change, domain roles, and a same-origin BFF.
- PostgreSQL migrations with checksums, restricted application role, domain RLS, immutable publication content, and serialized append-only audit hashes.
- Context catalog/detail/version views, six-step persisted Assembly, typed source mappings, explicit calculations and CEL authoring, output contracts, exceptions, chains, real examples and strict coverage.
- Scoped test/live field access, named Context/policy/data approvals, exact reviewed artifact hashes, publication, working copies, clone, upgrade, and retirement.
- Actual CEL and embedded OPA, physically separate test/live sources, bounded parallel reads and deadlines, freshness controls, exact joins, bounded pinned chains, and eligibility/value/classification/checklist packages.
- REST, MCP, ConnectRPC, gRPC and gRPC-Web runtime paths share execution and authorization. The Studio RPC facade delegates to the Studio service.
- Saved immutable packages, rules/citations/provenance, requirement traces, generic outcomes and authored units, feedback, missing-fact cases, ownership, subscriptions and Inbox resolution notifications.
- Preview preserves the actual actor and uses only the selected active person's asker rights. A differently named employee is denied.
- All nine explicitly labelled deterministic development agents, persisted human-reviewed proposals, transactional outbox, Temporal Assembly/approval/publication/egress workflows, and reconnectable event progress.
- Signed CloudEvents verification for all four event types, idempotency, semantic version ordering, quarantine, exact policy snapshots, impact notifications, and an optional signed HTTP snapshot reconciler.
- Encrypted fsynced runtime result delivery, bounded spool/backpressure, restart replay, durable approved Manifest storage and retirement tombstones. A failed durable write never activates a publication or acknowledges a run.
- Real operational metrics in Admin, privacy-preserving JSON logs and OpenTelemetry correlation across web, API, workers and runtime.

## Verification completed

- The real browser path creates a template clone, completes six steps, passes eleven strict golden examples, obtains test/live grants and three scoped owner approvals, publishes, and answers through the cloned Context.
- Four employee outcomes, saved-run refresh, unknown-run 404, login/logout and Preview pass against real local services. Fixture mode also covers the complete Assembly path.
- Mobile navigation and content at 375px pass across eleven routes, including Assembly, mapping, knowledge, data, history and detail tabs. Keyboard menu/command-menu dismissal is covered.
- All 149 unique Storybook states pass WCAG checks, alongside 17 focused area checks, 13 new keyboard/focus cases and 82 frontend unit tests. Lint/types/format and the production build pass; all 16 final production browser scenarios pass with zero skips.
- Go race/vet checks, 64+ golden cases, exception precedence, joins/chains, generic outputs, signatures, all runtime transports and failure/restart paths passed on Go 1.27.4.
- PostgreSQL anonymous/domain RLS, published-content protection and audit-delete protection passed against the restricted role.
- All three final application images built. Actual container login/bootstrap, four outcomes, exact saved packages and Linux Temporal worker startup pass. Four production browser scenarios pass against the final web container, including nonce CSP and saved-run refresh.
- A disposable database restore after migration 006 preserved credentials, version records, exact saved-run identities and all 1,893 audit hashes in the checked backup.
- A bounded 600-request check with user quotas enabled at eighteen concurrent requests measured structured p95 165.34 ms and Ask p95 180.18 ms, with all four outcomes stable. This is a local synthetic measurement, not a production capacity claim.
- Node production dependencies, Python dependencies, and the final Go 1.27.4 / CEL 0.30.0 scan reported zero known dependency vulnerabilities. Container scans are tracked separately below.

## Final local features and verification

- Scoped app/agent client credentials, immutable grant history, current-grant revocation and per-client rate limits are implemented. Real REST/MCP calls, cross-person/context denial, secret rotation and disable passed in the production browser suite.
- Temporal test execution pins queued artifact fingerprints, persists actual evidence, streams/polls progress and survives worker recovery. A test accepted with the worker stopped completed 7/7 actual examples after restart.
- Field-tag PII masking and checked-CEL output restrictions, deduplicated operational Inbox alerts, and bounded run retention with active evidence protection are implemented.
- Actual signed synthetic handoff intake passed idempotency, Suggested Context creation and all nine Temporal proposal adapters, with no automatic approval or publication.
- The combined `make check` gate passes contracts/provenance, web lint/types/format/82 tests, strict mypy for all 73 application modules, Ruff, 136 Studio tests with actual PostgreSQL enabled, pinned Go lint/format/race and secret checks. No backend tests are skipped in that run.
- Final hardened images built and started successfully. Real-service container authentication/four outcomes/saved packages, Linux worker startup, and mapped-port browser sign-in/Ask passed. Production CSP/nonces/navigation passed against the final web container. Dynamic publications remained discoverable after a runtime restart without replay.
- Image scans: Web and Go have zero HIGH/CRITICAL findings. Studio retains 53 vendor-unfixed OS occurrences and one narrowly reviewed noncompiled source finding; there are zero fixable untriaged findings. This is a local patch-availability gate, not a clean production security claim. See `tools/dev/IMAGE_SCAN.md` for exact evidence and deployment limitations.
- CI runs source/image scans, isolated container browser acceptance (including machine lifecycle and CSP), and component accessibility checks. [All five GitHub CI jobs passed for `dda3e95`](https://github.com/tomriddlex9/kontxt/actions/runs/46818479549), including the corrected Storybook accessibility configuration.

## Completion audit additions

- All 34 requested UI primitives, official shadcn metadata, upstream attribution, seven schema-checked display-only lifecycle fixtures and public verified Manifest fixtures are present. Fixture signatures cannot establish runtime authority, including under the accepted key ID.
- Typed Temporal payloads pass 22 real SDK conversion cases and sandbox preparation for all ten workflows. Schema-validated per-agent datasets cover nine adapters plus missing-pin and private triage cases, preserving all accepted/execution authority.
- Studio and Go user quotas use verified subjects across sessions/tokens; direct machine history also applies current-client quotas. Actual chunked HTTP obeys the 2 MB parsing limit, with consistent trace/security headers. Logout/password security recovery stays available.
- Full authored JSON Schema validation, exact cross-version policy provenance, truthful connector/reader/join traces and bounded agent responses are implemented. Official MCP SDK 1.26.0 interoperability passes initialization, ping, discovery and four outcomes.
- Real mapping samples preserve zero/false values, enforce test access and mask PII. Human proposal amendments, review withdrawal, current named-owner checks, immutable source anchors and compiler-template artifact fingerprints are implemented.
- The signed Suggested browser flow passes six steps, eleven strict examples, three scoped approvals, publication, four people and machine lifecycle. The Knowledge-filter navigation regression also passes after reload. The final unified nine-spec production suite passes all 16 scenarios with zero skips, including CSP.
- Value, classification and checklist each pass ten strict examples, approvals, publication, actual CEL execution and exact saved packages.
- Actual OAuth over-budget recovery passes complete-package retrieval plus cross-caller, rotation and disable denial. Both synthetic clients are disabled afterwards.
- A coordinated runtime outage preserves a retirement intent and the Live version. Temporal delivers it after restart without an API retry, execution is denied and completion is audited exactly once.
- See [the requirement completion audit](completion-audit.md) for the stage-by-stage evidence and explicit architecture boundaries. Original production milestones and external organizational acceptance are not declared complete.

## Explicitly deferred by approved scope

The latest [UI review](ui-improvement-plan.md) corrects sticky/mobile navigation, saved-run labels and pagination, Ask presentation/retry behavior, catalog filtering and Knowledge status navigation. The local checks pass with 85 frontend tests and 137 Studio tests; all 21 production browser scenarios and the 150-story accessibility audit pass. The PR's CodeQL finding in mapping sample parsing is addressed with an exact calculation allowlist and a regression test.

Cloud infrastructure, directory SSO, real Helio/Event Hubs access, production data connectors and CDC feeds, external email/Teams delivery, private production model endpoints, managed-key/WORM cloud storage, organizational review and production deployment. Local adapters are identified accurately and do not claim these integrations. Human pilot/review and production penetration/capacity assessments require the relevant organization and environment.

## Milestones

- `bf2ca20`: initial runnable application, contracts, persistence, authentication and deterministic execution.
- `c2faded`: governed runtime transports, explicit exception/unit semantics and durable recovery.
- `41376be`: complete local Studio workflows, product UI, scoped machine access and operational features.
- `e46b8fe`: mapped-port CSRF regression fix, patched runtime images, guarded image triage and browser/accessibility CI.
- Completion audit milestone: source/provenance, schema/trace correctness, genuine sample/proposal flows, workflow concurrency/recovery and expanded accessibility evidence. Detailed observed results and remaining external acceptance are in `completion-audit.md`.
- Scaffold completion milestone: full UI catalogue, recorded fixtures, strict Python, pinned Go tools, identity quotas, body limits and per-agent evaluation artifacts, verified against the complete local acceptance path.

Milestones through `dda3e95` are published to `tomriddlex9/kontxt` on `codex/context-studio`. The subsequent UI review, fixes and merge verification are recorded in [the UI delivery review](ui-improvement-plan.md). Production go-live and external organizational acceptance remain separate.
