# Local development shortcuts. Everything runs through .docker/compose.yaml.
# Several checkouts (git worktrees) can run side by side with their own project and port:
#   COMPOSE_PROJECT_NAME=aos-sea LAB_PORT=5181 make lab-up lab-wait journeys down
# COMPOSE_PROJECT_NAME and LAB_PORT from the shell override the compose file and .docker/.env.
DC = docker compose -f .docker/compose.yaml --env-file .docker/.env
# Which checkout and commit the lab was started from (shown by the doctor and in profiles).
export LAB_CHECKOUT ?= $(CURDIR)
export LAB_GIT_SHA ?= $(shell git rev-parse --short HEAD 2>/dev/null)
# Start the lab if it is not running. --no-recreate: a later command with a different LAB_PORT,
# LAB_GIT_SHA or LAB_CHECKOUT never restarts a running lab (change the port with `make down` first).
LAB_UP = $(DC) --profile lab up -d --wait --no-recreate ocean-lab
# Playwright projects for `make e2e`: smoke (default), health, journeys, capture, soak or all.
E2E_SUITES ?= smoke
E2E_ARGS ?=
ALL_PROFILES = --profile lab --profile tools --profile e2e
# One-shot Node commands in the ocean-lab image (no host Node, no backend, no published ports).
NODE_RUN = $(DC) --profile lab run --rm --no-deps ocean-lab

.DEFAULT_GOAL := help
.PHONY: help init build install up lab lab-up lab-lan lab-wait lab-url lab-preview tools down ps logs sh db test lint format \
	check e2e journeys captures soak cron reset-db

help: ## List targets
	@grep -E '^[a-z0-9-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-12s %s\n", $$1, $$2}'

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

lab: init ## Run the standalone ocean laboratory only (no backend), in the foreground
	$(DC) --profile lab up ocean-lab

lab-up: init ## Start the ocean laboratory in the background and wait until Vite answers
	$(LAB_UP)
	@$(MAKE) --no-print-directory lab-url

lab-wait: init ## Wait until the 3D scene is ready (window.__aosLab.ready) and serves this checkout
	$(LAB_UP)
	$(DC) --profile lab --profile e2e run --rm --no-deps -e AOS_E2E_SUITES=health e2e npx playwright test --reporter=list

lab-url: ## Print the host URL of this project's running lab
	@port=$$($(DC) --profile lab port ocean-lab 5174 2>/dev/null | tail -1); \
	if [ -n "$$port" ]; then echo "Ocean lab: http://$$port/"; \
	else echo "Ocean lab is not running in project $${COMPOSE_PROJECT_NAME:-aos}"; exit 1; fi

lab-lan: init ## Serve the live lab (reloads on changes) to the local network on LAB_PORT, for phones and other PCs
	LAB_BIND=0.0.0.0 $(DC) --profile lab up -d --wait --force-recreate ocean-lab
	@echo "Ocean lab on the LAN: http://<this PC's LAN address>:$${LAB_PORT:-5174}/ (Windows: ipconfig)"

lab-preview: init ## Build the lab and serve the production build on LAB_PORT (real-hardware profiling)
	$(NODE_RUN) npm run build
	$(DC) --profile lab run --rm --no-deps --service-ports ocean-lab \
		npm run preview -w apps/ocean-lab -- --host 0.0.0.0 --port 5174 --strictPort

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

e2e: init ## Run Playwright (E2E_SUITES, default smoke) against this project's lab, starting it if needed
	$(LAB_UP)
	$(DC) --profile lab --profile e2e run --rm --no-deps -e AOS_E2E_SUITES=$(E2E_SUITES) e2e npx playwright test $(E2E_ARGS)

journeys: ## Ocean-lab journeys: helm, land, waypoints, presets, motion, weather, profile export
	@$(MAKE) --no-print-directory e2e E2E_SUITES=journeys

captures: ## Render the concept-art framings and comparison sheets into frontend/lab-captures/
	@$(MAKE) --no-print-directory e2e E2E_SUITES=capture

soak: ## Long sail checking long frames and JS heap growth (software GL: not performance evidence)
	@$(MAKE) --no-print-directory e2e E2E_SUITES=soak

cron: ## Run the bounded cron command once, as production cron would
	$(DC) exec -u app php bin/console app:cron:run

reset-db: ## Stop everything and drop the database volume (all local data)
	$(DC) $(ALL_PROFILES) down --volumes
