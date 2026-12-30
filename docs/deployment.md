# Deployment

**Preprod is the only live environment.** O2switch deploys `develop` after CI passes on the pushed commit. The `main` deployment instructions describe a future production environment.

This project uses the same pull controller as the maintainer's other projects ([decision](decisions.md#2026-12-07--start-up-choices)). [First-time setup](#first-time-setup) and [maintenance](#maintenance) list the host commands. The examples use placeholders for domains, databases and tokens.

## Environments

Each environment is a separate deployment target with its own checkout, configuration, database, secrets, domain and cron jobs. The controller runs them independently, with a lock per target.

| | Preprod | Production (planned) |
| --- | --- | --- |
| Branch | `develop` | `main` |
| Site | `https://PREPROD_DOMAIN` | `https://SITE_DOMAIN` |
| Deployment root | `$HOME/apps/maestrale-preprod` | `$HOME/apps/maestrale` |
| Git checkout | `$HOME/repositories/maestrale-preprod` | `$HOME/repositories/maestrale` |
| Database | its own, test accounts only | its own, real players |
| Emails | from a preprod sender, e.g. `Maestrale preprod <no-reply@PREPROD_DOMAIN>` | `Maestrale <no-reply@SITE_DOMAIN>` |

Never copy production data (accounts, email addresses, audit log IPs) into preprod. Create test accounts there instead.

Preprod is public: anyone with its address can register. Keep its domain out of public pages until access is decided.

## Release flow

1. Work on a branch and open a pull request into `develop`. CI runs on the pull request.
2. Merge it. CI runs on the push to `develop`, and preprod deploys that commit once CI passes, migrations included.
3. Check the change on preprod.

Once production is configured, release by merging a pull request from `develop` into `main`. Production will deploy after CI passes on that push. If a fix goes straight to `main`, merge `main` back into `develop` so the branches stay in sync.

The [browser demo on GitHub Pages](gameplay-demo.md) is unaffected: `pages.yml` still publishes it from `main` only.

## How a release goes live

1. GitHub Actions runs `.github/workflows/ci.yml` on the push. It uploads nothing and holds no hosting credentials.
2. A cPanel cron job runs the controller every minute. The controller fetches its environment's branch and asks GitHub whether the push run of `ci.yml` on that branch succeeded on that exact commit. A failed run blocks the commit, and the controller tries each failed commit only once.
3. It builds the commit in a private directory:
   - `composer install --no-dev --no-scripts` in `backend/`
   - `npm ci` and `npm run build` in `frontend/`. `npm run build` is the **online** game build (front door, sign-in against this backend); the browser-only demo is `npm run build:demo`, used by GitHub Pages and the CI journeys only. `site-build.php` fails if the release is not the online build.
   - The online build stages `shared/data` in `backend/var/game-data`, outside the public directory. The controller moves only `backend/` into the release. Symfony uses that release's private data when `public/release.txt` exists. A rollback restores the matching chart, weather definitions and game rules. Development checkouts read `shared/data` directly.
   - it copies `frontend/apps/ocean-lab/dist` into `backend/public/`, so `/` serves the ocean lab and Symfony serves `/api`, `/admin` and the account pages
4. It links `shared/.env.local` into the release, runs the Doctrine migrations, then clears and warms the production cache.
5. It switches the `current` symlink to the new release and checks `GET /api/health`. The response must be exactly `{"status":"ok"}` with an `X-Release-Id` header equal to `public/release.txt`. If the check fails, it switches back to the previous release.
6. It keeps the three most recent releases for rollback.

The host starts every connection, so GitHub needs no secret and no access to the host.

**A rollback restores the previous code and leaves the database schema in place.** See [migrations and rollback](#migrations-and-rollback).

## What CI checks

Every job in `ci.yml` gates deployment.

| Job | Checks |
| --- | --- |
| `frontend` | `npm ci`, lint, format check, typecheck, Vitest, lab build |
| `e2e` | Playwright smoke test of the lab |
| `backend` | On PHP 8.3, the host's version: Composer validation, PHP-CS-Fixer, PHPStan level 8, Symfony lints, migrations up, down and up again on MariaDB 10.6, schema validation, PHPUnit |
| `hosting` | On PHP 8.3: checks the version, runs the controller's own tests, then `tests/o2switch/site-build.php` |

`site-build.php` runs the real controller on the commit with the settings below and a fresh MariaDB database: Composer without dev packages, the frontend build, migrations and the production cache. It then serves the release with PHP's built-in server and checks the health contract, the lab page at `/`, the sign-in page, the redirect from `/admin` to `/login` and a 401 from `/api/v1/me`. It creates a guest session, joins the Mediterranean with that cookie and checks for a movement plan. It also checks that removing the private game data makes readiness fail. It does not test Apache: `public/.htaccess` is only exercised by the local Docker stack.

Run the same build locally with `make deploy-test`. It needs Docker and builds the committed `HEAD`, not uncommitted changes.

## Settings on the host

The same for both environments, apart from the rows marked per environment ([values](#environments)).

| Setting | Value |
| --- | --- |
| Site, deployment root, Git checkout, branch | per environment |
| Document root | `DEPLOYMENT_ROOT/current/public` |
| Git access | HTTPS clone while the repository is public (use `private-ssh` and a deploy key if it becomes private) |
| Workflow | `ci.yml` |
| Build profile | `symfony-vite`; backend `backend`, frontend `frontend`, output `apps/ocean-lab/dist`, Symfony health check |
| PHP | 8.3, the account's single PHP version for every site (Symfony 7.4 LTS needs 8.2 or later). The command line must use the same version as the web server. Expected path `/opt/alt/php83/usr/bin/php`: check it in step 1. |
| Node | 24, `/opt/alt/alt-nodejs24/root/usr/bin` |
| Composer | absolute path to the Composer PHAR, usually `/usr/local/bin/composer` |
| Database | MariaDB, one database and user per environment, with privileges on that database only |
| Secrets | `shared/.env.local` (app secret, market event seed, database, mailer) and `shared/github-token` (read-only access to this repository's Actions runs), both outside the web root |

## First-time setup

Run the terminal commands in cPanel's Terminal or over SSH, as your cPanel user.

Preprod is already configured. When setting up production, use its own values for each step. In the commands below, `SITE_DOMAIN` means the domain of the environment you are setting up.

**Before you start:** CI must have passed on that environment's branch with the backend in it.

### 1. Check the tools and create the database

First find the account's PHP. cPanel → **Select PHP Version** shows the version the web server uses for every site; leave it as it is, because other sites depend on it. Then check that the command line uses the same one:

```bash
php -v | head -1                  # expect PHP 8.3.x, the same as cPanel
readlink -f "$(command -v php)"   # the binary behind it, e.g. /opt/alt/php83/usr/bin/php
```

Use that absolute path as `project_php`:

```bash
project_php=/opt/alt/php83/usr/bin/php
# Preprod:
project_root="$HOME/apps/maestrale-preprod"
project_checkout="$HOME/repositories/maestrale-preprod"
# Production instead:
# project_root="$HOME/apps/maestrale"
# project_checkout="$HOME/repositories/maestrale"
"$project_php" -v
"$project_php" -m | grep -wE 'pdo_mysql|intl|dom|xml|openssl|mbstring'
"$project_php" -r 'var_dump(ini_get("allow_url_fopen"));'
"$project_php" /usr/local/bin/composer --version
/opt/alt/alt-nodejs24/root/usr/bin/node -v
```

Expected: PHP 8.3 with all six extensions, `allow_url_fopen` on (the controller checks both), Composer 2 and Node 24. Migrations and the production cache run with `project_php`, so it must be the same minor version as the web server.

In cPanel → **MySQL Databases**, create a database and a user, give the user **All privileges** on that database only, and note the full prefixed names and the version of MariaDB shown in cPanel. Keep the password in your password manager.

In cPanel → **Select PHP Version**, check that `intl` and `pdo_mysql` are enabled for the web server, and leave OPcache JIT disabled (`opcache.jit_buffer_size = 0`, the PHP 8.3 default: Function JIT `1235` can crash on PHP 8.3 when first-class callables become hot, `php/php-src#26124`). Don't change the version: it applies to every site on the account. When the account moves to PHP 8.4 or later, update `php_bin` in each environment's `control/config.json` and the cron commands to the new path.

### 2. Create the GitHub token

In GitHub, open **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**. Select **Only select repositories** and choose `Starbugstone/age-of-sail-mmo`. Under repository permissions, set **Actions** to **Read-only**. Pick an expiry date and note it, because deployments stop when the token expires.

Keep the token ready for step 4, and don't paste it anywhere else.

### 3. Clone and install

```bash
mkdir -p "$HOME/repositories"
git clone https://github.com/Starbugstone/age-of-sail-mmo.git "$project_checkout"
bash "$project_checkout/scripts/o2switch/install.sh" "$project_root"
```

Expected: `Installed in …/control` and `Fresh installations have automatic deployment disabled`.

Run this step before creating the domain. `current` must be a symlink, and cPanel creates a real directory when the document root doesn't exist yet.

### 4. Configure

```bash
"$project_php" "$project_root/control/configure.php" "$project_root"
```

Answer the prompts as follows. "Enter" means accept the default in brackets.

| Prompt | Answer |
| --- | --- |
| GitHub repository | `Starbugstone/age-of-sail-mmo` |
| Existing Git checkout | Enter |
| Site URL | `https://PREPROD_DOMAIN` or `https://SITE_DOMAIN`, no trailing slash |
| Git access | `public-https` |
| Deployment branch | `develop` for preprod; Enter (`main`) for production |
| CI workflow filename | Enter (`ci.yml`) |
| Build profile | Enter (`symfony-vite`) |
| Frontend directory | Enter (`frontend`) |
| Build output | `apps/ocean-lab/dist` |
| Node/npm binary directory | Enter |
| Backend directory | Enter (`backend`) |
| Composer PHP executable/PHAR | Enter, or the path found in step 1 |
| Database name, user, host, port, password | From step 1. Nothing appears as you type the password. |
| GitHub Actions read token | Paste the token. Nothing appears as you paste. |

Expected: `Saved private configuration`, then the document root and the cron command. Polling stays off.

An invalid answer stops the tool before it saves anything, so you can run it again. A valid but wrong answer is saved, and the tool then refuses to run a second time: correct that value in `control/config.json` instead.

### 5. Add the mail settings and the database version

The configure tool writes `APP_ENV`, `APP_DEBUG`, `APP_SECRET`, `MARKET_EVENT_SEED`, `DEFAULT_URI` and `DATABASE_URL` into `shared/.env.local`. The backend also needs a mail server for confirmation and reset emails. Edit the file with an editor (not `echo`, so the password stays out of the shell history):

```bash
nano "$project_root/shared/.env.local"
```

- Add `MAILER_DSN`, for example `MAILER_DSN="smtp://USER:PASSWORD@SMTP_HOST:465"` for a cPanel mailbox. URL-encode special characters in the user and password.
- Add `MAILER_FROM="Maestrale <no-reply@SITE_DOMAIN>"`, using an address of that mailbox's domain. On preprod, name the sender `Maestrale preprod` so testers can tell the emails apart.
- Append `&serverVersion=10.6.0-MariaDB` to the `DATABASE_URL` query string, using the MariaDB version from step 1. Without it Doctrine asks the server on each connection.
- Check that `MARKET_EVENT_SEED` is there. It is the private seed of the [regional market event](economy.md#regional-market-events) schedule: a positive integer of at most 18 digits. A host configured before the seed existed has no such line. Add one with a random value, for example from `php -r 'echo random_int(1, 999999999999999999), PHP_EOL;'`. Production refuses to run with events on until it is set, and `/api/health` answers `unavailable`, so the deploy keeps the previous release. Each environment needs its own value, and preprod and production should differ so preprod does not reveal production's events. The seed is independent of `APP_SECRET`: rotating the secret after a leak leaves the economy as it is. Changing the seed redraws every coming event (events already in the feed keep their wording), so change it only on purpose, for example if it leaked. `MARKET_EVENTS=0` turns events off and keeps every market calm.

Check the permissions stayed owner-only: `ls -l "$project_root/shared/.env.local"` should show `-rw-------`.

Until `MAILER_DSN` is set, the `.env` default `null://null` discards every email, so nobody can confirm an account.

### 6. Create the domain and certificate

In cPanel's **Domains** tool, create the domain with the document root `apps/maestrale-preprod/current/public` (preprod) or `apps/maestrale/current/public` (production). Turn off the option that shares the document root with the main domain. Opening the site should show **Awaiting first deployment**.

In **Let's Encrypt SSL**, issue a certificate for this domain only, with **http-01** validation, then turn on **Force HTTPS Redirect** for it. Session cookies are marked `Secure` over HTTPS.

A 403 usually means `~/apps` can't be traversed. Check with `ls -ld ~/apps`, and if needed run `chmod o+x ~/apps`, without recursion.

### 7. Deploy once by hand

```bash
"$project_php" "$project_root/control/deploy.php" "$project_root/control/config.json" check
bash "$project_root/control/run.sh" "$project_php" deploy
"$project_php" "$project_root/control/deploy.php" "$project_root/control/config.json" status
```

Expected from `check`: `Git access works. CI for <sha>: passed`. The `deploy` command can stay quiet for several minutes, because it writes to the log. `status` should then show `"status": "success"` and a `current` release starting with that commit.

If the deploy fails, `tail -n 60 "$project_root/logs/cron.log"` and the newest file in `$project_root/logs/` say why. The placeholder page stays up. After fixing the cause, repeat with `retry` in place of `deploy`.

Then check the release:

```bash
curl -si https://SITE_DOMAIN/api/health | grep -iE '^x-release-id|status'
curl -s -o /dev/null -w '%{http_code}\n' https://SITE_DOMAIN/.env              # expect 403
curl -s -o /dev/null -w '%{http_code}\n' https://SITE_DOMAIN/composer.json     # expect 404
```

### 8. Create the first administrator

```bash
cd "$project_root/current"
"$project_php" bin/console app:user:create you@example.com "Harbour Master" --admin
```

It asks for the password twice without echoing it, and the account is confirmed straight away. Sign in at `https://SITE_DOMAIN/login`, open the admin panel, then create an ordinary account at `/register` to check that the confirmation email arrives.

### 9. Add the application cron job

In cPanel → **Cron Jobs**, add one job every 5 minutes (`*/5` in the minute field, `*` elsewhere):

```bash
printf 'cd %s/current && %s bin/console app:cron:run --no-interaction >> %s/logs/app-cron.log 2>&1\n' "$project_root" "$project_php" "$project_root"
```

Paste the printed line, with full paths. Keep the five-minute cadence for the [weather service](weather-service.md). Each tick checks one of six station groups. Half-hourly publication covers all stations. Check **Admin → Weather** after a full cycle for missing, stale or fallback points. The command records the online-players chart and the market price history and deletes expired presence rows, old audit events and used email tokens ([backend README](../backend/README.md#cron)). It skips a run while the previous one holds its lock. The site keeps working without it, but the online chart stays empty and the tables grow. The log file is not rotated: truncate it now and then, for example with `: > "$project_root/logs/app-cron.log"`.

### 10. Turn on automation

```bash
"$project_php" "$project_root/control/deploy.php" "$project_root/control/config.json" enable
printf '/bin/bash %s/control/run.sh %s poll\n' "$project_root" "$project_php"
```

Paste the printed line into cPanel → **Cron Jobs**, as a second job with all five schedule fields set to `*`. The saved command must show full paths, not `$project_root`.

### 11. Prove it end to end

Watch the log, then push a small change to the environment's branch (through a pull request into `develop` for preprod):

```bash
tail -n 0 -F "$project_root/logs/cron.log"
```

Expected: `Deployed <release id>` once CI has passed and the build has finished, and `/api/health` returns that release in `X-Release-Id`. Press Ctrl+C to stop watching. That only stops `tail`, not the deployment.

## What the server keeps ready

- **Container and autoloader.** `composer.json` asks for an optimised class map, and the production container is one file, so OPcache serves both without file lookups.
- **Shared data.** [`SharedData`](../backend/src/World/SharedData.php) writes the decoded form of each `shared/data` file, and of the checked weather regions and market rules, to `var/cache/prod/shared-data/` as PHP arrays. OPcache keeps them in shared memory, so a request does not decode or copy them. The file name depends on the source's path, size and modification time. Each release has its own `var/`, so a new release starts with an empty folder and the first requests fill it, which takes them a few hundred milliseconds longer. If the folder cannot be written, requests decode the sources as before. The command line and `dev` never use it. The PHPUnit tests do when OPcache is on, in `var/cache/test/shared-data/` ([quality.md](quality.md#local-verification)).
- **OPcache memory.** Give OPcache at least 128 MB (`opcache.memory_consumption`) when the host allows it. The shared-data files need a few megabytes of it. If OPcache is off, nothing is written.
- **Compression.** `backend/public/.htaccess` compresses JSON and text files with `mod_brotli`, or with `mod_deflate` when Brotli is missing.

[The hosting estimate](hosting-estimate.md) lists what a call costs in a local simulation. It is not a measurement of the host.

## Maintenance

Set the variables from step 1 again in each new terminal session.

| Task | Command or action |
| --- | --- |
| See what is live | `curl -si https://SITE_DOMAIN/api/health` (`X-Release-Id` starts with the commit SHA) |
| See deployer state | `"$project_php" "$project_root/control/deploy.php" "$project_root/control/config.json" status` |
| Pause deployments | Same command, ending in `disable` |
| Resume deployments | Same command, ending in `enable` |
| Rebuild a commit that failed | `bash "$project_root/control/run.sh" "$project_php" retry` |
| Roll back code | `bash "$project_root/control/run.sh" "$project_php" rollback FULL_RELEASE_ID`, with an ID from `status`. Rollback turns polling off, so run `enable` when you are ready. It does not touch the database. |
| Grant or remove an administrator | `cd "$project_root/current" && "$project_php" bin/console app:user:set-admin EMAIL` (add `--revoke` to remove). Other account actions are in the admin panel. |
| Change the mail or database password | Edit `shared/.env.local`, then `cd "$project_root/current" && APP_ENV=prod "$project_php" bin/console cache:clear` |
| Renew the token | Create a replacement with the same permission, then follow [the token procedure](https://github.com/Starbugstone/test-auto-deploy/blob/main/docs/o2switch-setup.md#4-configure-the-private-files) with `$project_root/shared/github-token` as the destination. Run `check` before revoking the old token. |

A push that changes nothing visible usually means one of these: `enabled` is false in `status`, CI failed on that commit, or that commit was already attempted and failed. `state.attempt.status` and `logs/cron.log` tell them apart. Repeated `Waiting for successful push CI` lines are normal while CI is running. Never delete a lock file.

Symfony's own errors go to `$project_root/current/var/log/prod.log`. Each release has its own `var/`, so the log of an older release stays in that release's directory until it is removed.

### Migrations and rollback

The maintainer handles database backups independently of merges and deployments. The database, `shared/.env.local` and the sessions in the database survive every deployment and rollback.

- Keep migrations compatible with the previous release. Add tables and nullable columns first. Rename or drop them in a later deployment, after the code that used them is gone.
- CI runs migrations up, down and up again. Never run `doctrine:migrations:migrate prev` on the host. The first migration's `down()` drops every table, including accounts and the audit log.
- If a migration fails before the controller switches `current`, the previous release stays live. MariaDB commits individual schema changes, so inspect what took effect and reconcile any partial changes before retrying.
- If a schema change breaks the site, pause deployments. Roll back the code only if the previous release can use the current schema. Correct the schema with a forward migration.

### Updating the controller

Deployments don't replace the files in `control/`. To install a new version, pause polling and wait for `Automatic polling disabled`, then:

```bash
git -C "$project_checkout" pull --ff-only origin main
bash "$project_checkout/scripts/o2switch/install.sh" "$project_root"
"$project_php" "$project_root/control/deploy.php" "$project_root/control/config.json" check
```

Then enable polling again. The installer keeps the configuration, the secrets and the release history.

## Where the files come from

These are copies from [`Starbugstone/test-auto-deploy`](https://github.com/Starbugstone/test-auto-deploy) at commit `9e94f20`, the same controller Tumbleworks runs. `deploy.php` and `deploy-test.php` also have later fixes for links and log files. The other files are unchanged. Fix problems there first, then copy them here:

- `scripts/o2switch/` except `config.example.json`, which names this repository and the lab's build output
- `tests/o2switch/` `deploy-test.php`, `health-test.php`, `setup-test.php`, `install-test.sh`, `setup-terminal-test.py`

A commit isn't deployed if it has a link that leads outside the repository or to nothing. Replace links from `backend/` to the rest of the repository with real files, because the controller moves `backend/` away from them.

The template's [setup guide](https://github.com/Starbugstone/test-auto-deploy/blob/main/docs/o2switch-setup.md) covers the controller in more depth, including troubleshooting. The template repository is private, so its links need your GitHub login.

These files are specific to Maestrale:

- `.github/workflows/ci.yml`: the `backend` and `hosting` jobs
- `backend/src/Controller/Api/HealthController.php`: the readiness contract. It answers 503 when the database or the `user_account` table is missing, which keeps the previous release live.
- `backend/public/.htaccess`: blocks dotfiles, serves the lab's `index.html` at `/`, passes Let's Encrypt challenges and sends everything else to Symfony. It also compresses scripts, styles and data, and lets browsers keep the files whose name or `?v=` address changes with their content for a year.
- `tests/o2switch/site-build.php` and the `deploy-test` target in the `Makefile`
