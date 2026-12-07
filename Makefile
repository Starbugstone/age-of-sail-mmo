# Local development shortcuts. Everything runs through .docker/compose.yaml.
DC = docker compose -f .docker/compose.yaml --env-file .docker/.env
ALL_PROFILES = --profile lab --profile tools --profile e2e
# One-shot Node commands in the ocean-lab image (no host Node, no backend, no published ports).
NODE_RUN = $(DC) --profile lab run --rm --no-deps ocean-lab

.DEFAULT_GOAL := help
.PHONY: help init build install up lab tools down ps logs sh db test lint format check e2e cron reset-db

help: ## List targets
	@grep -E '^[a-z0-9-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-10s %s\n", $$1, $$2}'

init: .docker/.env ## Create .docker/.env with your UID/GID and random local passwords

.docker/.env:
	cp .docker/.env.example .docker/.env
	sed -i "s/^HOST_UID=.*/HOST_UID=$$(id -u)/; s/^HOST_GID=.*/HOST_GID=$$(id -g)/" .docker/.env
	sed -i "s/^DB_PASSWORD=.*/DB_PASSWORD=$$(openssl rand -hex 16)/; s/^DB_ROOT_PASSWORD=.*/DB_ROOT_PASSWORD=$$(openssl rand -hex 16)/" .docker/.env
	@echo "Created .docker/.env"

build: init ## Build the PHP image
	$(DC) build php

install: init ## Install Composer and npm dependencies (skips apps that do not exist yet)
	@if [ -f backend/composer.json ]; then $(DC) run --rm --no-deps -u app php composer install; else echo "backend/composer.json not found, skipping"; fi
	@if [ -f frontend/package.json ]; then $(DC) run --rm --no-deps game npm ci; else echo "frontend/package.json not found, skipping"; fi

up: init ## Start db, API and game shell
	$(DC) up -d --build db php game

lab: init ## Run the standalone ocean laboratory only (no backend)
	$(DC) --profile lab up ocean-lab

tools: init ## Start Adminer and Mailpit
	$(DC) --profile tools up -d adminer mailpit

down: ## Stop everything, keep the database volume
	$(DC) $(ALL_PROFILES) down

ps: ## Show service status
	$(DC) ps

logs: ## Follow logs
	$(DC) logs -f

sh: ## Shell in the PHP container
	$(DC) exec -u app php bash

db: ## MariaDB client on the dev schema
	$(DC) exec db sh -c 'mariadb -u"$$MARIADB_USER" -p"$$MARIADB_PASSWORD" "$$MARIADB_DATABASE"'

test: ## Run PHPUnit and Vitest
	$(DC) exec -u app -e APP_ENV=test php vendor/bin/phpunit
	$(DC) run --rm --no-deps game npm test

lint: init ## Run ESLint on the frontend (architecture rules included)
	$(NODE_RUN) npm run lint

format: init ## Format the frontend with Prettier
	$(NODE_RUN) npm run format

check: init ## Pre-push gate: lint, format check, typecheck and unit tests
	$(NODE_RUN) npm run check

e2e: ## Run Playwright against the game shell and ocean lab
	$(DC) --profile lab --profile e2e run --rm e2e

cron: ## Run the bounded cron command once, as production cron would
	$(DC) exec -u app php bin/console app:cron:run

reset-db: ## Stop everything and drop the database volume (all local data)
	$(DC) $(ALL_PROFILES) down --volumes
