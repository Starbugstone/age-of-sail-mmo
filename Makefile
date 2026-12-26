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
# Every PHPUnit test, in four workers with a database each. The first command lets the app's user create them.
PHPUNIT = $(DC) exec -T db sh /docker-entrypoint-initdb.d/01-test-db.sh && $(DC) exec -T -u app php tests/parallel.sh
ALL_PROFILES = --profile lab --profile tools --profile e2e
# One-shot Node commands in the ocean-lab image (no host Node, no backend, no published ports).
NODE_RUN = $(DC) --profile lab run --rm --no-deps ocean-lab

.DEFAULT_GOAL := help
.PHONY: help init build install up migrate admin simulate lab lab-up lab-lan lab-wait lab-url lab-preview lab-online tools down ps logs sh db \
	test backend-check deploy-test lint format check e2e journeys journeys-online captures review soak cron reset-db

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

up: init ## Start the database, the Symfony API/admin and Mailpit (and the game shell once it exists)
	$(DC) up -d --build --wait db php mailpit
	@if [ -d frontend/apps/game ]; then $(DC) up -d game; fi
	@echo "API and admin: http://127.0.0.1:$${API_PORT:-8600}/login  Mail: http://127.0.0.1:$${MAILPIT_PORT:-8602}/"

migrate: ## Apply database migrations to the dev and test schemas
	$(DC) exec -u app php bin/console doctrine:migrations:migrate --no-interaction --allow-no-migration
	$(DC) exec -u app -e APP_ENV=test php bin/console doctrine:migrations:migrate --no-interaction --allow-no-migration

admin: ## Create a confirmed administrator: make admin EMAIL=you@example.com NAME="Harbour Master" (asks for the password)
	@test -n "$(EMAIL)" || (echo 'Usage: make admin EMAIL=you@example.com NAME="Captain name"' >&2; exit 1)
	$(DC) exec -u app php bin/console app:user:create "$(EMAIL)" "$(or $(NAME),Harbour Master)" --admin

simulate: ## Dev only: sail test captains for the admin world view (SECONDS=120, PLAYERS=6)
	$(DC) exec -u app php bin/console app:dev:simulate-presence --duration=$(or $(SECONDS),120) --players=$(or $(PLAYERS),6)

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
	$(NODE_RUN) npm run build:demo
	$(DC) --profile lab run --rm --no-deps --service-ports ocean-lab \
		npm run preview -w apps/ocean-lab -- --host 0.0.0.0 --port 5174 --strictPort

lab-online: up ## Start the backend and the lab in online mode (front door, sign-in) on LAB_PORT; make down to return to the demo
	LAB_MODE=online $(DC) --profile lab up -d --wait --force-recreate ocean-lab
	@$(MAKE) --no-print-directory lab-url

tools: init ## Start Adminer (Mailpit starts with make up)
	$(DC) --profile tools up -d adminer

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
	$(PHPUNIT)
	$(DC) run --rm --no-deps game npm test

backend-check: ## Backend gate (same as CI): Composer validation, coding style, PHPStan, Symfony lints, migrations, PHPUnit
	$(DC) exec -T -u app php composer validate --strict
	$(DC) exec -T -u app php vendor/bin/php-cs-fixer fix --dry-run --diff
	$(DC) exec -T -u app php sh -c 'bin/console cache:warmup -q && vendor/bin/phpstan analyse --no-progress --memory-limit=1G'
	$(DC) exec -T -u app php sh -c 'bin/console lint:container && bin/console lint:yaml config && bin/console lint:twig templates'
	$(DC) exec -T db sh /docker-entrypoint-initdb.d/01-test-db.sh
	$(DC) exec -T -u app php tests/migrations.sh
	$(PHPUNIT)

deploy-test: build ## Build the committed HEAD with the o2switch controller and check the release (docs/deployment.md)
	$(DC) up -d --wait db
	$(DC) exec -T db sh -c 'mariadb -uroot -p"$$MARIADB_ROOT_PASSWORD" -e "DROP DATABASE IF EXISTS aos_deploy_test; CREATE DATABASE aos_deploy_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT ALL ON aos_deploy_test.* TO '"'"'$$MARIADB_USER'"'"'@'"'"'%'"'"';"'
	docker build -q --build-arg PHP_IMAGE=$${COMPOSE_PROJECT_NAME:-aos}-php -t $${COMPOSE_PROJECT_NAME:-aos}-hosting-test .docker/hosting-test
	@# The container clones only the committed HEAD into its own /tmp, as the host's checkout would.
	git bundle create -q backend/var/deploy-test.bundle HEAD
	set -a; . ./.docker/.env; set +a; docker run --rm --network $${COMPOSE_PROJECT_NAME:-aos}_default -u "$$(id -u):$$(id -g)" -e HOME=/tmp \
		-e HOSTING_TEST_DATABASE_URL="mysql://$$DB_USER:$$DB_PASSWORD@db:3306/aos_deploy_test?serverVersion=10.6.0-MariaDB&charset=utf8mb4" \
		-v "$(CURDIR):/app:ro" -w /app $${COMPOSE_PROJECT_NAME:-aos}-hosting-test \
		sh -c 'git -c init.defaultBranch=main -c advice.detachedHead=false clone -q /app/backend/var/deploy-test.bundle /tmp/source && php tests/o2switch/site-build.php /tmp/source'

lint: init ## Run ESLint on the frontend (architecture rules included)
	$(NODE_RUN) npm run lint

format: init ## Format the frontend with Prettier
	$(NODE_RUN) npm run format

check: init ## Pre-push gate: lint, format check, typecheck and unit tests
	$(NODE_RUN) npm run check

e2e: init ## Run Playwright (E2E_SUITES, default smoke) against this project's lab, starting it if needed
	$(LAB_UP)
	$(DC) --profile lab --profile e2e run --rm --no-deps -e AOS_E2E_SUITES=$(E2E_SUITES) e2e npx playwright test $(E2E_ARGS)

.PHONY: journeys-full
journeys: ## Quick game and rendering checks, or selected journeys with E2E_ARGS="journeys-wind"
journeys-full: ## All offline journeys, one full run at a time across checkouts
journeys journeys-full:
	@.claude/skills/ocean-lab-verify/scripts/run.sh $@ $(E2E_ARGS)

journeys-online: lab-online migrate ## Online journeys (Playwright project online) against the local backend and Mailpit
	$(DC) exec -T -u app php bin/console cache:pool:clear cache.rate_limiter
	@set -e; run=$$(openssl rand -hex 5); \
	fixture() { $(DC) exec -T -u app php php tests/online-fleets.php "$$run" "$$1"; }; \
	fixture seed; trap 'fixture clear' EXIT; \
	$(DC) --profile lab --profile e2e run --rm --no-deps -e AOS_E2E_SUITES=online -e FLEET_RUN=$$run e2e npx playwright test $(E2E_ARGS)

captures: ## Render the concept-art framings and comparison sheets into frontend/lab-captures/
	@$(MAKE) --no-print-directory e2e E2E_SUITES=capture

review: ## Before/after visual review against a base commit: make review BASE=origin/develop
	@test -n "$(BASE)" || { echo "usage: make review BASE=<base-ref>   (BASE=HEAD renders this commit twice)" >&2; exit 2; }
	@.claude/skills/ocean-lab-verify/scripts/review.sh $(BASE)

soak: ## Long sail checking long frames and JS heap growth (software GL: not performance evidence)
	@$(MAKE) --no-print-directory e2e E2E_SUITES=soak

cron: ## Run the bounded cron command once, as production cron would
	$(DC) exec -u app php bin/console app:cron:run

reset-db: ## Stop everything and drop the database volume (all local data)
	$(DC) $(ALL_PROFILES) down --volumes
