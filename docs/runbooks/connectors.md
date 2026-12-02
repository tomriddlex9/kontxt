# Source connector operations

Status: target runbook for the accepted connector architecture. Source metadata registration is the first implementation slice; adapter operations, upload processing, credential storage and live verification must be confirmed in the [delivery log](../implementation/delivery-log.md) before these procedures are operational. Do not infer support from a source-kind dropdown or generated model.

## Before enabling a connection

For the first metadata-only slice, a user must have an explicit per-domain source membership in `studio_source_membership`. Existing users/domains receive a one-time `org_local` / `bu_default` migration backfill. Newly seeded demo users receive initial grants; reseeding must never restore revoked or deleted memberships. A newly created v1-admin user has no source scopes until separately provisioned, and there is no BU membership admin UI yet. Do not tell users that domain role assignment alone grants source registration. Membership provisioning remains a trusted administrative prerequisite; no supported self-service grant command is claimed here.

Registration accepts safe HTTPS metadata and cannot store credentials: credential-bearing URL/query/fragment/control characters are rejected and `secretReference` is explicitly unavailable (HTTP 501). Metadata is immutable except idempotent disable. A registration success does not run any network operation.

1. Confirm the supplied account owner, environment, approved dataset/object/API scope and cost/rate budget. Use approved synthetic acceptance records or an explicitly authorized dataset. Do not provision cloud resources or write to source systems.
2. Confirm current organization/BU/domain rights and required sharing consent. Operating a connection does not grant record access. Apply source-native least privilege and an application endpoint/asset allowlist.
3. Configure credentials through the implemented encrypted secret-reference mechanism. Never paste secrets into Markdown, browser local storage, logs, job payloads, command arguments or screenshots. If no secret-store adapter exists, keep the connection unconfigured.
4. Verify TLS, destination policy, timeouts, pagination/row/query limits, warehouse/project costs and environment separation. Check whether each advertised capability is actually implemented.
5. Run a connection test, authorized discovery, schema/profile review and approved read acceptance as separate operations. Keep safe control evidence and update the [live matrix](../verification/live-connector-matrix.md). A successful test alone does not certify a DP or prove runtime authorization.

## Upload and product activation

The planned upload path is authenticated and streaming, with a default 50 MiB file limit and bounded expansion/rows/columns. The existing ordinary JSON limit remains 2 MB. Select sheet/table/range/header, native/logical types, date conventions and identity/grain explicitly. Check identifiers with leading zeroes, null/blank/zero/false distinctions, decimals and duplicate keys. Values-only XLSX is supported by design; reject executable/external content and unresolved formulas.

Finalize an immutable private artifact, validate its profile and reviewed field mapping, then activate a complete snapshot atomically. A partially parsed or partially downloaded artifact cannot become active. Do not expose invalid cell contents through errors. Preserve immutable artifact/snapshot identifiers and safe aggregate diagnostics.

## Refresh and schema drift

An approved refresh policy defines schedule, compatible changes, maximum staleness, resource limits and activation checks. A compatible data-only refresh creates a new snapshot under the same contract. Changes to types, units, keys/grain, relationships, meaning, normalization or read plan require a new version and Context dependency review.

When refresh fails, keep the last valid snapshot only while its staleness policy allows. Distinguish forbidden, unavailable, timeout, schema mismatch, empty response and missing facts. A pinned contract does not make a removed upstream field readable. Restore a compatible approved view/adapter or publish a reviewed replacement; never rewrite the old pin.

## Failure and recovery

| Symptom | Safe action |
| --- | --- |
| Unconfigured or capability unavailable | Configure the actual approved adapter/secret reference; do not enable fixtures or report a successful test. |
| Expired/revoked credentials | Rotate the secret reference through the approved path; recheck current grants and test with bounded reads. Do not log old credentials. |
| Timeout/rate/cost refusal | Inspect safe job IDs/error class and provider status; respect retry/cost limits, retry idempotently or cancel. Avoid unbounded retries. |
| Pagination loops/partial results | Fail the operation; preserve completeness state. Do not activate a snapshot or compute aggregates from a truncated collection. |
| Schema/type/grain mismatch | Quarantine the new observation, report masked diagnostics and route to the product owner. Existing valid evidence remains immutable. |
| Worker restart | Resume by accepted job/outbox identifier. Idempotency must prevent duplicate artifacts, activation and audit. Do not recreate an approval. |
| Scope revoked during work | Recheck current authorization at the activity/read boundary and refuse further access. Cancellation alone is not an authorization mechanism. |

Disabling metadata must prevent new use according to the implemented policy and clearly communicate dependent impact. It does not delete historical packages. Runtime failures produce new explicit evidence; old saved runs are never recomputed.

## Retention and observability

The target source-artifact default is 30 days after becoming unreferenced. Before deletion, transactionally recheck active snapshots, required dependencies and protected evidence. Existing saved-run retention defaults to 90 days with missing-fact/subscription/unresolved-feedback protections. Keep immutable definitions, approvals and audit.

Log trace/request/job/source/DP identifiers, operation/status, duration, safe error class, revision and aggregate counts only. Metrics distinguish source availability, expected missing facts, authorization denial, queue lag, refresh lag and snapshot staleness. Never log source rows, employee identifiers/values, tokens, secrets, prompts or full packages. Liveness is process availability; readiness must reflect real dependencies.

## Commands and evidence

Existing application startup/recovery commands are in [local development](local-development.md). Connector conformance and opt-in live-verification commands are planned and must be documented after implementation; there is currently no claim that `make verify-connectors-live` is available. Run only actual checked-in entrypoints. Record adapter/code revision, environment class, approved fixture reference, operation/check result and safe evidence link in the matrix, without credentials or raw records.
