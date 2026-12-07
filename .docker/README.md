# Local Docker environment

Docker Compose is for local development and tests only. Production is O2switch shared hosting: a compiled frontend plus the Symfony API on PHP and MariaDB. Node and Docker are never on the production path (see [architecture](../docs/architecture.md)).

## Quick start

```sh
make init     # creates .docker/.env with your UID/GID and random local passwords
make build    # builds the PHP image
make install  # composer install + npm ci, once backend/ and frontend/ exist
make up       # db + API + game shell
make lab      # ocean laboratory only, no backend
make check    # lint, format check, typecheck and unit tests (see docs/quality.md)
make help     # every target
```

Without make: `docker compose -f .docker/compose.yaml --env-file .docker/.env <command>`.

## Services

| Service | Started by | Image | Host URL | Purpose |
| --- | --- | --- | --- | --- |
| `db` | `make up` | `mariadb:10.6` | `127.0.0.1:3307` | Dev schema `aos` and PHPUnit schema `aos_test` (created by `mariadb/initdb.d`). Data in the `db_data` volume. |
| `php` | `make up` | built from `php/Dockerfile` (`php:8.5-apache`) | http://127.0.0.1:8600 | Symfony API. Apache serves `backend/public` and honours `.htaccess`. Healthcheck: `GET /api/v1/health`. |
| `game` | `make up` | `node:24-bookworm-slim` | http://127.0.0.1:5173 | Vite dev server for `frontend/apps/game`. Proxies `/api` to `php` (env `API_PROXY_TARGET`) so cookies stay same-origin. |
| `ocean-lab` | `make lab` (profile `lab`) | `node:24-bookworm-slim` | http://127.0.0.1:5174 | Vite dev server for `frontend/apps/ocean-lab`. No `depends_on`: it must run with the backend stopped. |
| `adminer` | `make tools` (profile `tools`) | `adminer:6` | http://127.0.0.1:8601 | Database browser. |
| `mailpit` | `make tools` (profile `tools`) | `axllent/mailpit:v1.34` | http://127.0.0.1:8602 | Catches mail sent to `smtp://mailpit:1025`. Only needed if accounts use email. |
| `e2e` | `make e2e` (profile `e2e`) | `mcr.microsoft.com/playwright:v1.65.2-noble` | none | One-shot Playwright run against `game` and `ocean-lab`. |

All ports bind to `127.0.0.1` and can be changed in `.docker/.env`.

The repository is mounted at `/app` in the PHP and Node containers, which run as your host UID/GID so generated files stay editable.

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
- **Version parity with the host.** PHP 8.5 is available in the O2switch PHP selector, and O2switch documents MariaDB 10.6 for Symfony hosting. MariaDB 10.6 community support ended in July 2026. Check the real account with `php -v` over SSH and `SELECT VERSION()`, then update the image tags to match.
- **Containers run in `Europe/Paris`, not UTC.** This mimics the assumed host default. The application must set UTC explicitly, so any code that relies on the server default shows up locally. Set `CONTAINER_TZ=UTC` in `.docker/.env` to compare.
- **Test schema in the same MariaDB container** instead of a second container. Symfony's test environment appends `_test` to the database name.
- **No cron container.** `make cron` runs the console command once, the way bounded production cron does. A looping scheduler would be a persistent daemon.
- **No Redis, Mercure, WebSocket gateway or Messenger worker** (see [AGENTS.md](../AGENTS.md)). Vite's hot reload uses a WebSocket, but it is dev tooling and never ships.
- **Container frame times are not evidence.** Headless Chromium in `e2e` uses software WebGL. Ocean-lab performance must be profiled in a real browser on the declared hardware.

## Troubleshooting

- **`ports are not available ... /forwards/expose returned unexpected status: 500` (Windows/WSL2).** Windows has reserved that port range for Hyper-V. Run `netsh.exe int ipv4 show excludedportrange protocol=tcp` and choose free ports in `.docker/.env`. On the maintainer's machine 7979–8478 is reserved, which is why the defaults avoid 8080.
- **`aos_test` is missing.** Init scripts run only when the `db_data` volume is first created. Run `make reset-db` (deletes local data), then `make up`.
- **Playwright version mismatch.** Set `PLAYWRIGHT_VERSION` in `.docker/.env` to the `@playwright/test` version in `frontend/package-lock.json`.
