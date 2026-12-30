.DEFAULT_GOAL := help
.PHONY: help install dev-api dev-mcp dev-web dev-www ui-add format lint typecheck test check build clean up up-mcp up-web down logs ps

help: ## List the available targets
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F ':.*## ' '{printf "%-10s %s\n", $$1, $$2}'

install: ## Install the dependencies of every workspace
	bun install --frozen-lockfile
	uv sync --locked
	go mod download

.PHONY: bench
bench: ## Benchmark SQLite syncs (BENCH_ZIP reuses a local archive)
	go run ./apps/api/cmd/bench

dev-api: ## Run the API locally
	go run ./apps/api/cmd/api

dev-mcp: ## Run the MCP server locally with reload
	bun run --cwd apps/mcp dev

dev-web: ## Run the web platform locally with reload
	bun run --cwd apps/web dev

dev-www: ## Run the landing page locally with reload
	bun run --cwd apps/www dev

# The names after "ui-add" are components, not targets.
ifeq (ui-add,$(firstword $(MAKECMDGOALS)))
UI_COMPONENTS := $(wordlist 2,$(words $(MAKECMDGOALS)),$(MAKECMDGOALS))
$(eval .PHONY: $(UI_COMPONENTS))
$(eval $(UI_COMPONENTS):;@:)
endif

ui-add: ## Add shadcn/ui components to packages/ui: make ui-add button input
	@bun run --cwd packages/ui add $(UI_COMPONENTS)

format: ## Format every language
	bun run format
	uv run ruff format
	gofmt -w apps/api sdks/go

lint: ## Check formatting and lint every language
	bun run format:check
	bun run lint
	uv run ruff format --check
	uv run ruff check
	@test -z "$$(gofmt -l apps/api sdks/go)" || { gofmt -l apps/api sdks/go; exit 1; }
	go vet ./... ./sdks/go/...

typecheck: ## Type-check TypeScript and Python
	bun run typecheck
	uv run mypy

test: ## Run every test suite
	go test -race ./... ./sdks/go/...
	bun run test
	uv run pytest

check: lint typecheck test build ## Run lint, type checks, tests and build

build: ## Build the API binary, the TypeScript packages and the websites
	CGO_ENABLED=0 go build -trimpath -o bin/api ./apps/api/cmd/api
	bun run build

clean: ## Remove build output and tool caches
	rm -rf bin dist apps/mcp/dist apps/web/.next apps/www/.next sdks/typescript/dist .pytest_cache .mypy_cache .ruff_cache

up: ## Production: build and start the services enabled in .env
	docker compose up --build --wait

up-mcp: ## Production: same as "up", always including the MCP server
	docker compose --profile mcp up --build --wait

up-web: ## Production: same as "up", always including the web platform
	docker compose --profile web up --build --wait

down: ## Production: stop the services and keep the data
	docker compose --profile "*" down

logs: ## Production: follow the logs
	docker compose --profile "*" logs -f

ps: ## Production: show the state of the services
	docker compose --profile "*" ps
