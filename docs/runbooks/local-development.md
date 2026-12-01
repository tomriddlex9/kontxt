# Local development and recovery

## Startup

Run `make doctor`, `make bootstrap`, then `make up`. The key setup command preserves existing keys and `.env` values. Migrations run before Studio starts. Use `docker compose --env-file .env -f infra/docker-compose.yml ps` and `make logs` to inspect startup.

On a port conflict, stop only the conflicting Context Studio service or set an explicit alternative host mapping. Do not stop unrelated projects or remove volumes automatically.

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
