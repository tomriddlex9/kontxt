# Local development and recovery

## Startup

Run `make doctor`, `make bootstrap`, then `make up`. The key setup command preserves existing keys and `.env` values. Migrations run before Studio starts. Use `docker compose --env-file .env -f infra/docker-compose.yml ps` and `make logs` to inspect startup.

On a port conflict, stop only the conflicting Context Studio service or set an explicit alternative host mapping. Do not stop unrelated projects or remove volumes automatically.

Browser mutation origins are checked against the actual direct Host, so changing `WEB_PORT` is supported. Behind a TLS proxy, configure `APP_ORIGIN` to the exact public HTTPS origin; it also controls Secure cookies. Forwarded authority headers do not grant trust. Leave it blank for direct local access.

## Dependency or schema failure

`pnpm install --frozen-lockfile`, `uv sync --project services/studio --extra dev --frozen`, and `go mod download` reproduce locked application dependencies. Run `pnpm codegen:check` before debugging consumer type failures. Fix canonical schemas or seed data, regenerate, and rerun validation.

A migration checksum mismatch means an applied file was edited. Restore its original content and add a new numbered migration. Never bypass the checksum or recreate the database to hide a migration problem.

## Missing or incorrect outcomes

Inspect the stored Context package, rule results, source freshness, missing owner, Context version, and trace ID. Check that the expected Manifest was signed and loaded. Do not modify a Live Manifest in place. Fix a working copy, rerun examples, gather scoped approvals, and publish a new version.

If a source fails, preserve explicit missing/error behavior. Never supply a guessed fact or silently enable mock mode.

## Database backup and restore

Back up the local database without printing credentials:

```sh
docker compose --env-file .env -f infra/docker-compose.yml exec -T postgres pg_dump -U studio -Fc context_studio > .local/context-studio.dump
```

Restore into a separate disposable database first and validate login, Context versions, audit chain, and saved runs. Restore into the active database only after an explicit decision to replace its contents. `make down` preserves volumes; avoid `down -v` unless deliberately discarding local data.

## Key and session recovery

Keep private keys and the filled `.env` out of Git. Replacing a Manifest verification key without re-signing preserved artifacts makes those artifacts unverifiable. Access-key rotation invalidates existing runtime claims; browser sessions can obtain fresh claims after authentication. Admin password resets revoke the user's sessions.

## Logs

Search by safe trace/request/run identifiers. Do not paste filled `.env`, cookies, employee records, questions, or full packages into logs or tickets. Restrict diagnostic output to the minimum fields needed to reproduce the issue.

## Workers and durable recovery

When running native application services, also start `uv run --project services/studio python -m app.workers.temporal` with the same `.env`. Accepted work remains queued in PostgreSQL while Temporal or its worker is unavailable. Restart the worker and inspect job progress; do not create replacement approvals or reapply proposals merely because a request disconnected.

The convenience commands `make dev-api`, `make dev-worker`, and `make dev-runtime` load `.env` and resolve local key/data paths before starting their process. Run them in separate terminals; `make dev` starts the web app.

For an offline-worker drill, stop only this project's worker, run `uv run --project services/studio python tools/dev/workflow-check.py queue`, restart the worker, then run the same command with `verify`. This creates an explicitly confirmed synthetic draft and verifies actual test evidence after recovery; it does not approve or publish that draft.

Keep `RUN_SPOOL_KEY` together with backups of the runtime spool. Changing or losing this key makes its encrypted pending runs, published Manifests, client grants and tombstones unreadable; the runtime fails closed. Compose persists these in its `run-spool` volume. Back up that volume and the local keys privately alongside the database.

When upgrading an older runtime that held dynamic publications only in memory, start the new runtime and run `make replay-manifests` once. This sends the original signed artifacts stored in Studio; it never recompiles or re-signs an existing version. Retired artifacts are excluded and the runtime's tombstones take precedence.

Run `make restore-check` to create a disposable restore database, verify credentials, audit hashes and saved package identities, then remove only that temporary database. The active database is never replaced. Run `uv run --project services/studio python tools/dev/load-check.py` for a bounded synthetic latency check; request count and concurrency have explicit limits.

`make test-studio-postgres` runs the Studio suite including the two real PostgreSQL event-loop contention regressions. Those tests create and drop UUID schemas in the configured local database and briefly hold its audit advisory lock; run them outside a concurrent acceptance/load test. The default suite skips those two cases when no explicit test database URL is configured. CI provisions an isolated PostgreSQL service and runs them.

`tools/dev/output-check.py` governs, tests and publishes three labelled synthetic Contexts for value, classification and checklist results. It writes only control identifiers to `.local/output-check.json`. The signed handoff helper `node tools/dev/prepare-suggested.mjs` creates a fresh unreviewed Suggested Context and restores the prior agent/egress settings afterwards. For browser acceptance, pass the reported Context ID as `E2E_SUGGESTED_CONTEXT_ID`.

For a coordinated retirement outage drill, first run the output check and stop only this project's local Go runtime. Run `uv run --project services/studio python tools/dev/retirement-check.py queue`, restart Go, then run the same command with `verify`. The helper accepts only its recorded labelled synthetic value Context. Verification polls Temporal and stored metadata, checks retirement-specific execution denial and exactly-once audit, and never retries the retirement API. Keep other runtime browser/load probes stopped during the drill. The control file prevents accidental duplicate queueing.

## Source failures, event lag and rollback

A missing fact is a recorded outcome with an owner. A connector timeout/error is a separate failure. Follow the trace and source status, repair the source, then run a new answer; resolve an exception only with newer evidence for the same employee and Context. The saved historical package remains unchanged.

Quarantined signed events do not advance reconciliation cursors. Inspect the safe rejection reason, fix the source payload or version order, and replay the signed event. Never rewrite a Live Context's pins to make an event apply. An unconfigured snapshot endpoint has no freshness guarantee; inactivity alone is not evidence of transport lag.

To roll back behavior, create a new working version using the desired earlier rules, rerun coverage, obtain the required scoped approvals and publish it. Do not overwrite an old Manifest or delete its recorded runs. Retirement writes a persistent tombstone and must not be used as a temporary cache eviction.

## Retention and local alerts

The worker runs a daily saved-run retention job, defaulting to 90 days (`RUN_RETENTION_DAYS`, 1–3650). Active missing-fact evidence, subscriptions and unresolved feedback protect referenced runs. Deletions append aggregate audit evidence; audit records and approved versions are preserved. Set an appropriate retention policy before connecting real data.

Operational checks run every five minutes and deduplicate Inbox alerts per hour. They use recorded live runs for Can't decide rate and p95, distinguish connector failure from expected missing data, check retired pinned policies, and measure verified event delivery lag from signed timestamps. Local Inbox delivery is the configured channel; external notification delivery is deferred.

## Request quotas and body limits

Studio business APIs and `/v1/auth/me`, and Go REST/RPC/MCP, use verified human subjects for their process-local quotas. Defaults are 100 requests/second with burst 200; set `HUMAN_RATE_LIMIT_PER_SECOND` (1..1000) and `HUMAN_RATE_BURST` (1..2000) in `.env` before restarting. Sessions, token refresh and Preview do not create a fresh actor quota. Authenticated logout/password change remain available for security recovery. Failed login has its separate credential-attempt throttle.

Go machine calls and direct Studio machine history use current registered client limits; rotating credentials does not replenish Studio's bucket. A rate refusal is 429 (RPC resource exhausted); Studio includes Retry-After. Stores are bounded to 10,000 hashed identity entries with idle reclamation, and fail closed at capacity. Multiple production replicas require shared enforcement; local process scope is deliberate. Internal worker callbacks use their separate service authority.

Studio measures actual incoming bytes before JSON parsing, including chunked or headerless bodies, and caps them at 2 MB. Signed egress and token exchange retain their smaller endpoint limits. Declared-length and streamed-size refusals include the usual correlation/security headers without logging request content.
