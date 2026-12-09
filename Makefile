# Udhaari: common commands. Run `make help`.
SHELL := /bin/bash
DC      := docker compose
DC_PROD := docker compose -f compose.yaml -f compose.prod.yaml
-include .env

.DEFAULT_GOAL := help
.PHONY: help init api-new up down restart logs ps tools migrate psql api-shell web-shell test web-test web-mock prod-up prod-down backup restore nuke

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN{FS=":.*?## "}{printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}'

init: ## Create .env from .env.example (first time only)
	@test -f .env && echo ".env already exists" || (cp .env.example .env && echo "Created .env, now edit POSTGRES_PASSWORD")

api-new: ## Generate the Laravel Go app into ./api (first time only)
	@test ! -e api/go.mod || (echo "api/ already has an app" && exit 1)
	$(DC) build api
	@rmdir api 2>/dev/null || true   # compose may have left an empty mount folder
	docker run --rm -it -v "$(CURDIR)":/workspace -w /workspace udhaari-api-dev laravel new api --go

up: ## Start db + api + web in the background (dev)
	$(DC) up -d --build
	@echo "Web: http://localhost:$${WEB_PORT:-4200}   API: http://localhost:$${API_PORT:-8000}"

down: ## Stop everything (data is kept)
	$(DC) --profile tools down

restart: ## Restart api + web
	$(DC) restart api web

logs: ## Follow logs (make logs s=api)
	$(DC) logs -f --tail=100 $(s)

ps: ## Show running containers
	$(DC) ps

tools: ## Start Adminer on :8080 (server: db)
	$(DC) --profile tools up -d adminer
	@echo "Adminer: http://localhost:$${ADMINER_PORT:-8080}"

migrate: ## Run database migrations
	$(DC) exec api laravel migrate

psql: ## Open psql inside the db container
	$(DC) exec db psql -U $(POSTGRES_USER) -d $(POSTGRES_DB)

api-shell: ## Shell inside the api container
	$(DC) exec api bash

web-shell: ## Shell inside the web container
	$(DC) exec web sh

test: ## Vet + run API tests in a throwaway container (uses separate *_test databases)
	$(DC) up -d db
	$(DC) run --rm api sh -c "go vet ./... && go test ./..."

web-test: ## Production build check for Angular
	$(DC) exec web npx ng build

web-mock: ## Run only the Angular app with a fake in-browser API
	$(DC) run --rm --service-ports web sh -c "npm ci --no-audit --no-fund && npx ng serve --host 0.0.0.0 --configuration mock"

prod-up: ## Build and start the production stack
	$(DC_PROD) up -d --build

prod-down: ## Stop the production stack
	$(DC_PROD) down

backup: ## One-off DB backup into ./backups
	$(DC) exec -T db pg_dump -U $(POSTGRES_USER) --no-owner $(POSTGRES_DB) | gzip > backups/udhaari-manual-$$(date +%Y%m%d-%H%M).sql.gz
	@ls -lh backups | tail -n 3

restore: ## Restore a backup: make restore f=backups/file.sql.gz
	@test -n "$(f)" || (echo "usage: make restore f=backups/xxx.sql.gz" && exit 1)
	gunzip -c $(f) | $(DC) exec -T db psql -U $(POSTGRES_USER) -d $(POSTGRES_DB)

nuke: ## DANGER: stop and DELETE all data volumes (dev only)
	@read -p "This deletes ALL local data. Type 'yes': " a && [ "$$a" = "yes" ]
	$(DC) --profile tools down -v
