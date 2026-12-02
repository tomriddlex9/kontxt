# Context Studio

Context Studio assembles approved policy rules and business data into versioned **Contexts**. The local application has a Next.js frontend, a Python Studio API, and a Go CEL runtime. Agents propose; people approve; rules produce outcomes.

Start with [the documentation index](docs/README.md), [the product overview](docs/product-overview.md), and [the coding-agent handoff](docs/agent-handoff.md). Coding agents must also read [AGENTS.md](AGENTS.md); [CLAUDE.md](CLAUDE.md) provides the same entrypoint for Claude-based tools.

## Source-platform extension

The accepted next release adds file uploads (CSV, XLSX, JSON/JSONL, Parquet), relational databases (PostgreSQL, MySQL, SQL Server), warehouses (Databricks, Snowflake, BigQuery), object storage (S3, Azure Blob/ADLS, GCS), and REST/OData sources. It connects source discovery to versioned Data Products and Context-specific semantic bindings, with hybrid live/snapshot serving, a Neo4j metadata projection, and an administrator-configured hosted embedding gateway.

See [the implementation plan](docs/implementation/source-bindings-plan.md), [source architecture](docs/architecture/source-data-products.md), [binding architecture](docs/architecture/semantic-bindings.md), and [live-provider verification matrix](docs/verification/live-connector-matrix.md). These are specifications, not claims that providers are connected. Current milestone evidence is tracked in [the delivery log](docs/implementation/delivery-log.md).

The first implemented slice is available at [Data → Sources](http://localhost:3000/data?tab=sources): register scoped source metadata, inspect its owner and verification state, and disable it. All 13 source families can be registered; uploading files, configuring credentials, discovery and source reads are still planned. New source metadata requires explicit organization/BU/domain membership, including for administrators; see the [connector runbook](docs/runbooks/connectors.md) for provisioning prerequisites.

Real provider accounts and approved test datasets must be supplied through secure configuration. Simulator checks do not satisfy the live-provider completion gate. No external accounts, warehouses or storage resources are provisioned automatically.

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
| `services/connectors`   | Reserved isolated connector boundary and instructions; execution is planned  |
| `packages/contracts`    | Canonical JSON Schemas, API protobuf definitions, generated models            |
| `packages/theme`        | Shared Helio theme tokens                                                     |
| `db`                    | Ordered PostgreSQL migrations and canonical synthetic seed fixtures           |
| `infra`                 | Local Compose stack and optional telemetry configuration                      |
| `tools`                 | Code generation, local keys/fixture exports, validation and development tools |
| `docs`                  | Product guides, architecture decisions, implementation status and runbooks    |

Read [the product architecture plan](docs/Helio%20Context%20Layer%20%E2%80%94%20Product,%20UX%20%26%20Architecture%20Plan.md), [the frontend guide](docs/FRONTEND_GUIDE_1.md), [the implementation plan](docs/implementation-plan.md), [the local architecture decisions](docs/architecture/decisions.md), and [the requirement completion audit](docs/completion-audit.md).

## Contracts and checks

Update `packages/contracts/schemas/models.schema.json` before changing a shared model. Run `pnpm codegen` to regenerate TypeScript, Zod, Python, Go, and frontend fixtures. Generated output is committed and checked for drift. API protocol definitions live under `packages/contracts/proto/contextstudio/v1`; protobuf generation uses the pinned Buf plugins through `pnpm codegen:rpc` (`make bootstrap-rpc` installs Buf).

```sh
make check       # codegen, web/Python lint/types/tests, Go lint/race, secret guard
make typecheck-studio # strict mypy across every Python application module
make lint-go     # pinned gofumpt check and golangci-lint
make format-go   # apply the pinned Go formatter
pnpm build       # production Next.js build
pnpm e2e         # Playwright against running local services
pnpm storybook   # component workshop
```

Browser tests use an installed macOS Chrome when available, or Playwright's bundled Chromium. On a fresh machine, install it with `pnpm --filter @context-studio/web exec playwright install chromium`. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to choose another isolated test executable.

The actual Go CEL test suite is the correctness gate. The old `nocel` subset must not certify application outcomes.

Python uses [mypy strict mode](https://mypy.readthedocs.io/en/stable/command_line.html#cmdoption-mypy-strict) for the complete application, with no excluded modules. Temporal payload tests exercise the SDK's real converter and workflow sandbox. The runtime's [tooling documentation](services/orchestrator/README.md) records the pinned Go formatter/linter and checksum-verified installation. `make bootstrap` installs these developer tools outside the production Go module.

`db/seed/lifecycle.json` supplies seven explicitly display-only lifecycle snapshots for component review. They are schema-checked and generated into frontend fixtures; they are never seeded as executable or approved business Contexts. Public recorded Manifest fixtures use an independent, disposable fixture signing key and retain exact source/seed/schema provenance. Check them with `uv run --project services/studio python tools/codegen/record-manifest-fixtures.py --check`; `--write` records a fresh public fixture key and signatures without reading runtime keys or `.env`. Fixture signatures convey no runtime authority.

After building images, run `node tools/dev/image-scan.mjs`. Its gate blocks fixable, untriaged HIGH/CRITICAL findings; [the image-scan runbook](tools/dev/IMAGE_SCAN.md) records retained vendor-unfixed Studio advisories and the exact reviewed source finding. These remain production release limitations.

## Running locally without containers

Keep Postgres, Valkey and Temporal in Compose, and run the application processes on the host. The native launchers load `.env` and resolve key, dataset and spool paths. Start each long-running command in its own terminal:

```sh
make migrate
make seed
make dev-api
```

In another terminal:

```sh
make dev-runtime
```

Start the durable worker in another terminal:

```sh
make dev-worker
```

Then run `make dev`. All fixture data is synthetic. `NEXT_PUBLIC_MOCKS=on` is reserved for explicit frontend development/testing; real service failures never silently produce fixture outcomes.

## Local scope

This repository targets local development. Cloud infrastructure, directory SSO, real Helio egress, production data connectors, and production model endpoints require a separate integration step. Development agents must be identified as deterministic adapters. See [implementation status](docs/implementation-status.md) for completed behavior and remaining work; do not infer production readiness from a populated screen.
