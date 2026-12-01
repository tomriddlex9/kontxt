# Implementation status

This checklist records implemented local behavior and outstanding acceptance work. It is not a production-readiness claim.

## Milestone 1: contracts, workspace and runnable application

- Shared schema-first TypeScript/Zod/Python/Go generation and canonical synthetic fixtures.
- pnpm/Turbo workspace, uv/Go lockfiles, root developer commands, CI, container builds and local keys.
- Application email/password login, seeded/admin-created users, domain roles, revocable sessions, temporary password change, same-origin BFF.
- PostgreSQL versioned migrations, restricted application role, domain RLS, published-version protection, append-only serialized audit.
- Context vocabulary/routes, shell, catalog/detail, persisted Assembly, access/approval commands, knowledge/data/inbox/history/settings/admin interfaces.
- Real signed Go CEL execution; Ask, exact saved packages, explicit missing facts, trace/citations, MCP.
- Four real-service employee outcomes and PostgreSQL isolation/immutability checks pass.
- Full `make check` passes: codegen/fixtures, frontend lint/typecheck/11 tests, Python lint/11 tests, Go race tests, and secret guard.
- Real browser tests pass for four outcomes, saved-run refresh and unknown-run 404; three Storybook axe checks pass.
- All three application Docker images build successfully.

## In verification

- Complete browser acceptance, including approval and publication of a working copy.
- All component stories, keyboard/mobile/error states and axe checks.
- Built containers start successfully with nonroot key access; real-service login and four outcomes pass against the container APIs.
- Chains, selected-record joins, and value/classification/checklist runtime outputs have unit coverage; full UI integration is being extended.

## Remaining local implementation

- Durable Temporal dispatch/workflows and live reconnectable progress streams (current development proposals persist synchronously).
- Full boundary/missing/false synthetic test datasets and strict publish coverage through the real runtime.
- Embedded policy evaluation, separate test data sources, durable runtime result delivery, complete operational telemetry.
- Expand noneligibility Assembly compilation and create/template flows beyond the initial HR templates.
- Restore/load/failure/accessibility acceptance and operational runbooks verified against the final implementation.

## Explicitly deferred by initial scope

Cloud infrastructure, directory SSO, real Helio/Event Hubs access, real production data connectors, external notifications, private production model endpoints, customer-managed snapshot encryption, and organizational production signoffs. Implemented local adapters do not claim to be these integrations.
