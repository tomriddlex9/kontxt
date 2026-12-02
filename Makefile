SHELL := /bin/sh
-include .env
export
export UV_CACHE_DIR := $(CURDIR)/.local/cache/uv
export GOCACHE := $(CURDIR)/.local/cache/go-build
export GOMODCACHE := $(CURDIR)/.local/cache/go-mod
COMPOSE := docker compose --env-file .env -f infra/docker-compose.yml
STUDIO := uv run --project services/studio --extra dev --frozen
.PHONY: doctor bootstrap keys codegen up down migrate seed dev dev-api dev-worker dev-runtime check lint-go format-go bootstrap-go-tools typecheck-studio test-go test-studio test-studio-postgres test-web e2e logs restore-check replay-manifests load-check bootstrap-rpc

doctor:
	node tools/dev/doctor.mjs
bootstrap: keys
	pnpm install --frozen-lockfile
	pnpm exec lefthook install
	uv sync --project services/studio --extra dev --frozen
	cd services/orchestrator && go mod download
	node tools/dev/go-check.mjs --install
keys:
	node tools/dev/setup.mjs
codegen:
	pnpm codegen
up: keys
	node tools/dev/sign-manifests.mjs
	node tools/dev/export-data.mjs
	$(COMPOSE) up -d --build
migrate:
	@DATABASE_URL="$(MIGRATION_DATABASE_URL)" $(STUDIO) python -m app.db migrate
seed: migrate
	@DATABASE_URL="$(MIGRATION_DATABASE_URL)" $(STUDIO) python -m app.seed
	node tools/dev/sign-manifests.mjs
dev:
	pnpm dev
dev-api:
	node tools/dev/service.mjs studio
dev-worker:
	node tools/dev/service.mjs worker
dev-runtime:
	node tools/dev/service.mjs orchestrator
down:
	$(COMPOSE) down
logs:
	$(COMPOSE) logs -f --tail=100
check:
	pnpm codegen:check
	node --experimental-strip-types --test packages/contracts/tests/constraints.test.mts
	cd packages/contracts/tests/go && go test ./...
	$(STUDIO) python tools/codegen/validate.py
	$(STUDIO) python tools/codegen/record-manifest-fixtures.py --check
	pnpm format:check
	pnpm --filter @context-studio/web format:check
	pnpm lint
	pnpm typecheck
	pnpm test
	$(STUDIO) ruff check services/studio
	$(MAKE) typecheck-studio
	$(STUDIO) pytest services/studio/tests
	$(MAKE) lint-go
	cd services/orchestrator && go test -race ./...
	python3 tools/check-secrets.py

test-go:
	cd services/orchestrator && go test -race ./...
test-studio:
	$(STUDIO) pytest services/studio/tests
test-studio-postgres:
	@STUDIO_TEST_POSTGRES_URL="$(MIGRATION_DATABASE_URL)" $(STUDIO) pytest services/studio/tests
typecheck-studio:
	cd services/studio && uv run --extra dev --frozen mypy
lint-go:
	node tools/dev/go-check.mjs
format-go:
	node tools/dev/go-check.mjs --format
bootstrap-go-tools:
	node tools/dev/go-check.mjs --install
test-web:
	pnpm test
e2e:
	pnpm e2e

restore-check:
	$(STUDIO) python tools/dev/restore-check.py

replay-manifests:
	$(STUDIO) python tools/dev/replay-manifests.py

load-check:
	$(STUDIO) python tools/dev/load-check.py

bootstrap-rpc:
	GOTOOLCHAIN=go1.27.4 GOBIN="$(CURDIR)/.local/bin" go install github.com/bufbuild/buf/cmd/buf@v1.75.0
	pnpm codegen:rpc
