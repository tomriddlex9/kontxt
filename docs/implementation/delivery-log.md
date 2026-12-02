# Delivery and verification log

This is a safe engineering record, not copied chat or application logs. Record only revision, scope, observed check results and limitations. Never include credentials, raw questions/prompts, employee values, complete packages or private account details. Historical checks establish their own revision only.

## Baseline: main `69ee892`

Baseline merged through [PR #1](https://github.com/tomriddlex9/kontxt/pull/1). The prior [completion audit](../completion-audit.md), [implementation status](../implementation-status.md), [UI review](../ui-improvement-plan.md) and [requirements audit](../../services/orchestrator/REQUIREMENTS_AUDIT.md) provide more detail. Earlier counts in those documents describe earlier revisions and are preserved.

| Evidence | Recorded result and limits |
| --- | --- |
| Main CI [46824289750](https://github.com/tomriddlex9/kontxt/actions/runs/46824289750) | Passed for the merged baseline; not a v2 connector release result. |
| Main CodeQL [46824289737](https://github.com/tomriddlex9/kontxt/actions/runs/46824289737) | Passed; no open main alerts were observed during the baseline review. This is historical, not a current rescan. |
| Storybook CI [46818479549](https://github.com/tomriddlex9/kontxt/actions/runs/46818479549) | Five jobs passed after the concurrent accessibility-check fix at `dda3e95`. |
| Final feature CI [46823166142](https://github.com/tomriddlex9/kontxt/actions/runs/46823166142), push CI [46823162110](https://github.com/tomriddlex9/kontxt/actions/runs/46823162110), CodeQL [46823166161](https://github.com/tomriddlex9/kontxt/actions/runs/46823166161) | Recorded passed for the final feature branch, ending at `71c2796`. |
| Frontend / Studio / browser | Recorded baseline: 85 frontend tests, 137 Studio tests, 21 production E2E tests, 150 unique Storybook states. These are not counts of tests executed by this documentation milestone. |
| Python type checking | Recorded baseline: strict mypy over 73 modules. |
| Image review | [Image scan review](../../tools/dev/IMAGE_SCAN.md) documents Studio vendor OS advisories and a reviewed noncompiled-source finding. It does not establish an advisory-free production image. |

The baseline uses synthetic local sources and deliberately unconfigured external integrations. Registration, lexical matching, agent proposals and Storybook fixtures are not proof of real provider connectivity, hosted semantic retrieval or Neo4j projection.

## Current source/binding work

| Milestone | State | Evidence / next gate |
| --- | --- | --- |
| M1 documentation | All 13 new index/overview/specification/plan/handoff/runbook/reference documents authored and cross-linked. | Relative Markdown file-link audit passed across 14 new/architecture files; `git diff --check` passed on the working tree. First-slice implementation verification remains separate. |
| M1 source metadata/contracts/UI | **Implemented and verified in the working tree.** | Source scopes and metadata registry only; final 170 Studio tests, 107 frontend tests and 22 production E2E tests passed, with Go/contract/type/lint checks below. No source execution is implied. |
| M2 connector execution | Planned. | Isolated service scaffold is not proof of real credentials, discovery or runtime reads. |
| M3–M8 broader release | Planned. | See [task plan](source-bindings-plan.md) and [live matrix](../verification/live-connector-matrix.md). All live-provider gates remain pending until evidenced. |

The M1 documentation records PostgreSQL pgvector as the selected metadata vector store, the hosted gateway as embedding producer and Neo4j as relationship projection. All three remain planned/unconfigured for this slice. It also records the explicit source-membership provisioning prerequisite, one-time local scope backfill, immutable source metadata except disable, restricted HTTPS metadata and unavailable secret storage. These are implementation boundaries, not live checks.

### M1 working-tree verification checkpoint

The integration owner reported these results for the current uncommitted working tree based on `69ee892`. They establish the completed **M1 metadata-only foundation**, not the broader source/binding release or a new main-branch CI result. Subsequent changes may require relevant checks to run again.

| Check | Actual recorded result |
| --- | --- |
| Source SQLite tests | Initially 20 passed; final source suite **22 passed**, including encoded controls and credential-bearing URLs in metadata fields. SQLite does not establish PostgreSQL RLS/trigger behavior. |
| `uv run --no-sync --project services/studio pytest services/studio/tests -q` | Initial run: 155 passed, 2 skipped without the explicit PostgreSQL test URL. Subsequent PostgreSQL-enabled run: 168 passed. Final run: **170 passed, zero skipped**, using a private environment wrapper with `STUDIO_TEST_POSTGRES_URL` drawn from `MIGRATION_DATABASE_URL`. No connection value is recorded here. |
| Dedicated PostgreSQL verification | 11 new source migration/RLS tests and 2 existing real-PostgreSQL concurrency tests passed (13 total; one existing warning). Included temporary-table shadowing, current owner eligibility and migrations 007/008. These tests are included in the PostgreSQL-enabled full Studio runs. |
| `uv run --no-sync --project services/studio ruff check services/studio` | Passed. |
| `uv run --no-sync --project services/studio mypy --config-file services/studio/pyproject.toml --cache-dir .local/cache/mypy services/studio/app` | Passed over 75 modules. |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck` | Passed. |
| Frontend suite | Initial agent suite: 106 passed; final suite: **107 passed across 24 files**. The new source/BFF/trace subset contains 46 tests. These are working-tree results, not the baseline count. |
| Go runtime | Full suite with real CEL and race detection passed; Go lint reported zero issues. |
| Contract compatibility | Canonical/Pydantic validation passed; 9 Node contract tests passed; generated-contract check and official-record fixture check passed. |
| Local database upgrade | Migrations `007_source_registry.sql` and `008_source_registry_hardening.sql` applied to the local development database. All 64 existing Context-version document/assembly/Manifest fingerprints matched before and after. |
| Production Docker | Final web, Studio and worker images rebuilt with migration 008 and frozen application code. Web/API on local ports 3000/18000 reported healthy. Full browser acceptance still requires its separate result. |
| Source browser and accessibility | Real registration/detail/persisted-disable flow and modal/page accessibility checks passed three repeated runs. Eleven Source Storybook accessibility checks passed; Storybook build passed. Desktop 1280 and mobile 390 layouts were reviewed. |
| CI wiring | Source browser spec added to production CI; fresh CI provisions a restricted `NOLOGIN studio_app` role. Workflow YAML parsed successfully. This is local configuration validation, not a new remote CI pass. |
| Final production E2E | **22 passed, zero failures/skips** in 1.6 minutes on the final image. Covered fresh signed Suggested handoff through all six Assembly steps, scoped approvals, publication and machine flow; four HR outcomes; source registration/not-run status/persisted disable and cleanup; WCAG including Sources; and both phone viewport checks after the Runs fix. |

Migration 008 is intentionally separate: 007 had already been applied and checksummed. The hardening puts `pg_temp` explicitly last in the SECURITY DEFINER search path and rechecks current owner eligibility in the INSERT policy. Duplicate legacy domain entries are deduplicated during membership backfill/seeding. Existing published artifacts were preserved.

The Python commands used the existing environment with `--no-sync` because a fresh sandboxed dependency build could not resolve PyPI for Hatchling. That environmental failure is not a successful fresh dependency install; the production Docker build subsequently succeeded.

Initial browser accessibility review flagged selected-source contrast while a transient toast was animating. Waiting for the settled page resolved the check without a theme/token waiver; the modal, page and repeated source-flow accessibility checks subsequently passed.

The first full final-production E2E run returned **20 passed, 2 failed**. Source flows, HR/template Assembly, machine flows, CSP and principal-page WCAG checks passed. The failures exposed a long Context option expanding the existing Runs page's native select to 427 px in a 375 px viewport. The targeted select-width fix is complete; the final web image was rebuilt and is running, and lint/type/format checks passed. The final full 22-test rerun with a fresh signed Suggested handoff passed with zero failures/skips. This closes M1's local verification; M2's connector/credential/job boundary is next. All source-provider, hosted-embedding and graph live gates remain unverified, and M2–M8 remain planned.

## Maintaining this log

Append a milestone entry after actual verification with its tested revision or explicitly identified working tree, exact commands, results and known skips/failures. Link safe public CI or reviewed local evidence references; do not copy raw logs. If checks fail, preserve the failure and subsequent fix rather than replacing it with a pass. An external-account blocker belongs in the live matrix with a named role or safe owner reference, never a secret.

Do not infer organizational design approval, production deployment, real Helio interoperability or a provider pass from these records. Those require their own evidence and authorized review.
