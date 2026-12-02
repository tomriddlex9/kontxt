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
- All 17 Storybook checks (16 axe and keyboard mapping), 42 frontend unit tests, lint, type checking and the production build passed. The ten-scenario standalone production suite passed, including CSP and machine lifecycle checks.
- Go race/vet checks, 64+ golden cases, exception precedence, joins/chains, generic outputs, signatures, all runtime transports and failure/restart paths passed on Go 1.27.4.
- PostgreSQL anonymous/domain RLS, published-content protection and audit-delete protection passed against the restricted role.
- All three application images built and real-service login/four outcomes passed against the built containers at the first delivery milestone; the final images will be rebuilt after the remaining additions.
- A disposable database restore preserved credentials, version records, exact saved-run identities and all 1,319 audit hashes in the final checked backup.
- A bounded 600-request check at eighteen concurrent requests measured structured p95 166 ms and Ask p95 171 ms, with all four outcomes stable. This is a local synthetic measurement, not a production capacity claim.
- Node production dependencies, Python dependencies, and the final Go 1.27.4 / CEL 0.30.0 scan reported zero known dependency vulnerabilities. Container scans are tracked separately below.

## Final local features and verification

- Scoped app/agent client credentials, immutable grant history, current-grant revocation and per-client rate limits are implemented. Real REST/MCP calls, cross-person/context denial, secret rotation and disable passed in the production browser suite.
- Temporal test execution pins queued artifact fingerprints, persists actual evidence, streams/polls progress and survives worker recovery. A test accepted with the worker stopped completed 7/7 actual examples after restart.
- Field-tag PII masking and checked-CEL output restrictions, deduplicated operational Inbox alerts, and bounded run retention with active evidence protection are implemented.
- Actual signed synthetic handoff intake passed idempotency, Suggested Context creation and all nine Temporal proposal adapters, with no automatic approval or publication.
- Combined codegen/contract/frontend/Python/Go race/secret checks passed; the final Studio suite has 40 tests.
- Final hardened images built and started successfully. Real-service container authentication/four outcomes/saved packages, Linux worker startup, and mapped-port browser sign-in/Ask passed. Production CSP/nonces/navigation passed against the final web container. Dynamic publications remained discoverable after a runtime restart without replay.
- Image scans: Web and Go have zero HIGH/CRITICAL findings. Studio retains 53 vendor-unfixed OS occurrences and one narrowly reviewed noncompiled source finding; there are zero fixable untriaged findings. This is a local patch-availability gate, not a clean production security claim. See `tools/dev/IMAGE_SCAN.md` for exact evidence and deployment limitations.
- CI now runs source/image scans, isolated container browser acceptance (including machine lifecycle and CSP), and component accessibility checks. Remote CI has not run because GitHub publication remains pending.

## Explicitly deferred by approved scope

Cloud infrastructure, directory SSO, real Helio/Event Hubs access, production data connectors and CDC feeds, external email/Teams delivery, private production model endpoints, managed-key/WORM cloud storage, organizational review and production deployment. Local adapters are identified accurately and do not claim these integrations. Human pilot/review and production penetration/capacity assessments require the relevant organization and environment.

## Milestones

- `bf2ca20`: initial runnable application, contracts, persistence, authentication and deterministic execution.
- `c2faded`: governed runtime transports, explicit exception/unit semantics and durable recovery.
- `41376be`: complete local Studio workflows, product UI, scoped machine access and operational features.
- Final hardening: mapped-port CSRF regression fix, patched runtime images, guarded image triage and browser/accessibility CI.

Milestones are committed locally on `codex/context-studio`. GitHub publication is pending explicit approval of the destination requested after the automatic approval review blocked the first push.
