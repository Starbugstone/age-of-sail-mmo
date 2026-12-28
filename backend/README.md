# Backend: Symfony API and admin panel

Symfony 7.4 LTS on PHP 8.3 and MariaDB 10.6, served by Apache in the local Docker stack and on O2switch shared hosting. PHP 8.3 is the hosting account's single PHP version, so the backend stays on Symfony 7.4 until the account moves to 8.4 or later ([decision](../docs/decisions.md#2026-12-13--backend-on-symfony-74-lts-and-php-83)). It currently provides player accounts, an admin panel, an interim presence report, server movement and the server-owned captain (purse, hold, ship, look) with its command runner, ledger and the Mediterranean quay markets (`/api/v1/markets/{port}`, the only trade path). Later milestones: [roadmap](../docs/roadmap.md).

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

Before pushing backend changes, run `make backend-check`: Composer validation, PHP-CS-Fixer, PHPStan level 8, the Symfony lints, the [migration round trip](tests/migrations.sh) and PHPUnit. `make deploy-test` builds the committed `HEAD` with the [deployment controller](../docs/deployment.md) and checks the release.

## Layout

| Path | Holds |
| --- | --- |
| `src/Account/` | Sign-up, confirmation, password reset and administrator actions. No HTTP types. |
| `src/Presence/` | Presence report rules (pure), the DBAL store and the service |
| `src/Captain/` | Captain state (pure value), shared-data catalogue, look validation, the DBAL store, the service and the account-page query. No HTTP types. |
| `src/Economy/` | Command runner, `Command`/`Effects`/`Rejection` values, ledger writer and audit, input checks, rules version, and the island-lab catalogue (`Rules\EconomyCatalogue`) the captain reads. No HTTP types. |
| `src/Audit/` | Audit log writer and event names |
| `src/Settings/` | Run-time game settings (the guest play switch), DBAL reads and writes, audited changes |
| `src/Admin/CaptainStores.php` | Sets a captain's silver and hold |
| `src/Admin/Stats.php` | Read-only figures for the overview |
| `src/World/WorldMap.php` | Reads the shared chart and settlements from `../shared/data` |
| `src/Security/` | User checker, JSON login responses, entry point, sign-in audit |
| `src/Http/` | API error body, CSRF guard for the JSON API, security headers, rate limits |
| `src/Controller/{Api,Web,Admin}/` | Thin controllers over the services above |
| `src/Command/` | `app:user:create`, `app:user:set-admin`, `app:cron:run`, `app:dev:simulate-presence`, `app:economy:audit` |
| `templates/`, `public/ui/` | Account and admin pages, one stylesheet, the world-view script |

The deployment copies the ocean lab build into `public/`, so `/` serves the browser demo and Symfony answers `/api`, `/admin` and the account pages (`public/.htaccess`).

## Accounts

- Email and password. Addresses are stored trimmed and lower-cased. Captain names are 3–24 characters and unique without regard to case (MariaDB collation).
- Passwords: at least 10 characters, hashed with Symfony's `auto` hasher. No external breach lookup.
- A new account must confirm its address before signing in. The link is valid for 48 hours. A reset link is valid for one hour. Both are single-use; the database stores only their SHA-256.
- The confirmation page asks for a button press, so mail scanners that open links do not use the token.
- Sign-up and reset requests give the same answer whether or not the address has an account. If someone signs up with a registered address, its owner receives an email with a sign-in and reset link.
- Sign-in is throttled to 5 attempts per minute per address and client IP. Sign-up is limited to 5 per hour per IP (50 in the local `dev` stack, whose browser journeys register one account each from one IP); verification and reset emails to 3 per hour per IP and per address. State lives in the filesystem cache.
- `User::$sessionVersion` ends every session of an account when it changes: suspension, password reset, password change, role change, the administrator's **End all sessions** and the player's **Sign out on all devices** increment it, and the next request of an old session is anonymous.
- Every request also reloads the account and ends the session if it is suspended or unconfirmed, even when the database was changed by hand. `User::isEqualTo()` does this; Symfony 8's `user_checker_on_refresh` option would, but Symfony 7.4 lacks it.
- Emails are sent during the request (no queue worker on shared hosting). A failed send is an error the user can retry.

### Account dashboard

`/account` is the signed-in player's page. It shows the captain name, email, status, sign-up date and last sign-in (UTC), a **Play** button to `/`, and the admin panel link for administrators. It reads `user_account`, `audit_event` and the player's own captain through the read-only `App\Captain\CaptainQuery`. **Your captain** (`templates/account/_captain.html.twig`) shows the purse, the active hull and its hold capacity, owned hulls and outfits with their acquisition time, the hold (units, mass, used and total kg), the entrepôt (slots used of 18) and the last 20 receipts with their silver change ("Bought 5 grain at Venice"). Without a captain it says "Start the game to commission your captain."

- **Change password** (`/account/password`) asks for the current password and a new one of at least 10 characters. The password, the session version and the `account.password_changed` audit row commit in one flush. Every other session ends. The browser that made the change stays signed in, because its session is saved with the new password and session version, and it gets a new session id. A wrong current password changes nothing and writes `account.password_change_failed`. No email is sent yet.
- Password changes are limited to 5 attempts per 15 minutes per account, counted whether or not they succeed, so a stolen session cannot guess the current password quickly. Over the limit the page answers 429.
- **Sign out on all devices** (`POST /account/sessions/end`) increments the session version, writes `account.sessions_ended` and signs out the current browser too.
- Both forms carry a CSRF token; a missing or wrong token is a 403 and changes nothing.
- Two concurrent changes on one account each check the old password and the last write wins. A lost increment of the session version still changes its value, so old sessions end either way.
- **Recent account activity** lists the last 10 audit rows whose subject is the account (`idx_audit_subject`), as a UTC time and a fixed sentence per event type (`App\Audit\AccountActivity`). Event types without a sentence, such as `presence.rejected_jump`, are not listed.
- The player view shows no IP address, not even a truncated one, no audit context (suspension reason, failure reason) and no name of the administrator who acted. Reasons: anyone who gets into an account, for example on a shared computer or with a stolen session, would otherwise read where the owner signs in from; a truncated address still gives the provider and region; and IP retention is still an open privacy decision. The times are enough for a player to spot a sign-in they did not make. Administrators see addresses in the admin log.
- Rows where the account is only the actor are administrator actions on other accounts. They stay in the admin log, so the dashboard never shows another player's data.

## Sessions and CSRF

Sessions live in the `sessions` table through `App\Http\SessionHandler` (Symfony's `PdoSessionHandler`) with `lock_mode` 0 (no row lock), so a presence poll never waits behind another request of the same player. The session holds the security token, CSRF tokens and flash messages. A lost concurrent write of those is harmless. An unchanged session is not written: a session in use is stored again every two minutes (`metadata_update_threshold`), which moves its expiry, so a poll of a sailing tab writes nothing. The cookie is `HttpOnly`, `SameSite=Lax` and `Secure` over HTTPS. Idle sessions expire after 12 hours.

Browser forms use Symfony CSRF tokens. The JSON API (`/api/*`) is cookie-authenticated, so `ApiRequestGuard` rejects a state-changing request unless its body is `application/json` (at most 8 KiB, else 413) and, when the browser sends `Origin` or `Sec-Fetch-Site`, it comes from this origin (`Origin: null` does not). `security.yaml` denies everything under `/api/v1/` to anonymous requests except `/api/v1/auth/`; the controllers also carry `#[IsGranted]`, and a test sends an anonymous request to every API route. Sign-in issues a new session id, and a signed-out session cookie is dead. Pages send a `Content-Security-Policy` that allows scripts and styles from this origin only.

## Presence and the world view

**Who is online.** The admin reads "online" from the movement lease, not from presence reports: an account is online while a game tab sailing the shared sea keeps a live `movement_actor` lease, which every movement sync renews (lease 50 s, renewed at least every 20 s; `shared/data/sailing/movement.json`). The account page lists its live captains, at sea or in port (a docked ship keeps a town walk), and when the lease was last renewed. The overview's **Players online** tile and the cron's `online_sample` row count accounts with a live lease (an account sailing several captains counts once, at sea if any of them is) and show guests separately. A captain on an offline voyage is not online; the **Captains** table shows where its ship is. The reads are `App\Admin\MovementWorldView::liveForUser()` (the `user_id` index) and `countLive()` (the `(scene_id, lease_until_ms)` index), without locks.

The interim presence report below predates movement sync. No game build sends it since the shared sea moved to `/api/v1/movement/sync`, so its table stays empty in play and the world view's **players** layer shows only what `make simulate` reports.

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

## NPC fleet and town markets

**NPC fleet** opens on the **Fleet chart**. It draws all merchant routes, with thicker lines for routes that carry more ships (a text key gives the ranges). Select a route on the chart, or pick one by port in the panel. Its live ships then appear on the chart and in the panel table. Select a ship marker or **Show** to follow it. Pan to stop following and use **Follow** to resume. `?lane=N` and `?npc=N` link to a route or ship. The chart loads the route lines and current ship counts once from `/admin/fleet/routes.json` (ETag, two grouped count queries). After that it polls only the selected route through `/admin/fleet/positions.json`, every few seconds with one request in flight, paused while the tab is hidden. It never loads the whole fleet's positions. The feed uses the same server positions as sailing sync. **World view** can still track one route or ship next to the players.

**Changed ships** lists every merchant an administrator created, edited or removed, newest change first, 50 per page, filtered by status. Built-in ships that were never changed appear only on the chart. Find any ship by number or full name from the chart panel.

Use **Create NPC** or **Edit** to set name, hull, usual route and whether the merchant trades. Reassignment moves the ship to the first port and starts a fresh round trip. A name or hull change preserves progress. **Delete NPC** requires a separate confirmation and leaves a tombstone so scheduled ships stay removed. These controls cover merchant vessels. Town pedestrians follow shared local routines.

In **Town markets**, choose any town to inspect seven commodities and adjust one at a time. Prices are integer soldi. The game recalculates the buy and sell quote after saving. **Reset** restores the original reserve and pricing policy, including projected trade for the current period. Admin forms require the admin role and a CSRF token. Every change commits with an entry in **Logs**. See [market locks and recovery](../docs/economy.md#administrative-changes).

## Captain

Each account has at most one captain, created by `POST /api/v1/captain` ([API](../docs/api.md#captain)). The server owns everything about it; the game may cache the JSON but never sends state back. Authority split: [decision](../docs/decisions.md#2026-12-13--server-owned-captain-and-interim-berth).

| Table | Holds |
| --- | --- |
| `captain` | One row per account (unique `user_id`, cascade on account deletion): purse in integer soldi (CHECK ≤ 10^12), active hull, look JSON, guide flag and counters, `revision` (+1 per committed change) |
| `captain_cargo` | `(captain, store, commodity) → units, cost_minor`, store `hold` or `entrepot`; zero rows are deleted (CHECK units > 0). `cost_minor` is the [average-cost basis](../docs/economy.md#average-price-paid), NULL for cargo from before it was kept |
| `captain_ship_item` | Owned hulls and outfits with the price paid; the starter hull at 0 |
| `captain_berth_claim` | RETIRED: the island lab's client-claimed mooring. Kept as an unused table (no destructive migration); nothing reads or writes it since the berth endpoint was removed |
| `action_receipt` | One row per applied command with a key: `(captain, command_id)` unique, SHA-256 request hash, the response body |
| `ledger_entry` | Append-only silver and cargo movements with `balance_after` and a counterparty (`grant:start`, `market:<id>`...) |

- Ids of hulls, items, commodities and settlements are validated against `../shared/data` (`CaptainCatalog`), not SQL foreign keys. `app:economy:audit` reports unknown ids.
- The starting purse (`lab-trade.json startingPurseMinor`) and the starter hull (the one hull `lab-shipyard.json` prices at 0) come from server data only. Creation writes the captain row, the starter hull, receipt `server:create` and one `grant:start` ledger row in one transaction. The first quay-market order creates the captain the same way when the account has none (grant from `coastal-markets.json`).
- A look is validated against `shared/data/captain/wardrobe.json`, which the game also reads. Look and guide changes write no receipt and no ledger row.
- The rules version is the first 12 hex digits of SHA-256 over `"<path>\n<sha256 of the file>\n"` for each rules file in path order (`CaptainCatalog::RULES_FILES` plus `ships/*.json`). A write with a different `X-Rules-Version` header gets 409 `rules_changed`; no header passes.
- **Quay markets** (`MarketController`, `App\Market\MarketService`, [API](../docs/api.md#markets), [rules](../docs/economy.md#server-and-recovery)) are the only trade path. `GET /api/v1/markets/{port}/leads` ranks the best buyers for each good from the account’s market book (`App\Market\MarketLeads`, [trade leads](../docs/economy.md#trade-leads)). Position, lease, hull and sails come from the server's movement plan, never from the client. The island lab's economy endpoints (`EconomyController`: trades, transfers, shipyard orders, receipts) and the client-claimed `POST /api/v1/captain/berth` were removed on 2026-12-13 because they debited the same purse from the island price book on a client-trusted berth ([decision](../docs/decisions.md#2026-12-13--server-owned-captain-and-interim-berth)); `RemovedIslandRoutesTest` keeps them answering 404.
- `CaptainCatalog` delegates commodities, the shipyard and the starting purse to `EconomyCatalogue`, so one parser reads them.
- Account deletion and a [progress reset](../docs/captains.md#starting-over) remove every captain table, receipts and ledger included. Cheater evidence goes with it; this is accepted for alpha. Keep receipts and ledger rows otherwise; retention is decided with IP retention before launch.

## Command runner

`App\Economy\CaptainCommandRunner` runs every captain write in one short DBAL transaction (InnoDB REPEATABLE READ, every read that matters is a locking read):

1. `SET SESSION innodb_lock_wait_timeout = 5` (`app.economy.lock_wait_seconds`), then BEGIN.
2. Creation only: `INSERT … ON DUPLICATE KEY UPDATE id = id` of the captain row, so a duplicate waits on the unique key and then does nothing.
3. `SELECT * FROM captain WHERE id = ? AND user_id = ? FOR UPDATE` for the request's captain: the one a game tab names in `X-Maestrale-Captain` (quay markets, [tabs](../docs/captains.md#tabs)), else the account's default captain (`user_account.active_captain_id`, a plain read). The lock root. No captain: 404 `captain_missing`.
4. Re-read `user_account.suspended_at` (plain read): suspended since sign-in gives 403 `account_suspended`.
5. With a key: look up `action_receipt (captain_id, command_id)` using `FOR UPDATE` under the root lock to see concurrent commits. Same hash: replay the stored response. Other hash: 409 `idempotency_conflict`.
6. Ship items and cargo `FOR UPDATE`, in that order.
7. `Command::decide(CaptainState, CaptainCatalog, nowMs)`, pure, returns a `Rejection` (nothing written) or `Effects`. `Effects` refuses to exist unless its ledger lines sum to its purse and cargo changes, per account and asset.
8. Write the captain rows (revision + 1), insert the receipt, append ledger lines with running `balance_after`, COMMIT.

A deadlock or lock wait timeout (`RetryableException`) rolls back the attempt. The runner makes at most 3 attempts with 20–80 ms of random jitter between them, then answers 503 `busy` with `Retry-After: 1`; the client retries with the same key. Rejected commands are not stored, so a retry is evaluated again ("applied at most once"; a rejection changed nothing). Rate limits and input validation run before step 1, so a 429 or 422 never takes a lock.

### Lock order

Every writer, present or future, takes locks in this order:

0. `user_account`, only when creating a captain ([several captains](../docs/captains.md#locks)) or [resetting an account's progress](../docs/captains.md#starting-over). An administrator's change of a captain's [silver and hold](../docs/captains.md#silver-and-hold-set-by-an-administrator) takes a shared lock on both accounts there, because its audit row refers to them. Every other transaction reads it without a lock. Next come `fleet_standing` for signals, tolls and story choices that can move it, and `fleet_bank` for bank operations.
1. `captain` rows, by `captain.id` ascending when there are several.
2. The captain's `movement_actor` row. Market orders, transfers, fishing, refits, repairs and bank transactions lock `movement_voyage` next. Tolls and [faction signals](../docs/piracy.md#shared-sea-settlement) lock the voyage and check any current duel. Tolls lock the patrol row before checking a new demand's assignment. Signals and [NPC fights](../docs/npc-combat.md#transactions-and-recovery) verify the target's latest `merchant_assignment` revision and any escort revision under lock, in ascending crew ID order.
3. `captain_ship_item`.
4. `captain_cargo`, hold before entrepot, commodity ascending.
5. Shared economy rows (`port_stock`), by natural key. [Duel orders](../docs/duels.md#transactions-and-operations) acquire both captain locks in ascending order, both movement rows and both voyage rows in that order, then each captain’s items and cargo, then duel headers by ID. [Kraken orders](../docs/pve.md#locks-accounting-and-rollback) lock the encounter header and its current participants by actor ID after cargo. A movement-only request takes the owner’s actor and voyage locks, any required duel lock, then any Kraken lock. Payment runs in a separate transaction under one captain lock and rechecks the unpaid settlement.
   An order in a [town in crisis](../docs/town-crises.md#storage-and-locks) then locks its `town_crisis` row. A counted sale locks the fleet's `town_crisis_help` row after step 8, always while it holds the crisis row.
6. Inserts: `action_receipt`, then `ledger_entry`.
   Orders about [officers](../docs/ships-company.md#storage-and-locks) and the wages paid at docking follow steps 1 to 6 without step 5. Officers live in the captain row, so they add no lock.
7. The captain's [`captain_story`](../docs/stories.md#storage-and-locks) row. A choice locks it before the inserts of step 6, in a transaction that touches no shared economy row. A sale that earns the thanks of a town locks it last, after the log. Both are safe, because every transaction that takes a captain's story and log already holds that captain's row or their ship's, and such a sale holds both.
   Orders about [commissions](../docs/commissions.md#storage-and-locks) lock the log row of step 8 before the inserts of step 6. That is safe for the same reason. Two transactions lock more rows after a log. A sale to a town in crisis locks `town_crisis_help`, then `captain_story` for the thanks. A friendly hail with news writes the fleet's `market_book_entry` of that port. It holds its own ship before the log, and a docking, which writes the entry before its log, holds its own ship too. So neither waits for a log that the other holds.
8. The captain's [`captain_log`](../docs/captains-log.md#storage-and-locks) row, last but for the thanks of step 7.

`user_account` is read without a lock inside the transaction, because an account deletion or a progress reset locks `user_account` before `captain`. There are two exceptions. An administrator's [edit of a captain's silver and hold](../docs/captains.md#silver-and-hold-set-by-an-administrator) takes a shared lock on both accounts before the captain, because its audit row refers to them. A fleet's first sale to a town in crisis needs its account late: the new `town_crisis_help` row checks the account through a foreign key. If that account is being deleted or reset at the same moment, the database ends one of the two, and the retry of a sale then finds no captain.

### Hull settlement

Every signed-in NPC pursuit and repair serialises on the ship’s `movement_actor` row. Starting a pursuit reads the owned hull under the existing inventory locks. The private duel record carries live hit points through every accepted command, poll and rejoin. A movement request locks the actor, voyage and duel. The first update with `resolved_ms IS NULL` that finishes a new pursuit also updates the matching `captain_ship_item` if its damage changed. A combat order already holds that item lock. Movement never takes a new captain lock to record damage. A failure rolls back the result and condition together.

After filtering by distance and capping the roster, sync reads exterior wear for visible captains in a single unlocked query. The query joins movement actor IDs to the owned hull’s composite key and returns only a severity band for visibly damaged ships.

If the owner never returns, cron checks at most 25 expired records. Each unresolved pursuit gets a short transaction locking its actor before the duel, skipping busy actors. It advances the stored plans only through the earliest fight limit or lease expiry and settles the same way as rejoin. Pruning can then remove the finished replay. A crash between settlement and pruning leaves a finished fight for the next run.

If the owned hull no longer matches the recorded starting condition, cron rolls back that pursuit, logs its ID and continues with the other replays. Reconcile the item and the pursuit against the captain's receipts. Cron defers failed records for an hour so even a full batch of failures cannot starve later replays. Only the expired replay index moves, to 23 hours before the run. The fight times in the saved state stay intact, the fight remains expired and a rejoin can retry settlement immediately.

A [repair order](../docs/api.md#hull-condition-and-repairs) locks the captain, checks a possible replay, then locks the movement actor, voyage, items and cargo as for a refit. It reads the exact condition and revision again under lock. One commit covers the owned hull, purse, permanent receipt and ledger debit. Port stock and sailing plans stay unchanged. A competing quote uses its own command ID and fails if another repair reached the hull first.

### Ledger invariants

`app:economy:audit` checks captains in keyset batches of 500 (`--batch`) and exits 1 on any problem; suggested schedule: daily. The functional tests run the same checks after each captain test.

| # | Invariant |
| --- | --- |
| 1 | `captain.purse_minor` = Σ `delta` of `purse`/`silver` lines |
| 2 | each `captain_cargo.units` = Σ `delta` of that store and commodity (missing row = 0) |
| 3 | a market receipt moves `−total` silver and `+units` of its commodity into the hold on a buy (`+total`, `−units` on a sale), with `market:<settlementId>` as counterparty on every line, and nothing else; a receipt that carries the captain's `maxTotal` or `minTotal` never breaks it |
| 4 | each commissioned captain owns the free starter hull and exactly the [refits](../docs/economy.md#mediterranean-shipyards) on their receipts. Each refit has one matching debit and one item at the price paid |
| 5 | silver comes from `grant:start`, [an administrator](../docs/captains.md#silver-and-hold-set-by-an-administrator) (`admin_stores` receipts against `admin`, each line as its receipt states, also for the hold), market sales, [outpost sales](../docs/economy.md#outpost-provisions), faction rewards and Kraken victories. Each `kraken_prize` receipt has one positive whole-silver purse line matching the receipt against `grant:kraken`. A `kraken_ammo` or `duel_ammo` receipt debits one powder and one shot from the hold against `sink:kraken` or `sink:duel` respectively. Each paid signal has one positive `signal:<action>` line matching the silver on its receipt. Unpaid signals have none. A pirate toll removes purse silver or hold units against `sink:toll`. Silver pays for `market:*` goods, `shipyard:<settlementId>` refits and `sink:repair` work. A repair has one purse debit equal to restored points times the rate on the receipt. The final purse and hull change must match. Markets and successful fishing hauls change total cargo. Each private `transfer` moves the receipt quantity between hold and entrepôt in two opposite lines with no silver change An `outpost` receipt has exactly two lines against `outpost:<id>`: its total into the purse, at least the captain's `minTotal`, and its units out of the hold. A `story` receipt has one line for its silver and one for each good, against `story:<encounter>`. A captain has one receipt per encounter, and all of them together stay within the [story budget](../docs/stories.md#the-silver-budget) |
| 6 | no balance below 0 or above 10^12, no zero cargo row (UNSIGNED columns and CHECK constraints back it) |
| 7 | each `balance_after` = previous `balance_after` + `delta` per captain, account and asset |
| 8 | once for all captains: in each [town crisis](../docs/town-crises.md#what-it-can-pay) the fleets' parts fit within the shared count, the goal is marked reached exactly when the count holds it, and no part is smaller than the sales whose receipts name the crisis and came after its row was made |

The island-lab receipt kinds (`trade`, `yard`) no longer have invariants of their own: no endpoint writes them, so any such ledger line is reported under invariant 5. They never reached a deployed database (`develop` and `main` never had the island endpoints).

The fleet bank opens at zero. Revision one must equal its delta. Every later entry must have a predecessor and its balance must reflect the change. The latest revision and balance must match the bank header independently of receipt checks. A bank with no entries must have revision zero and a zero balance. Deposits and withdrawals offset the purse, and fees and paid commissions are separate sinks.

The audit also lists hull, item and commodity ids that the shared data no longer defines.

### Captain failure cases

| Case | Behaviour |
| --- | --- |
| Response lost after commit | The client retries the same key and gets the stored receipt with the current captain |
| Double click, two tabs, duplicate creation | The second request waits on the captain row (or its unique key), then replays or re-validates |
| Lock held longer than the wait | 3 attempts, then 503 `busy`; nothing written |
| Account suspended mid-session | Next request is anonymous (401); a command already past authentication stops at step 4 with 403 |
| Shared data changed by a deploy | 409 `rules_changed` before any lock; the client reloads |
| Body over 8 KiB, unknown field, malformed JSON | 413 `payload_too_large` or 422 `invalid_input` before any lock |
| Exception after some writes | The transaction rolls back: no captain change, receipt or ledger row survives |

## Audit log and statistics

`audit_event` records sign-ins, failed and throttled sign-ins, sign-outs, sign-ups, confirmations, reset requests and resets, password changes and refused changes, **Sign out on all devices**, every administrator action, console account commands, rejected position jumps and guest-play switches, with UTC time and client IP. A failed sign-in on an unknown address is logged without the address. Deleting an account sets its user columns to NULL and keeps the captain name in `subject_label`. Rows older than 90 days are deleted by the cron command. IP retention is a privacy decision still open before launch ([roadmap](../docs/roadmap.md#m3--playable-closed-alpha)).

The overview counts accounts, sign-ins and live players with indexed range queries. Peak and history of online players come from `online_sample`, one row per cron run.

## Administrator actions

Suspend (with a reason), lift a suspension, grant or remove the administrator role, end all sessions, mark an email confirmed, email a reset link, [reset the game progress](../docs/captains.md#starting-over) and delete an account (type its address to confirm either). Each change and its audit row commit in one flush. An administrator cannot suspend, demote or delete their own account, but may reset its progress, and `app:user:set-admin --revoke` refuses to remove the last administrator.

### Game settings

`/admin/settings` holds switches that change the game without a deployment. They live in `game_setting` (`name` primary key, `value`, `updated_at` in UTC, `updated_by_id` set to NULL when that account is deleted). A missing row reads as the default.

- **Captains per player** (`captain_limit`, default 3, 1 to 20): how many captains an account may commission unless an administrator gave it its own limit on its page under Players (`user_account.captain_limit`). Changes are audited as `settings.captain_limit` and `admin.captain_limit` ([several captains](../docs/captains.md#limits)).
- **Guest play** (`guest_play`, default on): whether visitors without an account may play the online game as guests, with demo rules and no saves. `GET /api/v1/auth/session` returns it as `guestPlay` in every answer ([API](../docs/api.md#implemented-endpoints)). The page shows the state, who changed it last and when, and an On/Off choice.
- The form is a POST with a CSRF token (`admin-settings`); a missing or wrong token is a 403 and changes nothing. Only `ROLE_ADMIN` reaches the page (`access_control` on `^/admin` and `#[IsGranted]`).
- `App\Settings\GameSettings::setGuestPlay()` reads the row with `SELECT … FOR UPDATE`, writes it with `INSERT … ON DUPLICATE KEY UPDATE` and records a `settings.guest_play` audit row with the old and new value, in one transaction. Setting the current value writes nothing. Two administrators acting at once are serialised by the row lock; before the first change there is no row, so one of two concurrent inserts can deadlock, and that attempt runs once more.

## Cron

`bin/console app:cron:run` records an online sample and deletes expired presence rows (older than one day), audit rows and samples past retention, and used or expired email tokens. Once per half-hour market tick it also records the [market price history](../docs/economy.md#price-history): one row per line whose public price moved or that traded, pruned to `app.market.history_ticks`. Deletes on the audit log run in batches of 5,000. A `flock` lock skips a run while the previous one is active. Correctness never depends on it: every read filters expired leases and tokens itself. Suggested schedule: every 5 minutes ([deployment](../docs/deployment.md#9-add-the-application-cron-job)).

## Time

`Kernel::boot()` sets PHP's default time zone to UTC. The Docker image keeps `Europe/Paris` on purpose, so code that relies on the host default fails locally. Presence times are integer UTC milliseconds; other times are `DATETIME` columns written in UTC.

## Lock order

Every transaction that locks more than one row takes them in this order, so two requests never wait on each other in a cycle: `user_account` (only to create a captain: a first one, or one more under the account's [captain limit](../docs/captains.md#locks); an account deletion and a [progress reset](../docs/captains.md#starting-over) lock it first too; an administrator's edit of silver and hold shares it), `fleet_standing` (signals and tolls), `fleet_bank` (transfers and paid commissions), `captain` (the lock root of a captain's mutations; an account may have several and requests act on its active one), `movement_actor`, `movement_voyage`, `pirate_toll` (tolls), `merchant_assignment` (signals and new tolls), `captain_berth_claim`, `captain_ship_item`, `captain_cargo`, then one `port_stock` row. A request takes only the rows it needs, always in this order. Market orders lock the captain, movement actor, voyage, items, cargo and stock in commodity order ([economy](../docs/economy.md)). Voyage commands lock the captain, movement and voyage; join, intent, sync and leave lock movement then voyage ([offline voyages](../docs/movement-sync.md#voyage-locks)). A [chart pin](../docs/chart-pins.md#storage-and-concurrency) write locks the captain row and nothing else. Reads for rosters and boards take no locks. Market orders and movement requests retry a deadlock at most three times; market orders also wait at most 2 s for a lock.

## Migrations and rollback

`Version20261224100000.php` adds the nullable `captain.calling` and `captain_log.work` for [commissions](../docs/commissions.md#failures-and-rollback). It is additive, and the previous release runs on it. Running it down drops both, and running it up again must wait twelve hours: experience, traits and the commission in hand are lost, silver paid stays in the ledger. The previous release's `app:economy:audit` reports `calling` receipts until the new code returns.

`Version20261223140000.php` adds the nullable `captain.company` and widens `refits` in `movement_actor` and `movement_voyage` for the [officers at work](../docs/ships-company.md#failures-and-rollback). It is additive, and the previous release runs on it. Running it down strips the officers' bits and drops the column: officers and their experience are lost, silver paid stays in the ledger. The previous release's `app:economy:audit` reports `company` and `wages` receipts until the new code returns.

`Version20261222160000.php` adds `outpost_stock` (the store left by the last sale of a good) and `outpost_sighting` (what each fleet last saw). It is additive. To roll back, pause writes and run the migration down before restoring the old code: it clears the visit of any ship lying off an outpost, which the previous release would read as a town, and drops both tables. Stores return to their unsupplied level. Silver, cargo, receipts and ledger lines stay, and the previous release's `app:economy:audit` reports the `outpost` receipts under invariant 5 until the new code returns.

`Version20261221064438.php` adds `hull_damage` and `condition_revision` to `captain_ship_item`. Defaults of zero give existing ships a sound hull. Apply before serving the new code. A pursuit already in progress has no `npc.startHull` and keeps temporary damage. Drain older workers before allowing new pursuits.

To roll back, pause writes and cron and back up the two columns with their captain and item IDs. Run the migration down before restoring the old reader. It strips `npc.startHull` from the saved private duel state and drops the two columns. This loses condition history and makes any remaining fight temporary. Reapplying starts with sound hulls unless the backup is restored. Permanent receipts, silver debits, ammunition and cargo survive. Keep the repair-aware auditor available because older builds cannot classify `sink:repair`.

`Version20261220151500.php` allows a null duel defender for a scheduled crew. Before rolling the code back, [detach private fights](../docs/npc-combat.md#transactions-and-recovery) so the previous reader sees only player duels. Running the migration down also removes the NPC fights and their replay rows. Inventory, ledger entries, permanent receipts and player duels remain.

`Version20261220110940.php` adds the duel and command receipt tables and a nullable actor reference. See the [duel rollback notes](../docs/duels.md#transactions-and-operations) for how to retain the permanent ammunition audit. The normal cron command prunes expired duels and their replay receipts.

`Version20261220074200.php` adds five encounter tables, including the per-attempt participant index, and a nullable actor reference. See the [rollback and accounting notes](../docs/pve.md#locks-accounting-and-rollback) before downgrading. Keep the economy receipts and ledger audit in place. The normal cron command advances expired hunts, retries unpaid awards and prunes old settled histories.

`Version20261216100000.php` adds `captain_chart_pin` ([chart pins](../docs/chart-pins.md#migration-and-rollback)); it is additive and its `down()` drops only that table. `Version20261214170000.php` (several captains per account) is **not additive**: it drops the unique `user_id` indexes the previous release relies on, so run its `down()` before rolling the code back; `down()` refuses while an account has more than one captain ([rollback](../docs/captains.md#migration-and-rollback)). `src/Migrations/Version20261213091402.php` creates the account, audit, presence and session tables; `Version20261213120404.php` adds the six captain tables (its `down()` drops only those). `Version20261213195000.php` adds `game_setting`; its `down()` drops the table, and guest play then reads as on again. The first migration's `down()` drops everything, including accounts and logs, so treat it as a development tool. On the host, a code rollback does not run `down()`: the previous release runs against the newer schema. Back up the database before a deployment that adds a migration, and keep new migrations additive (new tables or nullable columns) so the previous release still works. CI applies, rolls back and re-applies the migrations on MariaDB 10.6.

## Failure and reconnect cases

| Case | Behaviour |
| --- | --- |
| Database down | `/api/health` answers 503 `{"status":"unavailable"}`; the deployment controller keeps the previous release |
| Mail server down | Sign-up commits the account, then the send fails with a 500; **Resend confirmation email** retries |
| Tab sleeps or closes | The lease expires after 35 s and the player leaves the world view |
| Second tab | Both tabs share the session; reports are serialised by the row lock and throttled together |
| Session ended by an administrator, a password change elsewhere or **Sign out on all devices** | The next request is anonymous: 401 from the API, redirect to `/login` for pages |
| Concurrent sign-ups with the same name or address | The unique index rejects the second; the API answers `display_name_taken` |
