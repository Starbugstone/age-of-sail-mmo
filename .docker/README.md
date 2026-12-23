# Local Docker environment

Use the standalone ocean lab for the [current gameplay demo](../docs/gameplay-demo.md). Docker Compose is for local development and tests. Production runs the compiled frontend and the Symfony backend on O2switch shared hosting: see the [deployment runbook](../docs/deployment.md).

## Quick start

```sh
make init     # creates .docker/.env with your UID/GID and random local passwords
make install  # installs Composer and frontend dependencies
make lab      # ocean laboratory only, no backend (foreground; make lab-up for background)
make e2e      # Playwright smoke test (starts the lab if needed); make journeys for game and rendering, make journeys-full for all offline journeys
make check    # lint, format check, typecheck, unit and tooling tests (see docs/quality.md)
make help     # every target
```

Without make: `docker compose -f .docker/compose.yaml --env-file .docker/.env <command>`.

### Backend (accounts and admin panel)

```sh
make build up migrate                               # MariaDB, Apache/PHP, Mailpit; then both schemas
make admin EMAIL=you@example.com NAME="Harbour Master"   # confirmed administrator, asks for a password
make simulate                                       # dev only: test captains sail for the world view
make backend-check                                  # the CI backend gate
make deploy-test                                    # build HEAD with the O2switch controller and check it
```

Sign in at http://127.0.0.1:8600/login. Emails land in Mailpit at http://127.0.0.1:8602. The [backend README](../backend/README.md) covers the code. `make up` starts the game shell too once `frontend/apps/game` exists.

## Services

| Service | Started by | Image | Host URL | Purpose |
| --- | --- | --- | --- | --- |
| `db` | `make up` | `mariadb:10.6` | `127.0.0.1:3307` | Dev schema `aos` and PHPUnit schema `aos_test` (created by `mariadb/initdb.d`). Data in the `db_data` volume. |
| `php` | `make up` | built from `php/Dockerfile` (`php:8.3-apache`) | http://127.0.0.1:8600 | Symfony API, account pages and admin panel. Apache serves `backend/public` and honours `.htaccess`. Healthcheck: `GET /api/health`. |
| `game` | `make up` | `node:24-bookworm-slim` | http://127.0.0.1:5173 | Vite dev server for `frontend/apps/game`. Proxies `/api` to `php` (env `API_PROXY_TARGET`) so cookies stay same-origin. |
| `ocean-lab` | `make lab` / `make lab-up` (profile `lab`) | `node:24-bookworm-slim` | http://127.0.0.1:5174 | Vite dev server for `frontend/apps/ocean-lab`. No `depends_on`: it must run with the backend stopped. Healthcheck: Vite answers HTTP; `make lab-wait` also waits for the 3D scene. `make lab-preview` serves the demo build on the same port. `make lab-online` starts the backend and recreates the lab with `LAB_MODE=online` (front door; Vite proxies `/api` and the account pages to `php`); `make down` returns to the demo. `make journeys-online` runs the Playwright `online` project against it. |
| `adminer` | `make tools` (profile `tools`) | `adminer:6` | http://127.0.0.1:8601 | Database browser. |
| `mailpit` | `make up` | `axllent/mailpit:v1.34` | http://127.0.0.1:8602 | Catches the confirmation and reset emails sent to `smtp://mailpit:1025`. |
| `e2e` | `make e2e` (profile `e2e`) | `mcr.microsoft.com/playwright:v1.65.2-noble` | none | One-shot Playwright run against this project's `ocean-lab`. Suites via `E2E_SUITES` (`smoke` default). |

All ports bind to `127.0.0.1` and can be changed in `.docker/.env`.

The repository is mounted at `/app` in the PHP and Node containers, which run as your host UID/GID so generated files stay editable.

## Several checkouts side by side

Give each worktree its own Compose project and lab port. `make journeys` and `make journeys-full` use the verification scripts. If you omit `COMPOSE_PROJECT_NAME`, they choose a project per worktree. Use `.claude/skills/ocean-lab-verify/scripts/down.sh` in that checkout to stop a lab they started.

```sh
COMPOSE_PROJECT_NAME=aos-sea LAB_PORT=5181 make lab-up lab-wait   # in the worktree
COMPOSE_PROJECT_NAME=aos-sea make journeys                          # its e2e runner reaches its own lab
COMPOSE_PROJECT_NAME=aos-sea make down
```

`COMPOSE_PROJECT_NAME` from the shell overrides `name: aos` in the compose file, and `LAB_PORT` from the shell overrides `.docker/.env`. Each project has its own network, so `http://ocean-lab:5174` inside the e2e runner is that project's lab. A fresh worktree needs `make init` and `npm ci` once; the [verification skill](../.claude/skills/ocean-lab-verify/SKILL.md) scripts do that and pick a free port automatically. If a worktree also runs the backend, set `COMPOSE_PROJECT_NAME` in its `.docker/.env` and override `API_PORT`, `DB_PORT`, `MAILPIT_PORT`, `ADMINER_PORT` and `GAME_PORT` as well.

Docker Desktop forwards the `127.0.0.1` ports to Windows, so `http://localhost:<port>/` works in the Windows browsers of this machine. Another PC on the LAN cannot reach them: that would need a non-loopback bind in the compose file and a Windows Firewall rule, a decision for the maintainer.

## Expected project layout

The compose file assumes this layout. Change the `game` and `ocean-lab` commands if it changes.

```
backend/                 Symfony app (public/ is the web root)
frontend/                npm workspaces root (package.json, package-lock.json)
  apps/game/             Vue 3 shell, reads API_PROXY_TARGET in vite.config
  apps/ocean-lab/        standalone Babylon.js sandbox
shared/                  data definitions and PHP/TS parity fixtures
```

## Decisions

- **Apache with mod_php, not nginx and php-fpm.** O2switch routes through `.htaccess`, so local runs should exercise the same rewrite rules.
- **Version parity with the host.** The hosting account runs PHP 8.3 for every site ([decision](../docs/decisions.md#2026-12-13--backend-on-symfony-74-lts-and-php-83)), and O2switch documents MariaDB 10.6 for Symfony hosting. After rebuilding the image (`make build`), refresh `backend/vendor` with `make install`. MariaDB 10.6 community support ended in July 2026. Check the real account with `php -v` over SSH and `SELECT VERSION()`, then update the image tags to match.
- **Containers run in `Europe/Paris`, not UTC.** This mimics the assumed host default. The application must set UTC explicitly, so any code that relies on the server default shows up locally. Set `CONTAINER_TZ=UTC` in `.docker/.env` to compare.
- **Test schema in the same MariaDB container** instead of a second container. Symfony's test environment appends `_test` to the database name.
- **No cron container.** `make cron` runs the console command once, the way bounded production cron does. A looping scheduler would be a persistent daemon.
- **No Redis, Mercure, WebSocket gateway or Messenger worker** (see [AGENTS.md](../AGENTS.md)). Vite's hot reload uses a WebSocket, but it is dev tooling and never ships.
- **Container frame times are not evidence.** Headless Chromium in `e2e` uses software WebGL. Ocean-lab performance must be profiled in a real browser on the declared hardware.

## Troubleshooting

- **`ports are not available ... /forwards/expose returned unexpected status: 500` (Windows/WSL2).** Windows has reserved that port range for Hyper-V. Run `netsh.exe int ipv4 show excludedportrange protocol=tcp` and choose free ports in `.docker/.env`. On the maintainer's machine 7979–8478 is reserved, which is why the defaults avoid 8080.
- **`aos_test` is missing.** Init scripts run only when the `db_data` volume is first created. `make backend-check` creates it again, with the `aos_test1` to `aos_test4` databases of the parallel PHPUnit workers.
- **Playwright version mismatch.** Set `PLAYWRIGHT_VERSION` in `.docker/.env` to the `@playwright/test` version in `frontend/package-lock.json`.
