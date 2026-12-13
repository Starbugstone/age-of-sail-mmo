# Backend: Symfony API and admin panel

Symfony 7.4 LTS on PHP 8.3 and MariaDB 10.6, served by Apache in the local Docker stack and on O2switch shared hosting. PHP 8.3 is the hosting account's single PHP version, so the backend stays on Symfony 7.4 until the account moves to 8.4 or later ([decision](../docs/decisions.md#2026-12-13--backend-on-symfony-74-lts-and-php-83)). It currently provides player accounts, an admin panel and an interim presence report. The game client, economy and server-approved movement are later milestones ([roadmap](../docs/roadmap.md)).

## Run it locally

From the repository root:

```sh
make init build up        # MariaDB, Apache/PHP and Mailpit
make install migrate      # Composer packages, then the dev and test schemas
make admin EMAIL=you@example.com NAME="Harbour Master"   # asks for a password
```

| URL | What |
| --- | --- |
| http://127.0.0.1:8600/login | Sign in. `/account` is the player's dashboard; administrators also see **Open the admin panel** |
| http://127.0.0.1:8600/register | Create a player account |
| http://127.0.0.1:8602/ | Mailpit: confirmation and reset emails |
| http://127.0.0.1:8600/api/health | Readiness, `{"status":"ok"}` |

`make simulate` sails test captains (`test-captain-NN@example.test`) for two minutes so the world view has something to show. It refuses to run outside `APP_ENV=dev`. `make cron` runs the housekeeping command once.

Before pushing backend changes, run `make backend-check`: Composer validation, PHP-CS-Fixer, PHPStan level 8, the Symfony lints and PHPUnit. `make deploy-test` builds the committed `HEAD` with the [deployment controller](../docs/deployment.md) and checks the release.

## Layout

| Path | Holds |
| --- | --- |
| `src/Account/` | Sign-up, confirmation, password reset and administrator actions. No HTTP types. |
| `src/Presence/` | Presence report rules (pure), the DBAL store and the service |
| `src/Audit/` | Audit log writer and event names |
| `src/Admin/Stats.php` | Read-only figures for the overview |
| `src/World/WorldMap.php` | Reads the shared chart and settlements from `../shared/data` |
| `src/Security/` | User checker, JSON login responses, entry point, sign-in audit |
| `src/Http/` | API error body, CSRF guard for the JSON API, security headers, rate limits |
| `src/Controller/{Api,Web,Admin}/` | Thin controllers over the services above |
| `src/Command/` | `app:user:create`, `app:user:set-admin`, `app:cron:run`, `app:dev:simulate-presence` |
| `templates/`, `public/ui/` | Account and admin pages, one stylesheet, the world-view script |

The deployment copies the ocean lab build into `public/`, so `/` serves the browser demo and Symfony answers `/api`, `/admin` and the account pages (`public/.htaccess`).

## Accounts

- Email and password. Addresses are stored trimmed and lower-cased. Captain names are 3–24 characters and unique without regard to case (MariaDB collation).
- Passwords: at least 10 characters, hashed with Symfony's `auto` hasher. No external breach lookup.
- A new account must confirm its address before signing in. The link is valid for 48 hours. A reset link is valid for one hour. Both are single-use; the database stores only their SHA-256.
- The confirmation page asks for a button press, so mail scanners that open links do not use the token.
- Sign-up and reset requests give the same answer whether or not the address has an account. If someone signs up with a registered address, its owner receives an email with a sign-in and reset link.
- Sign-in is throttled to 5 attempts per minute per address and client IP. Sign-up is limited to 5 per hour per IP; verification and reset emails to 3 per hour per IP and per address. State lives in the filesystem cache.
- `User::$sessionVersion` ends every session of an account when it changes: suspension, password reset, password change, role change, the administrator's **End all sessions** and the player's **Sign out on all devices** increment it, and the next request of an old session is anonymous.
- Every request also reloads the account and ends the session if it is suspended or unconfirmed, even when the database was changed by hand. `User::isEqualTo()` does this; Symfony 8's `user_checker_on_refresh` option would, but Symfony 7.4 lacks it.
- Emails are sent during the request (no queue worker on shared hosting). A failed send is an error the user can retry.

### Account dashboard

`/account` is the signed-in player's page. It shows the captain name, email, status, sign-up date and last sign-in (UTC), a **Play** button to `/`, and the admin panel link for administrators. It reads only `user_account` and `audit_event`. The template renders a **Your captain** section (`templates/account/_captain.html.twig`) only when the controller passes a `captain` variable; the captain slice will fill it.

- **Change password** (`/account/password`) asks for the current password and a new one of at least 10 characters. The password, the session version and the `account.password_changed` audit row commit in one flush. Every other session ends. The browser that made the change stays signed in, because its session is saved with the new password and session version, and it gets a new session id. A wrong current password changes nothing and writes `account.password_change_failed`. No email is sent yet.
- Password changes are limited to 5 attempts per 15 minutes per account, counted whether or not they succeed, so a stolen session cannot guess the current password quickly. Over the limit the page answers 429.
- **Sign out on all devices** (`POST /account/sessions/end`) increments the session version, writes `account.sessions_ended` and signs out the current browser too.
- Both forms carry a CSRF token; a missing or wrong token is a 403 and changes nothing.
- Two concurrent changes on one account each check the old password and the last write wins. A lost increment of the session version still changes its value, so old sessions end either way.
- **Recent account activity** lists the last 10 audit rows whose subject is the account (`idx_audit_subject`), as a UTC time and a fixed sentence per event type (`App\Audit\AccountActivity`). Event types without a sentence, such as `presence.rejected_jump`, are not listed.
- The player view shows no IP address, not even a truncated one, no audit context (suspension reason, failure reason) and no name of the administrator who acted. Reasons: anyone who gets into an account, for example on a shared computer or with a stolen session, would otherwise read where the owner signs in from; a truncated address still gives the provider and region; and IP retention is still an open privacy decision. The times are enough for a player to spot a sign-in they did not make. Administrators see addresses in the admin log.
- Rows where the account is only the actor are administrator actions on other accounts. They stay in the admin log, so the dashboard never shows another player's data.

## Sessions and CSRF

Sessions live in the `sessions` table through `PdoSessionHandler` with `lock_mode` 0 (no row lock), so a presence poll never waits behind another request of the same player. The session holds the security token, CSRF tokens and flash messages. A lost concurrent write of those is harmless, and unchanged sessions only update their timestamp. The cookie is `HttpOnly`, `SameSite=Lax` and `Secure` over HTTPS. Idle sessions expire after 12 hours.

Browser forms use Symfony CSRF tokens. The JSON API (`/api/*`) is cookie-authenticated, so `ApiRequestGuard` rejects a state-changing request unless its body is `application/json` and, when the browser sends `Origin` or `Sec-Fetch-Site`, it comes from this origin. Pages send a `Content-Security-Policy` that allows scripts and styles from this origin only.

## Presence and the world view

`POST /api/v1/presence/sync` accepts `{sceneId, x, z, headingDeg, speedKn?}` from a signed-in player and answers with server time, the lease end and the next poll delay. **The position is reported by the client.** It is stored for the admin world view only and no gameplay rule reads it. Server-approved movement plans ([presence design](../docs/presence.md)) will replace it.

| Rule | Value (tuning default) |
| --- | --- |
| Scenes | `sea:lab-region` (world metres inside the chart bounds) or `port:<settlement id>` (town metres, within 2 km) |
| Lease | 35 s after the last report; reads ignore expired rows |
| Stored reports | at most one per 3 s per player; extra reports answer `throttled` |
| Request rate | token bucket, 10 requests then 5 per 10 s per player |
| Jump check | same scene and live lease: distance ≤ 60 m/s at sea (15 m/s in port) × elapsed time + 50 m |

A rejected jump keeps the last plausible position and its time, extends the lease and counts the rejection. The first rejection in a lease writes one `presence.rejected_jump` audit row. Because the allowed distance grows with time, a real relocation is accepted later. A scene change or an expired lease starts fresh without a jump check.

Each report locks the player's row (`SELECT … FOR UPDATE`) in a short transaction, so two tabs cannot interleave. No other row is locked. Signing out deletes the row.

The world view page polls `/admin/world/players.json` every 3 s with one request in flight. It pauses while the tab is hidden and backs off to 30 s after errors. The response lists at most 500 live players with name, scene, position, heading, speed and report time; it carries no email or IP. Players in a port scene are drawn around that harbour.

## Audit log and statistics

`audit_event` records sign-ins, failed and throttled sign-ins, sign-outs, sign-ups, confirmations, reset requests and resets, password changes and refused changes, **Sign out on all devices**, every administrator action, console account commands and rejected position jumps, with UTC time and client IP. A failed sign-in on an unknown address is logged without the address. Deleting an account sets its user columns to NULL and keeps the captain name in `subject_label`. Rows older than 90 days are deleted by the cron command. IP retention is a privacy decision still open before launch ([roadmap](../docs/roadmap.md#m3--playable-closed-alpha)).

The overview counts accounts, sign-ins and live players with indexed range queries. Peak and history of online players come from `online_sample`, one row per cron run.

## Administrator actions

Suspend (with a reason), lift a suspension, grant or remove the administrator role, end all sessions, mark an email confirmed, email a reset link and delete an account (type its address to confirm). Each change and its audit row commit in one flush. An administrator cannot suspend, demote or delete their own account, and `app:user:set-admin --revoke` refuses to remove the last administrator.

## Cron

`bin/console app:cron:run` records an online sample and deletes expired presence rows (older than one day), audit rows and samples past retention, and used or expired email tokens. Deletes on the audit log run in batches of 5,000. A `flock` lock skips a run while the previous one is active. Correctness never depends on it: every read filters expired leases and tokens itself. Suggested schedule: every 5 minutes ([deployment](../docs/deployment.md#9-add-the-application-cron-job)).

## Time

`Kernel::boot()` sets PHP's default time zone to UTC. The Docker image keeps `Europe/Paris` on purpose, so code that relies on the host default fails locally. Presence times are integer UTC milliseconds; other times are `DATETIME` columns written in UTC.

## Migrations and rollback

`src/Migrations/Version20261213091402.php` creates every table. Its `down()` drops them all, including accounts and logs, so treat it as a development tool. On the host, a code rollback does not run `down()`: the previous release runs against the newer schema. Back up the database before a deployment that adds a migration, and keep new migrations additive (new tables or nullable columns) so the previous release still works. CI applies, rolls back and re-applies the migrations on MariaDB 10.6.

## Failure and reconnect cases

| Case | Behaviour |
| --- | --- |
| Database down | `/api/health` answers 503 `{"status":"unavailable"}`; the deployment controller keeps the previous release |
| Mail server down | Sign-up commits the account, then the send fails with a 500; **Resend confirmation email** retries |
| Tab sleeps or closes | The lease expires after 35 s and the player leaves the world view |
| Second tab | Both tabs share the session; reports are serialised by the row lock and throttled together |
| Session ended by an administrator, a password change elsewhere or **Sign out on all devices** | The next request is anonymous: 401 from the API, redirect to `/login` for pages |
| Concurrent sign-ups with the same name or address | The unique index rejects the second; the API answers `display_name_taken` |
