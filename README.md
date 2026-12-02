# Context Studio

Context Studio assembles approved policy rules and business data into versioned **Contexts**. The local application has a Next.js frontend, a Python Studio API, and a Go CEL runtime. Agents propose; people approve; rules produce outcomes.

## Local setup

Prerequisites: Node 22+, pnpm 10.15, Python 3.12 through uv, Go 1.27.4+, and Docker Compose. Run `make doctor` to check your tools. Docker Desktop or OrbStack must be running.

```sh
make keys       # creates untracked .env and Ed25519 keys; preserves existing values
make bootstrap  # installs locked JavaScript, Python, and Go dependencies
make up         # builds and starts local services, migrations, and seeds
```

Open [Context Studio](http://localhost:3000). Log in as `admin@context.local` with the `SEED_ADMIN_PASSWORD` value in the generated `.env`. The same explicitly configured local seed password is used for `owner@context.local`, `reviewer@context.local`, `data@context.local`, `priya@context.local`, `rahul@context.local`, `arjun@context.local`, and `meera@context.local`. These synthetic accounts are for local development only. Users created through Admin must change their temporary password.

To run the web application on the host instead of its container:

```sh
docker compose --env-file .env -f infra/docker-compose.yml stop web
make dev
```

`make down` stops the stack without deleting data. `make logs` follows service logs. `make migrate` and `make seed` apply migrations and add any missing synthetic seed objects without resetting user work. Signing keys and configuration live under ignored `.local/` and `.env` paths; never commit them.

## Structure and boundaries

| Directory               | Responsibility                                                                |
| ----------------------- | ----------------------------------------------------------------------------- |
| `apps/web`              | Authenticated Next.js application and same-origin backend-for-frontend        |
| `services/studio`       | Users, sessions, Context versions, Assembly, governance, catalog, ingestion   |
| `services/orchestrator` | Signed Manifest loading, data gateway, CEL evaluation, Context packages, MCP  |
| `packages/contracts`    | Canonical JSON Schemas, API protobuf definitions, generated models            |
| `packages/theme`        | Shared Helio theme tokens                                                     |
| `db`                    | Ordered PostgreSQL migrations and canonical synthetic seed fixtures           |
| `infra`                 | Local Compose stack and optional telemetry configuration                      |
| `tools`                 | Code generation, local keys/fixture exports, validation and development tools |
| `docs`                  | Product guides, architecture decisions, implementation status and runbooks    |

Read [the product architecture plan](docs/Helio%20Context%20Layer%20%E2%80%94%20Product,%20UX%20%26%20Architecture%20Plan.md), [the frontend guide](docs/FRONTEND_GUIDE_1.md), and [the local architecture decisions](docs/architecture/decisions.md).

## Contracts and checks

Update `packages/contracts/schemas/models.schema.json` before changing a shared model. Run `pnpm codegen` to regenerate TypeScript, Zod, Python, Go, and frontend fixtures. Generated output is committed and checked for drift. API protocol definitions live under `packages/contracts/proto/contextstudio/v1`; protobuf generation uses the pinned Buf plugins through `pnpm codegen:rpc` (`make bootstrap-rpc` installs Buf).

```sh
make check       # schema/codegen, web lint/types/tests, Python lint/tests, Go race tests, secret guard
pnpm build       # production Next.js build
pnpm e2e         # Playwright against running local services
pnpm storybook   # component workshop
```

Browser tests use an installed macOS Chrome when available, or Playwright's bundled Chromium. On a fresh machine, install it with `pnpm --filter @context-studio/web exec playwright install chromium`. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to choose another isolated test executable.

The actual Go CEL test suite is the correctness gate. The old `nocel` subset must not certify application outcomes.

After building images, run `node tools/dev/image-scan.mjs`. Its gate blocks fixable, untriaged HIGH/CRITICAL findings; [the image-scan runbook](tools/dev/IMAGE_SCAN.md) records retained vendor-unfixed Studio advisories and the exact reviewed source finding. These remain production release limitations.

## Running locally without containers

Keep Postgres, Valkey and Temporal in Compose, and run the application processes on the host. Export the generated `.env` before starting native services:

```sh
set -a
. ./.env
set +a
make migrate
make seed
uv run --project services/studio uvicorn app.main:app --port 18000 --no-access-log
```

In another terminal with the same environment:

```sh
export MANIFEST_DIR="$PWD/.local/manifests" DATA_DIR="$PWD/.local/data" ADDR=:18080
cd services/orchestrator
go run ./cmd/orchestrator
```

Start the durable worker in another terminal with the same environment:

```sh
uv run --project services/studio python -m app.workers.temporal
```

Then run `make dev`. All fixture data is synthetic. `NEXT_PUBLIC_MOCKS=on` is reserved for explicit frontend development/testing; real service failures never silently produce fixture outcomes.

## Local scope

This repository targets local development. Cloud infrastructure, directory SSO, real Helio egress, production data connectors, and production model endpoints require a separate integration step. Development agents must be identified as deterministic adapters. See [implementation status](docs/implementation-status.md) for completed behavior and remaining work; do not infer production readiness from a populated screen.
