SHELL := /bin/sh
-include .env
export
export UV_CACHE_DIR := $(CURDIR)/.local/cache/uv
export GOCACHE := $(CURDIR)/.local/cache/go-build
export GOMODCACHE := $(CURDIR)/.local/cache/go-mod
COMPOSE := docker compose --env-file .env -f infra/docker-compose.yml
STUDIO := uv run --project services/studio --extra dev
.PHONY: doctor bootstrap keys codegen up down migrate seed dev check test-go test-studio test-web e2e logs

doctor:
	node tools/dev/doctor.mjs
bootstrap: keys
	pnpm install --frozen-lockfile
	uv sync --project services/studio --extra dev
	cd services/orchestrator && go mod download
keys:
	node tools/dev/setup.mjs
codegen:
	pnpm codegen
up: keys
	node tools/dev/sign-manifests.mjs
	node tools/dev/export-data.mjs
	$(COMPOSE) up -d --build
migrate:
	DATABASE_URL="$(MIGRATION_DATABASE_URL)" $(STUDIO) python -m app.db migrate
seed: migrate
	DATABASE_URL="$(MIGRATION_DATABASE_URL)" $(STUDIO) python -m app.seed
	node tools/dev/sign-manifests.mjs
dev:
	pnpm dev
down:
	$(COMPOSE) down
logs:
	$(COMPOSE) logs -f --tail=100
check:
	pnpm codegen:check
	$(STUDIO) python tools/codegen/validate.py
	pnpm lint
	pnpm typecheck
	pnpm test
	$(STUDIO) ruff check services/studio
	$(STUDIO) pytest services/studio/tests
	cd services/orchestrator && go test -race ./...
	python3 tools/check-secrets.py

test-go:
	cd services/orchestrator && go test -race ./...
test-studio:
	$(STUDIO) pytest services/studio/tests
test-web:
	pnpm test
e2e:
	pnpm e2e
