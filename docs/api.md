# API and data model

The [accounts](#accounts), the [captain](#captain) and the [interim presence report](#interim-presence-reports) are implemented in `backend/`. The rest of this page is a proposal. There are no live game endpoints in the [single-player demo](gameplay-demo.md). Accounts use email and password since the [2026-12-13 decision](decisions.md#2026-12-13--accounts-admin-panel-and-deployment); the first game endpoints will add a server-created character to the account. Restore from the server on reconnect. Client checkpoint files, lab hooks and override parameters have no role in this protocol.

For a voyage planned in port, the client can retain a pending destination. Submit the movement intent only after the server confirms the undock transition. Bind it to the new scene epoch, controlling session and current revision. On a lost response, retry the same transition idempotently or resynchronise before sending the intent. A rejected transition leaves the character docked. Exercise both orderings in the [two-browser trial](presence.md#first-two-browser-trial).

Version /api/v1; HTTPS; authenticated, server-derived character identity. Use DTO validation, bounded lists, structured errors, request IDs, idempotency for mutating business commands, and optimistic revisions where useful. Avoid client timestamps for authoritative state. Example endpoint names are provisional.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | /auth/session | Establish authenticated controlling session |
| GET | /me | Persistent ship, player, cargo, current state |
| POST | /presence/sync | Heartbeat (throttled), nearby snapshot, chat inbox, current own plan and server time |
| POST | /movement/intent | Destination or heading; return accepted server-timed segment |
| POST | /scene/transition | Server-validated dock, leave town or area entry |
| POST | /chat/messages | Send nearby text, return accepted message ID |
| GET | /ports/{id}/market | Authorized market view/last-known data |
| POST | /trades | Buy/sell at dock; quantity, commodity, side, max cost/min proceeds, idempotency key |
| POST | /gather | Validate resource, location, cooldown/tool and award |
| POST | /ships/upgrade | Validate location, funds, recipe; atomic update |
| POST | /auth/logout | Revoke presence and session |

Example sync response (illustrative; JSON timestamps in UTC or integer milliseconds, choose one consistently):

```json
{
  "serverTimeMs": 1796652000000,
  "sceneId": "port:athens",
  "sceneEpoch": 8,
  "self": {"actorId":"self","revision":12,"leaseUntilMs":1796652035000},
  "nearby": [{"actorId":"p42","name":"Captain Ada","model":"sailor-02","revision":7,"startMs":1796651999500,"endMs":1796652003500,"path":[[10,12],[18,12]],"leaseUntilMs":1796652030000}],
  "chat":{"nextCursor":19,"messages":[{"id":"m-19","sender":"Captain Ada","text":"Anyone sailing to Genoa?","sentAtMs":1796651999900}]},
  "nextPollMs":2000
}
```

nearby is a full authoritative bounded roster for this interest scope at serverTimeMs; the client ignores old session/scene responses. For simplicity use one poll in flight, with random jitter and backoff. Commands can be independent and arrive out of order: sequence/revision guards and transaction locks prevent rewinds; the server returns current authoritative state on conflict.

## Implemented endpoints

All bodies are JSON. Errors share one shape: `{"error": {"code": "...", "message": "...", "fields": {...}}}`, where `fields` maps an input to its problem on a 422. Responses under `/api` are `Cache-Control: no-store`.

Authentication is a session cookie (`AOSSESSID`, `HttpOnly`, `SameSite=Lax`) shared with the account pages. A state-changing request must send `Content-Type: application/json` with a body of at most 8 KiB and, if the browser adds `Origin` or `Sec-Fetch-Site`, come from the same origin (`Origin: null` is not); otherwise it gets 415 `json_required`, 413 `payload_too_large` or 403 `cross_origin`. Everything under `/api/v1/` except `/api/v1/auth/` needs a session; without one the answer is 401 `unauthenticated`.

| Method | Path | Answer |
| --- | --- | --- |
| GET | `/api/health` | 200 `{"status":"ok"}` with `X-Release-Id` once deployed, or 503 `{"status":"unavailable"}`. The [deployment](deployment.md) contract: keep the body exact. |
| POST | `/api/v1/auth/register` | `{email, displayName, password}` → 202 `verification_sent` |
| POST | `/api/v1/auth/login` | `{email, password}` → 200 `{"user": {...}}` and the session cookie |
| POST | `/api/v1/auth/logout` | 204; also removes the player from the world view |
| POST | `/api/v1/auth/verification/resend` | `{email}` → 202 `accepted` |
| POST | `/api/v1/auth/password-reset` | `{email}` → 202 `accepted` |
| POST | `/api/v1/auth/password-reset/confirm` | `{token, password}` → 200 `password_changed` |
| GET | `/api/v1/auth/session` | Always 200: `{"authenticated": false, "guestPlay": true}`, or `{"authenticated": true, "user": {...}, "guestPlay": true}` with the `/api/v1/me` user. `guestPlay` (boolean, in every answer) says whether a visitor without an account may play as a guest; administrators switch it on `/admin/settings` and it is `true` until one turns it off. A suspended account or an ended session reads as signed out. Read-only; token bucket 20, then 10 per 10 s per user or, signed out, per IP. The game boots with it, so a signed-out start logs no 401. |
| GET | `/api/v1/me` | `{"user": {id, email, displayName, emailVerified, admin, createdAt}}` |
| GET | `/api/v1/captain` | [Bootstrap](#captain): server time, user, rules version, features, links and the captain (or `null`) |
| POST | `/api/v1/captain` | `{look}` → 201 `{captain}`, or 200 when the account already has one |
| PUT | `/api/v1/captain/look` | `{look}` → 200 `{captain}` |
| PUT | `/api/v1/captain/guide` | `{enabled}` → 200 `{captain}` |
| POST | `/api/v1/captain/berth` | INTERIM `{action: "dock", settlementId}` or `{action: "undock"}` → 200 `{captain}` |
| POST | `/api/v1/economy/trades` | [Trade](#economy) `{commandId, settlementId, side, commodityId, quantity, limitTotalMinor?}` → 200 `{receipt, replayed, captain}` |
| POST | `/api/v1/economy/transfers` | `{commandId, direction, commodityId, quantity}` → 200 `{receipt, replayed, captain}` |
| POST | `/api/v1/economy/shipyard/orders` | `{commandId, itemId, limitPriceMinor?}` → 200 `{receipt, replayed, captain}` |
| GET | `/api/v1/economy/receipts` | `?before=<id>&limit=1..50` (default 20) → 200 `{receipts: [{id, command, response, createdAt}], next}` |
| POST | `/api/v1/presence/sync` | See [interim presence reports](#interim-presence-reports) |

The links in emails open the account pages (`/verify-email`, `/reset-password`), not the API. Changing the password while signed in and **Sign out on all devices** are HTML forms on the [account dashboard](../backend/README.md#account-dashboard) (`/account`), not API endpoints. Both end the account's other sessions, so the game client then gets 401 `unauthenticated` and must sign in again. The online game build calls these endpoints through [`@aos/game-api`](ocean-lab.md#online-mode); its boot reads `GET /api/v1/auth/session` (public, always 200: `{"authenticated": false, "guestPlay": true}` or `{"authenticated": true, "user": {...}, "guestPlay": true}`).

**Guest play.** A visitor without an account may play the online build as a guest when `guestPlay` is `true`. Guest play runs in the browser with the demo rules, calls no captain, economy or presence endpoint and saves nothing on the server. When `guestPlay` is `false` the game asks the visitor to sign in. The value is read at each session request (one primary-key read), so a change on `/admin/settings` applies to the next boot; a guest already playing is not stopped.

### Accounts

- **Sign-up** answers 202 whether or not the address is registered, so the API never confirms that an address has an account. A registered owner receives an email instead. A taken captain name is 409 `display_name_taken`; invalid input is 422 `invalid_input`.
- **Sign-in** errors: 401 `invalid_credentials`, 403 `email_not_verified`, 403 `account_suspended` (checked before the password), 429 `too_many_attempts` (5 a minute per address and IP).
- **Resend and reset requests** always answer 202. A bad or expired reset token is 409 `invalid_token`. A reset also confirms the address and ends every other session of the account.
- Other limits answer 429 `rate_limited` with `Retry-After`.

Rules, token lifetimes and session handling: [backend README](../backend/README.md#accounts).

### Captain

One captain per account, owned by the server. The game caches the JSON below and sends only intents; identity always comes from the session, never from a body or query field. Unknown body fields are refused with 422 `invalid_input`.

```json
{"revision": 3, "name": "Ada", "createdAt": "2026-12-13T10:00:00Z",
 "look": {"skin": "Honey", "hair": "Chestnut", "coat": "Admiralty", "sash": "Scarlet", "hat": true, "beard": true, "queue": true},
 "guide": {"enabled": true, "oilUnits": 0, "storedOilUnits": 0, "profitMinor": 0},
 "purseMinor": 30000,
 "ship": {"activeHull": "hero-merchant", "owned": ["hero-merchant"], "capacityKg": 120000, "holdMassKg": 0},
 "hold": {}, "entrepot": {},
 "berth": {"dockedAt": "velastra", "originId": "spawn", "departedAtMs": 1796652000000, "source": "client-claim"}}
```

- **Bootstrap** `GET /api/v1/captain[?knownRevision=N]`: `{serverTimeMs, user: {id, displayName, admin}, rulesVersion, features, links: {account, admin|null}, captain|null}`. When `knownRevision` equals the current revision the answer is `{serverTimeMs, unchanged: true, revision}`. It never creates or changes anything. `features` lists `trade`, `entrepot` and `shipyard` as `true` (their endpoints exist) and `fishing`, `contracts`, `pve` and `piracy` as `false` (offline demo only until they run on server time).
- **Commission** `POST /api/v1/captain {look}`: the purse, starter hull and spawn come from server data. Repeating it, even concurrently, returns the same captain with 200 and grants the starting purse once.
- **Look** is validated against `shared/data/captain/wardrobe.json`: each slot one of its palette keys, `hat`, `beard`, `queue` booleans. Look, guide and berth changes bump `revision`; repeating the same value changes nothing.
- **Berth (interim)**: a dock at settlement S is accepted once the straight line from the last departure (or the spawn) to S's dock circle could have been sailed at 42 m/s on the server clock. Docking where already docked or undocking at sea is a no-op 200. Errors: 409 `passage_too_short` with `retryAfterMs`, 409 `already_docked_elsewhere`, 422 `unknown_settlement`. Server movement replaces this endpoint.
- **Refusals** carry the current captain: `{"error": {"code", "message", ...}, "captain": {...}}`.
- **Common errors**: 401 `unauthenticated`, 403 `account_suspended`, 404 `captain_missing`, 409 `rules_changed` (the `X-Rules-Version` header differs from `rulesVersion`; no header passes), 422 `invalid_input` with `fields`, 429 `rate_limited` with `Retry-After`, 503 `busy` with `Retry-After: 1` (retry the same request).
- **Rate limits** per user, checked before any lock: reads token bucket 20 then 10 per 10 s; look, guide and berth 30 per minute; commission 5 per hour; economy commands have their own bucket (20, then 10 per 10 s); the receipt list uses the read bucket.
- **Rules version** (`rulesVersion`, 12 hex digits): SHA-256 over `"<path>\n<sha256 hex of the file bytes>\n"` for each file in path order: `captain/wardrobe.json`, `economy/{commodities,lab-shipyard,lab-trade,online-interim,settlements}.json` and every `ships/*.json` under `shared/data`. The game build computes the same value.

### Economy

Trades, entrepôt transfers and shipyard orders of the signed-in captain at its berth, at the fixed lab prices of `shared/data/economy/lab-trade.json` and `lab-shipyard.json`. The PHP rules (`App\Economy\Rules`) make the same decisions as the browser rules (parity vectors in `shared/data/economy/*-parity.json`). A command sends intents only: price, total, purse, capacity and berth are never read from the client.

- **`commandId`** matches `^[A-Za-z0-9_-]{16,64}$` (a UUID v4 fits) and is scoped to the captain. The same id and body replays: 200 with the stored `receipt`, `replayed: true` and the current captain, with no second effect. The same id with another body or endpoint is 409 `idempotency_conflict`. Refusals are not stored, so a retry is evaluated again.
- **`quantity`** is a JSON integer from 1 to 10 000. `"5"`, `5.0`, `1e3`, `true`, `null` and larger integers are 422 `invalid_input`. Ids match `^[a-z0-9]+(-[a-z0-9]+)*$` and are at most 32 bytes.
- **Limits** are optional. `limitTotalMinor` is the most a buy may cost or the least a sale may bring; `limitPriceMinor` is the most a yard order may cost. A server price outside the limit is 409 `price_changed` with the current `totalMinor` or `priceMinor`. A limit never changes the price.
- **Trade** `settlementId` must equal the berth (409 `wrong_port`). It guards against a stale screen and is not a source of truth.
- **Receipts.** Trade: `{side, settlementId, commodityId, quantity, unitPriceMinor, totalMinor, purseAfterMinor, heldAfter, holdMassAfterKg, rulesVersion, commandId, kind: "trade", appliedAtMs, revisionAfter}`. Transfer: `{direction, settlementId, commodityId, quantity, heldAfter, storedAfter, holdMassAfterKg, …}`. Yard: `{itemId, itemKind: "hull"|"outfit", settlementId, purchased, pricePaidMinor, purseAfterMinor, activeHull, …}`. Ordering a hull the captain owns switches to it for free (`purchased: false`, no ledger row).
- **`GET /economy/receipts`** lists the caller's own receipts, newest first. `next` is the `before` value of the next page, or `null`. No parameter selects another captain.

| Endpoint | 409 | 422 |
| --- | --- | --- |
| trades | `not_docked`, `wrong_port`, `insufficient_funds`, `hold_full`, `not_enough_cargo`, `purse_full`, `price_changed`, `idempotency_conflict` | `invalid_input`, `unknown_settlement`, `unknown_commodity` |
| transfers | `not_docked`, `entrepot_full`, `hold_full`, `not_enough_cargo`, `idempotency_conflict` | `invalid_input`, `unknown_commodity` |
| shipyard/orders | `not_docked`, `already_equipped`, `insufficient_funds`, `cargo_too_heavy`, `price_changed`, `idempotency_conflict` | `invalid_input`, `unknown_item` |

The common captain errors apply too (401, 403, 404 `captain_missing`, 409 `rules_changed`, 429, 503 `busy`). Every 409 carries the current captain.

Transactions, lock order, ledger invariants and failure cases: [backend README](../backend/README.md#command-runner).

### Game client notes

The online build ([online mode](ocean-lab.md#online-mode)) uses these endpoints through `@aos/game-api`:

- Every request sends `X-Rules-Version` with the value the build computed from the same files (`frontend/apps/ocean-lab/src/build/rulesVersion.ts`, checked against `CaptainCatalog::RULES_FILES` in Vitest).
- `commandId` is 32 random hex digits from `crypto.getRandomValues` (which, unlike `randomUUID`, also works over plain http on a LAN dev server). It is created once per player action; retries after a network error, 429 or 503 resend the identical body.
- Buys send `limitTotalMinor` = the locally quoted total, sales the same as a minimum, yard orders `limitPriceMinor`. They come from the shared price files and only cause a refusal; the server's price is the one applied.
- The client replaces its cached captain only with an equal or newer `revision`, from success and refusal bodies alike, and never sends cached values back.
- `GET /api/v1/auth/session` is read for `guestPlay` as well: only `true` offers a guest voyage. Guests call no other endpoint from the economy client; their demo-rules voyage stays in the page and is never sent or imported.

### Interim presence reports

Request: `{"sceneId": "sea:lab-region", "x": 1520.5, "z": -830.2, "headingDeg": 74, "speedKn": 6.5}`. `x` and `z` are world metres at sea, or town metres for `port:velastra` and `port:torre-grigia`. `speedKn` is optional.

```json
{"outcome": "stored", "serverTimeMs": 1796652000000, "leaseUntilMs": 1796652035000, "nextPollMs": 3000}
```

`outcome` is `stored`, `throttled` (less than 3 s since the last stored report; nothing written) or `rejected_jump` (the move is faster than the scene allows; the last plausible position is kept). An unknown scene is 422 `scene_unknown`; a position outside the chart or port area is 422 `position_out_of_bounds`.

**This is not the protocol described above.** The client reports its own position and the server only bounds it. It feeds the admin world view and nothing else: no gameplay rule, trade or docking check may read it. The `/presence/sync` row of the proposal, with movement plans, nearby players and chat, replaces it. Details: [backend README](../backend/README.md#presence-and-the-world-view).

## Daily fishing grounds

The proposed server sends `"fishingDay":{"seed":59644,"utcDay":20800}` for the active region in the existing throttled `/presence/sync` response. Both fields are unsigned 32-bit integers. Use `floor(serverTimeMs / 86400000)` for the day, independent of the sailing calendar. On entry, reconnect and the first sync after UTC midnight, rebuild the chart from the [regional areas](../shared/data/economy/fishing-areas.json). Ignore stale scenes. If the draw is missing, malformed or inconsistent with server time, suspend new casts until the next valid sync.

The [offline PHP reference](../tools/economy/daily-fishing.php) takes the first four bytes of HMAC-SHA256 over `aos/fishing/v1/{regionId}/{utcDay}` as a big-endian unsigned seed. Inject one persistent random 32-byte key per world on the server only. All workers and captains share the same draw. No midnight job or per-player seed storage is needed. The day selects one of two disjoint banks so consecutive grounds move even if seeds collide. Run `php tools/economy/check-parity.php` on 64-bit PHP to compare against the [shared vectors](../shared/data/economy/fishing-parity.json).

Rate-limit cast and haul commands per captain. Accept an idempotency key and, for haul, the server-issued cast ID. At cast, regenerate the current grounds and verify the ship's accepted position, speed, gear and cooldown. Never trust a client clock, seed, ground, trajectory or catch. Save the accepted circle, stable ground ID, day, rules revision and server times with the cast. Midnight moves new casts only. Restore an open cast on reconnect until haul or expiry.

At haul, check the accepted trajectory against the original circle for the entire bounded interval. Follow the [stock and catch transaction](wildlife.md#83-stock-and-catches). Lock the captain and cast before stock. Keep stock and cooldowns keyed by stable ground ID across midnight. Consume the cast atomically with the stock debit, hold credit, ledger and receipt. Roll back together on failure. A retry returns the saved receipt and a different key cannot settle the cast again.

## Regional events

The demo reuses the [daily public draw](#daily-fishing-grounds) for its event schedule. The proposed server can carry that same pair of unsigned integers in the existing region sync. Keep the v1 fishing stream stable. For other events take the unsigned `scheduleHash` of `{regionId}/events/1/{utcDay}/{seed}/{stream}`. Each stream uses its own key, so adding a notice cannot change a merchant route. See the [TypeScript schedule](../frontend/packages/trade-lab/src/regionalDay.ts), the [offline PHP reference](../tools/economy/regional-events.php) and the [shared vectors](../shared/data/economy/event-parity.json).

| Stream | Lab interpretation | When a change takes effect |
| --- | --- | --- |
| `rescue` | Index into surveyed rescue sites | On the next acceptance |
| `commission` | Index into rescue, catch, warrant for a published fee premium | On the next acceptance |
| `merchants` | Route planner seed | At a waypoint with a clear joining leg |
| `kestrel` | 14 plus the remainder modulo 5, in seconds | On the next pursuit |

Install one complete validated day atomically on entry and after rollover. Ignore repeated and older draws. Keep the accepted location, fee and counters through a reconnect. A public draw describes opportunities. The server must decide eligibility, inventory changes, encounter outcomes, faction ownership and any claims on limited events. Use independent private randomness for outcome rolls. Weather and daylight follow the [regional clock and weather service](architecture.md#mediterranean-weather-and-daylight).

The lab has no contract endpoint. For an online version, accept only an offer ID, revision and idempotency key. Verify the current server day and offer when accepting, then pin the terms on the assignment. On delivery lock the captain, active assignment, hold and wallet in the same order as other economy commands. Check berth and proof on the server. Consume the agreed goods, record the wallet credit and reputation delta, close the assignment and store its receipt in one transaction. A unique settlement per assignment and a saved reply per command key return the same receipt on retry. A rejected or interrupted transaction leaves the goods and balances unchanged. On reconnect read the active assignment or its receipt before prompting another action. No new server tables, workers or migrations ship with this demo.

## Settlement control and faction wars

The server decides which faction controls each settlement. Use a stable settlement ID to join the owner to the chart, harbour and market. A transfer leaves the port ID, geometry, stock, cargo, balances and ledger intact. Never accept an owner, war result or effective time from a player.

The [lab fixture](../shared/data/economy/lab-settlement-control.json) illustrates a complete, bounded regional snapshot. Return it in `/presence/sync` on entry, reconnect and revision change. Read the rows and revision from one consistent database snapshot. The [reader](../frontend/packages/trade-lab/src/settlementControl.ts) requires version 1, the active region, a positive safe integer revision and one known faction ID per settlement. Ignore equal or older revisions for that region. On a malformed update retain the last good view and request a fresh snapshot at the next sync. With no valid view, show ownership as unknown.

For a future faction war, resolve outcomes from server records. In one InnoDB transaction lock the region revision, then affected control rows in settlement ID order. Check the unique outcome ID for a retry before verifying the expected revision, current owners, winning faction and eligibility. Reject a conflicting reuse or stale outcome. Write the new owners, one revision increment and the outcome receipt with UTC time together. Publish after commit. A failure rolls back all three, and replay returns the original receipt.

Keep admission rules separate from ownership. Show eligibility on the chart and recheck the captain's faction and current policy when docking. Lock the target control row before the captain and ship so a concurrent transfer either precedes or follows the dock. A rejection leaves the ship at sea. Captains already docked can still depart.

No schema change ships with the demo. When introduced, seed one control row per settlement with foreign keys to the port and faction, verify coverage before enabling transfers and back up first. For rollback, stop new outcomes and retain control and receipt history while restoring the previous release.

## Suggested relational tables

- account, character, ship, cargo_item, commodity, port, scene, route, discovery, resource_node.
- wallet, market_stock (unique port/commodity), trade_ledger, action_receipt (unique actor/idempotency key and request hash), world_event.
- movement_plan (actor, scene, revision, accepted start/end, route/path, speed), presence_lease (actor, controlling session epoch, expiry, last heartbeat), movement_cell (scene, cell, actor, revision), chat_message, chat_inbox (unique recipient/sequence, message ID, scene/session epoch, retention), chat_sequence, player_block, chat_report.

Use FK constraints, integer units/currency, UTC server timestamps, index active leases by scene/expiry and coverage by scene/cell; index recipient/sequence for chat. Keep durable state separate from ephemeral presence, and maintain atomic movement/lease/transition consistency. SQL schema and lock ordering must be reviewed before coding; avoid orphaned rows, unbounded logs and trusting frontend or route definitions from the client. The design is not a final migration.

Potential future encounter endpoints and tables are described in [PvE](pve.md); do not add them to M0/M1/M2 merely to anticipate combat.
