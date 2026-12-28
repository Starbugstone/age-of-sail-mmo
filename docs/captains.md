# Several captains per account

An account can own several captains (6 by default). Its first captain is the admiral. The admiral cannot be retired, transferred or replaced. Changing the default captain leaves the admiral in command of the fleet. All captains share one [fleet standing](piracy.md#fleet-standing-steps), which starts neutral. Each captain has their own ship, purse, hold, entrepôt, receipts and [chart pins](chart-pins.md). Each game tab sails one captain, so a player can sail several captains at once in several tabs, or start a long passage with one captain, close the tab and trade with another. A captain nobody is sailing stays where they were left, and one on an [offline voyage](movement-sync.md#offline-voyages) keeps sailing it.

The account also has a **default captain** (`active_captain_id`): the one a tab sails when it was opened without choosing, and the one the account page and the captain bootstrap (`GET /api/v1/captain`) show.

## The captains page

`/account/captains` (linked from `/account` and from **Captains** in the game's captain menu) shows:

- the fleet’s standing and reputation, also shown on the player’s admin page;
- a chart of the Mediterranean with a ship marker for each captain at their current position, the default one filled;
- one card per captain: where they are in words ("On a voyage, 12.4 nmi from Naples"), ship, purse, home port and commission date, with **Sail as …** (opens the game for that captain, `/?captain=ID`), **Open in a new tab** (the same link in a new tab) and **Make default**;
- the **Commission a new captain** form for choosing a name, appearance and home port while the account is under its limit.

### Captain details

Select a captain in **Your captains** on `/account`. On the captains page you can also select a ship or its name on the chart, a captain's name in the list or **Details**. Dragging the chart still pans it. Captains at the same berth have separate name labels.

The dialog shows the captain's location and status, home port, commission date, purse, appearance with colour swatches, and the fleet’s standing and reputation. It lists owned hulls and fitted outfits with their cost, hold capacity, cargo and storage by quantity, mass and average price paid per unit, and up to 20 recent receipts. The receipt and cargo tables use one read-only transaction so a trade in another tab cannot mix new quantities with earlier costs. Before the first trade it shows the starter hull, any pending grant and empty stores.

The dialog loads `GET /account/captains/{id}` once per click with `X-Requested-With: XMLHttpRequest` and gets the dialog's HTML; without JavaScript the same link opens the details as a page. The request is read-only: it changes neither the default captain nor any ship, and it opens no game. The captain row is read with the signed-in account's id in the `WHERE` clause before anything else, so a captain of another account (or none) is `404`. Reads are bounded: one captain row, one position (the captains page's voyage evaluation for one ship), one consistent snapshot of ship items and cargo, at most 20 receipts and one fleet standing row. The `captain_read` rate limit applies (`429` with a message in the dialog). The account page lists its captains from one query and reads no positions or snapshots until a captain is selected.

The dialog is a native `<dialog>`: Escape, the **Close** button or a click on the backdrop closes it, focus moves to the captain's name when the details arrive and returns to the link on close. It fills the screen on narrow phones. Motion is off under `prefers-reduced-motion`.

The page reads positions once when it loads. A ship on an offline voyage is evaluated the way other players see an away ship (bounded steps, progress cached), so a very long voyage can show its last cached step until a later load catches up. Text in the list repeats everything the chart shows.

## Commissioning

Choose your captain’s name, appearance and home port when commissioning them.

- **Name**: 3 to 24 letters, numbers, spaces, apostrophes and hyphens, starting and ending with a letter or number (the display-name rule). Other players see it over the ship, so it must differ from every other captain's name and from every other account's display name. A new account cannot register a display name a captain already uses. An account's first captain may carry the account's own display name.
- **Appearance** lets you choose a male or female captain. The figure, clothes, skin tone, hair, beard, ponytail and tricorne remain editable under **Customise** on the quay.
- **Home port**: one of the region's major ports (settlement rank 1, 32 ports today). The captain's ship first joins the sea on that port's harbour approach, bow toward the quay, within reach of its quay market (the chart spawn is Venice's approach in the same way). A test checks that every home port starts in open water.

The new captain becomes the default. Every captain starts with 30000 minor coins (300 silver) and the same starter hull. Both are handed over at the captain's first trade, so a captain commissioned before 2026-12-28 who has not traded yet receives the silver too. Captains who have traded keep the silver they have.

The page shows the [fleet bank](economy.md#fleet-bank) balance and the cost of the next captain. The first two captains are free, so a new player can sail a fleet from the start. Every later one costs 500 silver (`commissionCostMinor`, a list of tuning defaults in minor coins; the last entry repeats). The form sends the displayed fee in soldi as `expectedCost` with its command id. After locking the account and checking for replay, the server compares that figure with the cost for the current number of captains. A stale or missing quote redisplays the form without a debit or a new captain. Deposit at a rank-1 port to cover the cost. The form shows the shortfall if the balance is too low. The bank debit, captain, default selection and receipt commit together. Resubmitting the same form with the same command id returns the same captain and charges once.

### Wardrobe

The online game reads the selected captain’s outfit from `GET /api/v1/captain/look`. Saving takes the same captain row lock as trading and writes the existing JSON column. Before the first trade the wardrobe keeps revision zero, leaving the starting purse, hull, receipts and ledger untouched. After the grant, a changed outfit advances the revision once. Resending an identical outfit is a no-op. A reload reads the last saved outfit. Guests and solo voyages keep their own local selections.

Wardrobe v2 adds a `female` boolean. Earlier outfits retain their original figure. An older client saving colours without this field preserves a newer figure choice. The change needs no database migration. When rolling back, restore the matching game build and wardrobe definitions together.

### The first captain

A signed-in player whose account has no captain is sent from the game to `/account/captains?first=1` to commission one before sailing. If a client joins the sea without a captain, the server gives the account a first captain at the chart spawn (Venice) under the account's display name, as before this feature. Accounts that existed before the feature keep their captain as their first and default captain.

## Tabs

Each game tab sails one captain. The game picks it when the world loads, from, in order:

1. `?captain=ID` in the page address (the **Sail as …** links), which the game then removes from the address;
2. the captain this tab sailed before a reload (`sessionStorage` key `aos.online.tabCaptain.v1`, which is per tab);
3. the account's default captain.

Only ids in the account's captain list (`GET /api/v1/captains`) count; anything else falls through to the next choice. On same-origin requests, [the fetch wrapper](../frontend/apps/ocean-lab/src/account/captainPin.ts) sends `X-Maestrale-Captain: ID` for movement (`/api/v1/movement/…`), quay markets (`/api/v1/markets/…`), the market book (`/api/v1/market-book`), market notes (`/api/v1/market-notes`), the fleet bank (`/api/v1/bank…`), wardrobe (`/api/v1/captain/look`), inventory (`/api/v1/captain/inventory`), outposts (`/api/v1/outposts…`), the log (`/api/v1/captain/log`), officers (`/api/v1/captain/company`), commissions (`/api/v1/captain/calling`), stories (`/api/v1/captain/story/…`) and chart pins (`/api/v1/captain/pins…`).

On the server, `App\Http\CaptainPin` reads the header. It only chooses among the signed-in account's own captains: the session still decides the account, and an id that is malformed or not the account's is refused with `409 captain_unknown` before any lock or write. Without the header, a request acts on the default captain, as clients from before this feature do. Each captain has their own movement row, epoch and lease, and their own intent rate-limit bucket (`captain:ID`), so two tabs sailing two captains do not interfere. Each sees the other captain's ship on the shared sea like any other player's.

Two tabs that name the **same** captain behave as before: the newer join takes the helm and the older tab gets `superseded` ("Another tab took the helm of this ship … Reload this tab"). Reloading a tab keeps its captain.

The game does not start while the captain list cannot be read: it shows **Harbour closed** and tries again, so every tab names its captain. A guest tab sends `X-Maestrale-Captain: guest`. When somebody signs in from another tab of that browser, the old guest tab is refused with 403 `guest_signed_in`, ends its guest voyage and cannot steer the captain who signed in.

**Make default** changes only the default: tabs already open keep the captain they sail. A client that names no captain follows the default, so after the default changes its next sync or intent gets `not_joined`; its automatic re-join (`resumeEpoch`) is refused with `superseded` instead of starting the new default's ship, and a fresh start joins the new default. The previous captain's lease ends at its own expiry, as when a tab closes; a voyage they were on sails on.

Changing the default is audited (`account.captain_switched`) and listed in the account's recent activity. Only a captain of the signed-in account can be made the default (another id is 404); the form carries a CSRF token.

The admin world view lists one ship per captain with a live lease, so an account sailing two captains shows two ships; selecting the player highlights both.

## Silver and hold set by an administrator

An administrator opens a player in `/admin/users` and chooses **Edit silver and hold** beside a captain. The page sets the exact silver and the units of every good. It works for a captain in port, at sea, on an offline voyage or not yet at sea, and for the administrator's own captains.

- **One receipt.** [`CaptainStores`](../backend/src/Admin/CaptainStores.php) writes one `admin_stores` receipt with a ledger line against `admin` for each value that changed, so the [ledger audit](../backend/README.md#ledger-invariants) still adds up. The player reads "Purse or hold changed by an administrator" in their receipts. The event log keeps who did it and each value before and after (`admin.captain_stores`).
- **Never over a newer value.** The form carries the captain's revision. If the captain has traded since, nothing is changed and the page shows the new values. The same form sent twice changes the captain once.
- **The ship follows.** New cargo changes the load, and with it the speed, of a ship under way. A ship that has sailed for days without her captain is first followed to where she is now. After a very long absence that can take a second save, and the page says so. More than the hold carries is refused.
- **Cost.** Goods added here count as bought for nothing, as a catch does. Goods taken away take their share of the recorded cost with them.
- **Before the first trade** the captain receives the starting purse and hull first, then the change. A captain who is on another hull before their first trade is refused: the change would swap the ship under them. Save again once that voyage has ended and they have joined with their own ship.
- **An open game** shows the new values when the player comes back to its tab, docks or reloads. An order it sends before that is checked against the new values.

## Limits

The limit is the account's own limit when an administrator set one, otherwise the global setting:

- **Global**: `/admin/settings` → **Captains per player** (`game_setting.captain_limit`, default 6 while we test, 1 to 20). Audited as `settings.captain_limit`.
- **Per account**: the player's page in `/admin/users` → **Captain limit for this player** (`user_account.captain_limit`; empty follows the global setting). Audited as `admin.captain_limit`. The page also lists the player's captains, where they are and their purses.

Lowering a limit keeps existing captains; the account just cannot commission more. Commissioning locks the account row (`SELECT … FOR UPDATE` on `user_account`), counts its captains and inserts in one transaction, so two concurrent requests cannot pass the limit.

## Starting over

An administrator can reset a player's progress: the player's page in `/admin/users` → **Reset game progress**, confirmed by typing the account's email address. The player then starts like a new one. An administrator may reset their own account too.

| Deleted | Kept |
| --- | --- |
| Every captain, the first one included, with ship, voyage, fights, purse, hold, entrepôt, officers, callings, commissions, chart pins, log, stories, receipts and ledger | Email, password, display name, administrator role, suspension |
| The fleet's bank, standing, market book, market note offers, outpost sightings and part in a town crisis | The account's captain limit, sound settings and the choice to hide its name in market moves |
| The captains' lines in the market moves feed | The audit log |

Their names are free again at once. What the player did to the shared world stays: port stock, price history and the shared count of a [town crisis](town-crises.md#storage-and-locks). The reset cannot be undone except from a database backup.

The account's sessions end, so an open game tab stops at its next request. An administrator who resets their own account stays signed in where they do it. At the next start of the game the player commissions a first captain, free of charge and with the usual starting purse. A tab left open keeps naming a captain that is gone and gets `409 captain_unknown` until it is reloaded.

`App\Account\AdminActions::resetProgress()` does all of it in one transaction: it locks `user_account`, then [`ProgressReset`](../backend/src/Account/ProgressReset.php) deletes in the global lock order. An order already running finishes first and is deleted with the rest. A deadlock, or a captain busy for more than 2 seconds, rolls everything back and the reset runs once more. If that fails too, the page says that nothing was reset. The audit row `admin.reset_progress` commits with it and holds the number and names of the captains. The player sees "Game progress reset by an administrator" under recent activity.

A new table that points at an account must be listed in `ProgressReset::PROGRESS` or `KEPT`. `ProgressResetTest` compares both with the schema and fails otherwise. A table that points at a captain or a ship needs no entry, but must cascade, which the same test checks.

## Storage

| Column | Meaning |
| --- | --- |
| `captain.user_id` | Owner; no longer unique (`idx_captain_user`). |
| `captain.name` | The captain's name, unique (`uniq_captain_name`); null for a first captain, which sails under the account's display name. |
| `captain.home_port` | Settlement id of the first join; null for the chart spawn. |
| `user_account.active_captain_id` | The account's default captain. No foreign key: `captain.user_id` already cascades the other way, and code only sets it to a captain of the same account (`CaptainStore::activate()` and inserts). |
| `user_account.captain_limit` | The account's own limit, or null. |
| `captain.watched_goods` | Up to 8 commodity ids the captain watches in the [market moves](economy.md#market-moves) feed; null for none. |
| `captain.market_moves_seen_id` | The newest market move this captain was shown; the "while you were away" summary starts after it. |
| `user_account.market_name_hidden` | The account appears as "a merchant" in market moves instead of by its captains' names. One choice for every captain of the account (`/account`). |
| `captain_story.captain_id` | The captain whose [stories](stories.md#storage-and-locks) these are; cascades with the captain. |
| `captain_log.captain_id` | The captain whose [log](captains-log.md#storage-and-locks) this is; cascades with the captain. |
| `captain.calling` | The captain's [callings and traits](commissions.md#storage-and-locks) as JSON; null before the first commission is finished. |
| `captain.company` | The captain's [officers](ships-company.md#storage-and-locks) as JSON; null before the first is found. |
| `captain_chart_pin.captain_id` | The captain whose [chart pin](chart-pins.md#storage-and-concurrency) this is; cascades with the captain. |
| `movement_actor.captain_id` | The captain whose ship this is (unique, cascades with the captain); null for guests. `user_id` stays for the owner but is no longer unique (`idx_movement_user`). |

Rosters, the admin world view and away ships show `COALESCE(captain.name, user_account.display_name)`.

### Locks

`backend/README.md#lock-order` gains one step before the captain row: `user_account`, taken only to create a captain (`CaptainStore::seed()` for a first captain, `CaptainStore::commission()`). Account deletion and a [progress reset](#starting-over) take `user_account` before `captain`, the same order. Signals lock fleet standing before the captain. Bank transfers lock the bank before the captain. Paid commissioning locks the account before the bank. Every other transaction still reads `user_account` without a lock. Changing the default is one `UPDATE user_account` statement and takes no captain lock: a command that already locked the previous default finishes on that captain. A request that names a captain checks ownership with a plain read, then locks that captain row with `user_id` in the `WHERE` clause, so a captain of another account is never locked.

### Migration and rollback

`Version20261214170000` carries every account's captain over as its active captain and links each existing ship to its captain. A registered ship without a captain row (an account that sailed but never traded) keeps `captain_id` NULL until its account gets a captain, which adopts it.

It is **not additive**: it drops the unique `user_id` indexes on `captain` and `movement_actor` that the previous release relies on. To roll the code back, run its `down()` first. `down()` refuses while any account has more than one captain or more than one ship, so retire the extra captains before rolling back. Back up the database before deploying it ([deployment](deployment.md)).

## API

`GET /api/v1/captains` (signed in, read rate limit): `{"activeCaptainId": 12|null, "limit": 6, "captains": [{"id", "name", "active"}], "links": {"captains": "/account/captains"}}`; `activeCaptainId` and `active` mark the default captain. Read-only; commissioning and changing the default are HTML forms on the captains page. Movement, bank, market, wardrobe, inventory and chart pin requests take the optional `X-Maestrale-Captain` header ([Tabs](#tabs)). See [API](api.md#captains).

## Not done yet

- Retirement by the player has no endpoint yet. The domain guard `CaptainRoster::assertRetirable()` refuses the first captain by id. Each new captain receives a starting purse, so retirement must not make room for another free or paid one without limit: a player could commission, bank the 300 silver, retire and repeat. Count the captains ever commissioned, or take the starting purse back.
- Choosing the first captain's home port inside the game: the game sends the player to the captains page instead.
- Live positions on the captains page (it reads them once per load).
- Choosing the captain inside a running game tab: open another tab from the captains page instead.
- The captain bootstrap (`GET /api/v1/captain`) and guide command still act on the default captain. The wardrobe reads and writes the tab’s captain, including a new captain awaiting the starting grant.
