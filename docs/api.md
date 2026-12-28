# API and data model

The [accounts](#accounts), the [captain](#captain), the [quay markets](#markets) and the [interim presence report](#interim-presence-reports) are implemented in `backend/`. The rest of this page is a proposal. There are no live game endpoints in the [single-player demo](gameplay-demo.md). Accounts use email and password since the [2026-12-13 decision](decisions.md#2026-12-13--accounts-admin-panel-and-deployment); the first game endpoints will add a server-created character to the account. Restore from the server on reconnect. Client checkpoint files, lab hooks and override parameters have no role in this protocol.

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

Authentication is a session cookie (`AOSSESSID`, `HttpOnly`, `SameSite=Lax`) shared with the account pages. A state-changing request must send `Content-Type: application/json` with a body of at most 8 KiB and, if the browser adds `Origin` or `Sec-Fetch-Site`, come from the same origin (`Origin: null` is not); otherwise it gets 415 `json_required`, 413 `payload_too_large` or 403 `cross_origin`. Everything under `/api/v1/` except `/api/v1/auth/` needs a signed-in session; without one the answer is 401 `unauthenticated`. The [shared sea](movement-sync.md#api) routes and market book also admit a [guest session](movement-sync.md#guests).

| Method | Path | Answer |
| --- | --- | --- |
| GET | `/api/health` | 200 `{"status":"ok"}` with `X-Release-Id` once deployed, or 503 `{"status":"unavailable"}`. The [deployment](deployment.md) contract: keep the body exact. |
| POST | `/api/v1/auth/register` | `{email, displayName, password}` → 202 `verification_sent` |
| POST | `/api/v1/auth/login` | `{email, password}` → 200 `{"user": {...}}` and the session cookie |
| POST | `/api/v1/auth/logout` | 204; also removes the player from the world view |
| POST | `/api/v1/auth/verification/resend` | `{email}` → 202 `accepted` |
| POST | `/api/v1/auth/password-reset` | `{email}` → 202 `accepted` |
| POST | `/api/v1/auth/password-reset/confirm` | `{token, password}` → 200 `password_changed` |
| POST | `/api/v1/auth/guest` | `{}` → 201 `{"guest": {"label": "Guest 4821"}}` (200 when the session already holds a guest). Starts a [guest voyage](movement-sync.md#guests): a server-chosen identity in the session, no account. 403 `guest_play_closed`, 409 `signed_in`, 503 `guest_capacity` with `Retry-After`, 429 per IP (10 an hour). |
| GET | `/api/v1/auth/session` | Always 200: `{"authenticated": false, "guestPlay": true}` (plus `"guest": {"label": "Guest 4821"}` while a guest voyage is in progress and guest play is open), or `{"authenticated": true, "user": {...}, "guestPlay": true}` with the `/api/v1/me` user. `guestPlay` (boolean, in every answer) says whether a visitor without an account may play as a guest; administrators switch it on `/admin/settings` and it is `true` until one turns it off. A suspended account or an ended session reads as signed out. Read-only; token bucket 20, then 10 per 10 s per user or, signed out, per IP. The game boots with it, so a signed-out start logs no 401. |
| GET | `/api/v1/me` | `{"user": {id, email, displayName, emailVerified, admin, createdAt, sound}}` |
| PUT | `/api/v1/me/sound` | [Account sound](#account-sound) `{expectedUserId, revision, muted, volume, ambient, effects}` → 204 |
| GET | `/api/v1/captain` | [Bootstrap](#captain): server time, user, rules version, features, links and the default captain (or `null`) |
| GET | `/api/v1/captains` | [The account's captains](#captains): `{activeCaptainId, limit, captains: [{id, name, active}], links: {captains}}` |
| POST | `/api/v1/captain` | `{look}` → 201 `{captain}`, or 200 when the account already has one |
| GET | `/api/v1/captain/inventory` | 200 `{purse, hold, cost: {hold}}` for the captain sailing in this tab |
| GET | `/api/v1/captain/look` | 200 `{look}` for the tab’s captain, or `{look: null}` before the first captain |
| PUT | `/api/v1/captain/look` | `{look}` → 200 `{captain}` for the tab’s captain |
| PUT | `/api/v1/captain/guide` | `{enabled}` → 200 `{captain}` |
| GET | `/api/v1/markets/moves` | [Market moves](#market-moves): `{moves, mine, limits, serverTimeMs}`; `?away=1` adds the "while you were away" summary |
| PUT | `/api/v1/markets/watch` | `{goods}` → 200 `{mine}` |
| POST | `/api/v1/markets/moves/seen` | `{throughId}` → 200 `{seenId}` |
| GET | `/api/v1/markets/{port}` | [Market prices](#markets) with exact quantities at the quay and availability bands elsewhere |
| GET | `/api/v1/markets/product/{commodity}?ports=gn-3181402,gn-3164603` | [Product offers](#product-offers) at up to eight ports |
| GET | `/api/v1/markets/product/{commodity}/survey` | [Surveyed offers](#product-offers) for one good across ports |
| POST | `/api/v1/markets/{port}` | [Market orders](#markets) and [hull repairs](#hull-condition-and-repairs) → 200 `{board, receipt}` |
| GET | `/api/v1/markets/{port}/leads` | [Trade leads](#trade-leads): the best buyers for each good listed here and each good aboard |
| GET | `/api/v1/outposts` | [Outposts](#outposts) this fleet has visited: `{serverTimeMs, entries: {outpost: {observedAt, stock}}}` |
| GET, POST | `/api/v1/outposts/{outpost}` | [Stores and sales of provisions](#outposts) → 200 `{board, receipt}` |
| GET | `/api/v1/captain/log?version=N&story=M` | [Captain's log](#captains-log): `{version, entries, counters, more?}`, or `{version}` when `N` is current. With `story`, the captain's [stories](#stories) too |
| POST | `/api/v1/captain/story/choice` | [Stories](#stories): `{commandId, epoch, encounter, choice}` → 200 `{receipt}` |
| POST | `/api/v1/captain/story/finds` | `{epoch, sight}` → 200 `{}` |
| POST | `/api/v1/captain/story/dress` | `{dress: {slot: ornament}}` → 200 `{}` |
| GET, POST | `/api/v1/captain/company` | [Ship's company](#ships-company): the officers, and orders about them |
| GET, POST | `/api/v1/captain/calling` | [Commissions](#commissions): the paper in hand, callings and traits, and orders about them |
| GET | `/api/v1/arrivals` | [Expected arrivals](#expected-arrivals) per port: `{serverTimeMs, fromMs, untilMs, nextMs, windowMs, levels, ports: {port: {level, npcTraders}}}` |
| GET | `/api/v1/markets/history/{commodity}?port=gn-3164603` | [Price history](#price-history) of one good at one port, or its map average without `port` |
| POST | `/api/v1/presence/sync` | See [interim presence reports](#interim-presence-reports) |
| POST | `/api/v1/movement/{join,intent,sync,leave}` | [Server-approved movement](movement-sync.md#api) for captains and guests. Roster entries: `{actorId, kind: "captain"\|"guest", name, hullId, plan, away?, hailing?, gunPairs?, wear?, dress?, calling?}` |
| POST | `/api/v1/movement/anchor/{down,up}` | `{epoch}` → `{anchored, serverTimeMs}` for captains and guests. Dropping can return `too_deep` or `too_fast`. |
| POST | `/api/v1/movement/dock/{port}` | `{epoch}` → `{port, epoch}` after a live quay check. A sailing voyage or an unsafe approach gives `not_at_quay`. `{port}` may also be an [outpost](#outposts): the ship then lies off where she stopped, and the refusals are `not_lying_off` and `outpost_closed`. |
| POST | `/api/v1/movement/hail/{target}` | `{epoch}` → `{untilMs}` for a live actor within 1,500 m. Only the recipient sees `hailing: true` for 12 seconds. Negative targets request [NPC news](#market-notes-and-news). |
| POST | `/api/v1/movement/voyage` | Set, replace or cancel a voyage that sails on while the captain is offline (registered captains; a guest gets 403 `registered_only`): see [voyage](#voyage) |

The links in emails open the account pages (`/verify-email`, `/reset-password`), not the API. Changing the password while signed in and **Sign out on all devices** are HTML forms on the [account dashboard](../backend/README.md#account-dashboard) (`/account`), not API endpoints. Both end the account's other sessions, so the game client then gets 401 `unauthenticated` and must sign in again. The online game build calls these endpoints through [`@aos/game-api`](client.md#online-mode); its boot reads `GET /api/v1/auth/session` (public, always 200: `{"authenticated": false, "guestPlay": true}` or `{"authenticated": true, "user": {...}, "guestPlay": true}`).

**Guest play.** A visitor without an account may play the online build as a guest when `guestPlay` is `true`. Guest play runs in the browser with the demo rules, reads its session market book and has no persistent economy. On the shared sea a guest sails through the [movement endpoints](movement-sync.md#guests) with a server-chosen identity (`POST /api/v1/auth/guest`) and is shown to other players with its label and a GUEST tag. When `guestPlay` is `false` the game asks the visitor to sign in. The value is read at each request (one primary-key read): a change on `/admin/settings` applies to the next boot, and guest ships leave the shared sea within one sync (403 `guest_play_closed`).

### Voyage

`POST /api/v1/movement/voyage`, registered captains only (a guest gets 403 `registered_only`), same session, JSON and rate limit (`movement_intent`) as intents.

```json
{"epoch": 2, "commandId": "4f0c2a1e-7b7d-4a8e-9a51-0d6f3c2b9e11", "waypoints": [{"x": 320509, "z": -184023}], "sails": "full"}
{"epoch": 2, "commandId": "c1d2e3f4-0000-4000-8000-000000000002", "cancel": true}
```

Send the entire course in one command, with 1–160 ordered waypoints and coordinates rounded to millimetres. The body limit is 8 KiB. The pilot can row into a headwind. Voyages have no duration limit. Wait for a successful response with status `sailing` before relying on offline progress.

While catching up a long voyage, `POST /api/v1/movement/join` can return HTTP 202 with `{"catchingUp":true}`. Repeat the same join after one second, preserving the tab identity and any resume epoch. Wait for HTTP 200 before sending commands. Each 202 saves progress without granting control.

The voyage command answers with `{serverTimeMs, leaseUntilMs, plan, voyage}`. Join and sync add the same `voyage` object while a voyage sails, and after it arrived or stopped until the next order:

```json
{"status": "sailing", "waypoints": [{"x": 320509, "z": -184023}], "currentIndex": 0, "remainingSeconds": 1780,
 "progress": 0.8312, "distanceSailedM": 136407.2, "rev": 1}
```

`status` is `sailing`, `arrived` or `stopped` (`cancelled`, with `rev` only, answers a cancel). `remainingSeconds` is an estimate at the current wind, 0 once arrived and null once stopped. `distanceSailedM` is what the ship sailed while its captain was away, reported by the join that ends the absence. `arrivedAtMs` (UTC ms) appears once the voyage ended. Errors: `route_blocked` (422, with `leg`), `validation_failed` (422), `idempotency_conflict` (409), and the session errors of every movement call. Model, limits and locks: [offline voyages](movement-sync.md#offline-voyages).

### Accounts

- **Sign-up** answers 202 whether or not the address is registered, so the API never confirms that an address has an account. A registered owner receives an email instead. A display name taken by an account or by a [captain](captains.md#commissioning) is 409 `display_name_taken`; invalid input is 422 `invalid_input`.
- **Sign-in** errors: 401 `invalid_credentials`, 403 `email_not_verified`, 403 `account_suspended` (checked before the password), 429 `too_many_attempts` (5 a minute per address and IP).
- **Resend and reset requests** always answer 202. A bad or expired reset token is 409 `invalid_token`. A reset also confirms the address and ends every other session of the account.
- Other limits answer 429 `rate_limited` with `Retry-After`.

Rules, token lifetimes and session handling: [backend README](../backend/README.md#accounts).

### Account sound

The private user in sign-in, session and `/me` responses includes `sound`. All captains on the account use the same mix. New and existing accounts start with `{"muted":false,"volume":60,"ambient":100,"effects":100,"revision":0}`. Muting keeps the levels. Each level is a whole percentage from 0 to 100.

Send the complete mix and its current revision to `PUT /api/v1/me/sound`, with `expectedUserId` set to the account that opened the tab. Only the authenticated session selects the row. A cookie for a different account returns 409 `account_changed` without revealing its settings. The captain header has no effect. The JSON and origin checks apply. Missing, extra or invalid fields return 422. Sound has its own limit of 30 saves per minute per account.

One conditional update of `user_account` checks the session version and sound revision, then increments the sound revision once. It takes no captain or economy locks. A stale save returns 409 `sound_changed`. Refresh the session before retrying, including after a lost response. An old request cannot overwrite a newer mix.

Apply `Version20261215190000` before deploying the new account mapping. Older code can leave the five added columns in place. If removing them, restore the older code before running `down()`. This discards saved sound settings.

### Captains

An account may own several captains (6 by default while we test; administrators change the limit globally or per account) and sails one per game tab, so several at once ([several captains](captains.md)). Movement, [market](#markets), wardrobe, inventory and [chart pin](#chart-pins) requests take an optional `X-Maestrale-Captain: <captain id>` header naming the tab's captain ([tabs](captains.md#tabs)); the server accepts only a captain of the signed-in account (otherwise 409 `captain_unknown`) and uses the account's default captain without the header. The bootstrap and guide endpoints use the default captain. `GET /api/v1/captains` lists them for the game: `{"activeCaptainId": 12, "limit": 6, "captains": [{"id": 12, "name": "Calico Jack", "active": true}], "links": {"captains": "/account/captains"}}`, where `activeCaptainId` and `active` mark the default (`activeCaptainId` null and an empty list before the first captain). Commissioning another captain and changing the default are HTML forms on `/account/captains`, not API calls.

### Captain

The server owns each captain. The game caches the JSON below and sends only intents; identity always comes from the session, never from a body or query field. Unknown body fields are refused with 422 `invalid_input`.

```json
{"revision": 3, "name": "Ada", "createdAt": "2026-12-13T10:00:00Z",
 "look": {"skin": "Honey", "hair": "Chestnut", "coat": "Admiralty", "sash": "Scarlet", "hat": true, "beard": false, "queue": true, "female": true},
 "guide": {"enabled": true, "oilUnits": 0, "storedOilUnits": 0, "profitMinor": 0},
 "purseMinor": 30000,
 "ship": {"activeHull": "hero-merchant", "owned": ["hero-merchant"], "capacityKg": 120000, "holdMassKg": 0},
 "hold": {}, "entrepot": {}}
```

- **Bootstrap** `GET /api/v1/captain[?knownRevision=N]` returns `{serverTimeMs, user: {id, displayName, admin}, rulesVersion, features, links: {account, admin|null}, captain|null}`. When `knownRevision` equals the current revision the answer is `{serverTimeMs, unchanged: true, revision}`. It never creates or changes anything. `features` enables `trade`, `fishing`, `entrepot`, `shipyard` and `factionSignals`. The island fixture's `contracts`, `pve` encounters and `piracy` raids remain disabled.
- **Faction signals** use `GET` and `POST /api/v1/movement/factions` with the tab's captain pin. The payload carries the fleet's `reputation`; the client derives the [side and label](piracy.md#fleet-standing-steps) from the shared terms. See [eligibility, order fields and receipts](piracy.md#shared-sea-settlement). Reads and writes share the captain rate limits.
- **Commission** `POST /api/v1/captain {look}`: commissions the account's first captain when it has none; the purse and starter hull come from server data. Repeating it, even concurrently, returns the default captain with 200 and grants the starting purse once. Further captains are commissioned on the [captains page](captains.md#commissioning).
- **Inventory** reads the signed-in captain selected by `X-Maestrale-Captain`, defaulting to the account’s active captain. It returns quantities by commodity ID, total cost per commodity in soldi and the purse in soldi. A `null` cost means no purchase cost was recorded. Those units count as paid zero when displaying the average or combining stacks. See [Average price paid](economy.md#average-price-paid). The personal store, market and fittings are omitted. Before the first grant the reply previews the starting purse with empty goods and costs. The read never grants assets or commissions a captain. A foreign or invalid captain ID returns 409 `captain_unknown`. Responses carry `Cache-Control: private, no-store`.
- **Look** reads and saves the [tab's wardrobe](captains.md#wardrobe) before and after the first trade. Every palette slot must name a key in `shared/data/captain/wardrobe.json`. The `hat`, `beard`, `queue` and `female` fields accept booleans. Earlier clients can omit `female` to preserve the saved figure. Changing the look before the starting grant leaves `revision` at zero. After the grant a changed look or guide bumps `revision` once. Resending the same value changes nothing.
- **Refusals** carry the current captain: `{"error": {"code", "message", ...}, "captain": {...}}`.
- **Common errors**: 401 `unauthenticated`, 403 `account_suspended`, 404 `captain_missing`, 409 `rules_changed` (the `X-Rules-Version` header differs from `rulesVersion`; no header passes), 422 `invalid_input` with `fields`, 429 `rate_limited` with `Retry-After`, 503 `busy` with `Retry-After: 1` (retry the same request).
- **Rate limits** per user, checked before any lock: reads token bucket 20 then 10 per 10 s; look and guide 30 per minute; commission 5 per hour.
- **Rules version** (`rulesVersion`, 12 hex digits): SHA-256 over `"<path>\n<sha256 hex of the file bytes>\n"` for each file in path order: `captain/wardrobe.json`, `economy/{commodities,lab-shipyard,lab-trade,settlements}.json` and every `ships/*.json` under `shared/data`. The server still checks the header on the captain writes; no game build sends it since the island lab's online client was removed.

### Market book

`GET /api/v1/market-book` returns `{serverTimeMs, entries}`. The server chooses the account from the session. All captains share the book. A guest receives only that session's visit times and sources, with an empty `goods` object and no `severeFood`. The client fills prices and food bands from local stock. The response is private and uncached. It honours the captain pin: 403 `guest_signed_in` and 409 `captain_unknown` as for movement. Add `?port=gn-3164603` for one port. A malformed ID returns 422 and an unknown port gives an empty entries object.

Each entry is keyed by port ID and contains `observedAt` (UTC milliseconds), `source` (`seeded`, `docked`, `hail` or `shared`), optional `sourceRef` and `goods` keyed by commodity. A good has integer `buy` and `sell` in soldi, `stockBand` and `roomBand`. There is no client write endpoint.

The book is always active online. Lines, remote quotes, product offers, survey offers and each buyer in both lead lists include `observedAt`, `source` and `serverTimeMs`. A hail or shared note also includes `sourceRef` when the ship or giving captain is known. Use the row time for age. The general survey tick does not date individual observations. Unknown markets have no quotes. The local quay stays live. Global price indices, news and move lists are withheld and history returns 403 `market_fog`.

### Markets

`/api/v1/markets/{port}` is the only trade path. `{port}` is a Mediterranean settlement id (`gn-<GeoNames id>`); another value is 404. The server reads the ship's position, lease, hull and sails from its own movement plan and prices every unit itself; the client sends only the order. Rules, recovery, locks and failure handling: [persistent economy](economy.md#server-and-recovery).

- **At the quay**, a successful `GET` returns `{board: {stock: {commodity: units}, lines: {commodity: {value, target, flow, swing, substituteBp?, cause?}}, purse, hold, entrepot, refits, condition, cost, news, events}, receipt: null}`. `stock` is what the quay holds now, including the units NPC merchants delivered or took in the last three hours ([merchant supply](economy.md#merchant-supply)); a client prices an order with the shared curve from `stock` and the line ([order pricing](economy.md#order-pricing)). On [food lines](economy.md#fishing-boats-and-town-food), `substituteBp` is the fullest other food in basis points of its own reserve, or zero without a substitute. A missing field preserves the ordinary curve on older observations. `cause` can read `Food carts are late` during a local supply delay or `Famished` when every listed food is below a quarter of its reserve. These fields are outputs only. The `lots` field was removed on 2026-12-15. `stock` and `lines` hold only the goods this port trades ([listings](economy.md#regional-goods-and-listings)). `cost` is `{hold: {commodity: soldi|null}, entrepot: {…}}`: the total paid for each stack, null where it was never recorded. `news` and `events` are empty arrays. Read for the tab's captain (`X-Maestrale-Captain`) or the default captain. A captain who has not traded yet reads the starting purse and an empty hold; the read creates nothing.
- **Order** `POST {commandId, epoch, commodity, units, side: "buy", maxTotal}` or `{…, side: "sell", minTotal}`: exactly these six fields (otherwise 422 `invalid_order`; `total` is refused on a buy or sale). `units` a positive whole number bounded by cargo, funds and supply or market capacity (the API rejects quantities above 10,000), `epoch` the movement epoch. `maxTotal` is the most the buy may cost and `minTotal` the least the sale may earn, in soldi. The server prices the order itself from the live stock and fills it at its own total whenever that is within the limit: a better total always fills. The game sends its quote widened by 2% (`orderTolerancePercent` in `coastal-markets.json`), so a move of up to 2% against the captain fills and shows on the receipt. Beyond the limit the answer is 409 `price_changed` with the new quote, `{units, total, maxTotal|minTotal}`, ready to send again; when the quay can no longer fill the quantity it carries `available` instead. The quantity is never reduced. The first order creates the captain with its starting grant. The answer is the new board and the receipt `{settlementId, commodity, side, units, maxTotal|minTotal, epoch, total, stockAfter, commandId, kind: "market", appliedAtMs, revisionAfter}`, where `total` is what was paid or earned. A sale adds `profit`, the total less what the goods cost, or null when that is unknown. The same `commandId` with the same order replays the stored receipt, even after the price moved.
- **Fishing** sends five fields, no limit: side `cast` or `haul`, commodity `fresh-fish` and units 1. The server verifies the position and [method for the ground](mediterranean.md#fishing-and-sea-life-from-the-brig), the original cast’s ground and time, and available hold space. The server chooses the species from the ground at cast time. The fishing receipt identifies the ground, feeding bout and actual `commodity` and gives the number of 25 kg crates and `readyMs`. Use the receipt commodity for transfers and sales. A haul or pirate seizure that changes load can issue a new pilot revision. Read the updated plan on sync. An expired lease during an active voyage invalidates unattended trolling gear on rejoin. Offshore catches sell into the board’s `fresh-fish` stock at its [price plus a bonus](economy.md#fishing-bonuses). Buying an offshore species returns `not_traded`. Errors include `off_bank`, `not_ready`, `net_busy`, `not_hove_to` and `too_slow`.
- **[Shipyard](economy.md#mediterranean-shipyards)** orders use side `refit`, commodity `sweeps`, `canvas` or `gun-{4|6}-{1..4}`, units 1 and the quoted `total` in soldi (a fixed price, so an exact total rather than a limit). The ship must be docked here (`dock_required`), and each item can be fitted once (`already_fitted`). The receipt is `{settlementId, itemId, total, kind: "refit", commandId, appliedAtMs, revisionAfter}`. Both `board.refits` and the movement reply's `sea.refits` list the fitted item ids, initially `[]`. A light pair costs 6,400 soldi and a heavy pair costs 9,600. The final digit is the next station number. The brig has three stations. See [armament](armament.md) for `gun_station`, `gun_crew` and `hold_full` refusals.
- **Private transfers** send the same five fields with side `store` or `withdraw`. The receipt has kind `transfer` and omits `stockAfter`.
- **Errors**: 401 `unauthenticated`, 403 `account_suspended`, 404 `port_unknown`, 409 `not_traded` (a buy or sell of a good this port does not list; transfers accept any known good), 409 `helm_required` (no live ship on the sea at this epoch), `not_at_quay` (more than 475 m from the quay, sails set, oars out or moving), `price_changed`, `insufficient_balance`, `hold_full`, `idempotency_conflict`; 422 `invalid_order`, `unknown_goods`; 429 `busy` (token bucket 20, then 3 per second per user); 503 `busy` after three lock timeouts.

The island lab's `POST /api/v1/economy/{trades,transfers,shipyard/orders}`, `GET /api/v1/economy/receipts` and `POST /api/v1/captain/berth` were removed on 2026-12-13 ([decision](decisions.md#2026-12-13--server-owned-captain-and-interim-berth)): they priced from the island price book and trusted a client-claimed berth, while debiting the same purse and hold as the quay markets. They now answer 404.

A local line, book good, remote quote or product offer can include `cause`, a short server-supplied string describing the regional event at observation time. An absent field means no recorded explanation. Hails use the departure time and notes preserve the entire original snapshot. Clients must not substitute a current event. Stock rumours use this account's snapshots only.

#### Hull condition and repairs

The signed-in captain receives the same private survey in `condition` on a successful movement join, `sea.condition` on every sync and `board.condition` at any market. Guests and public rosters omit it. Read it for the tab’s captain and the returned hull ID. The revision is local to that captain’s owned hull and advances on a change to its sailing condition. It is independent of the helm epoch, duel revision and captain inventory revision.

```json
{"hullId":"hero-merchant","hull":76,"revision":1,"pricePerPointMinor":100}
```

Nearby captains’ ships can show a cosmetic `wear` field on live and away roster entries. The default `scarred` band covers 46–75 points and `battered` covers 45 or fewer. Sounder ships and guest vessels omit the field. This describes the last settled condition. Other players receive no exact hull value, repair price or condition revision.

At any Mediterranean shipyard, dock the live ship and go ashore at the exact port. To restore six points on the surveyed brig, send this order to `POST /api/v1/markets/{port}` with the usual captain pin.

```json
{"commandId":"venice-repair-001","epoch":1,"side":"repair","commodity":"hero-merchant","units":6,"total":600,"hullBefore":76,"conditionRevision":1}
```

Use the quoted `pricePerPointMinor` in soldi. Choose any whole number of damaged points up to a full repair. The server checks hull ID, starting condition, revision and exact total under lock. A mismatch or overrepair returns 409 `repair_changed`. Refresh the board and get a new confirmation. The usual `helm_required`, `not_at_quay`, `dock_required` and `insufficient_balance` errors apply. Extra fields, fractional quantities and missing quote fields return 422 `invalid_order`.

Success returns the current `board` and a `receipt` with `kind: "repair"`, `commandId`, `appliedAtMs`, `revisionAfter`, `settlementId`, `hullId`, `hullBefore`, `hullAfter`, the new `conditionRevision`, `units`, `pricePerPointMinor`, `total` and `purseMinor`. Retry a lost reply with exactly the same order, including the original epoch. The original receipt replays alongside the current board even if the ship has since taken damage. Changing a field on the same command returns 409 `idempotency_conflict`. See [locks and recovery](../backend/README.md#hull-settlement).

#### Remote boards

A remote `GET /api/v1/markets/{port}` returns the same personal cargo, cost, purse, refits, condition and empty news, with `stock: {}` and a `quotes` object keyed by commodity. Each quote has `buy`, `sell`, `stockBand` and `roomBand`: the observed next-unit prices and stock bands, with the observation stamp. Unknown ports return empty quotes. The response omits `lines` so it discloses neither the reserve nor the exact stock. This also applies to the board returned after an order, including a retry after departure. The original receipt stays intact.

For exact stock the tab’s captain needs a live helm at this quay, stopped below one knot within 475 m, with sails furled, oars stowed and anchor up. The read uses the server plan without locking it, renewing the lease or awarding the starter grant. A missing captain, expired lease or remote tour yields public prices. A pin belonging to a different account fails before the board is read.

#### Product offers

`GET /api/v1/markets/product/{commodity}?ports=gn-3181402,gn-3164603` takes one catalogue id and one to eight distinct, comma-separated port ids. Send the ports nearest first. The response preserves that order and skips unobserved remote ports and those that do not list the good. A successful response contains only `{offers: [{port, buy, sell, stockBand, roomBand, cause?, observedAt, source, sourceRef?, serverTimeMs}]}`. The list can be empty.

`buy` and `sell` are the posted prices in soldi for the next unit from the captain’s perspective, read from observed stock on the same curve that prices orders ([order pricing](economy.md#order-pricing)); a larger order averages further along the curve. `stockBand` describes goods available for purchase and `roomBand` describes room for deliveries. Each is `scarce`, `low` or `plenty` under the [shared thresholds](economy.md#find-a-market-for-a-product). The product list always gives bands. Prices remain visible when either quantity is zero. Orders are priced again at the quay.

`GET /api/v1/markets/product/{commodity}/survey` returns the same offers for all known ports listing the good. Both product endpoints include live prices at a quay where the captain can inspect stock, even before going ashore. An expired helm lease leaves only recorded observations.

Both requests require a signed-in account and share the market rate limit and optional captain-pin check. An invalid port list returns 422 `invalid_ports`, an unknown good returns 422 `unknown_goods` and any unknown port rejects the page with 404 `port_unknown`.

A village food line can include `residentReserve`. The physical stock remains visible at the quay. Purchases can take at most `max(0, stock - residentReserve)`. The public stock band reflects that surplus and `residentsOnly: true` marks a closed buy side. Deliveries still use physical capacity. An excessive purchase returns `price_changed` with `available` measured in tradable units.

#### Trade leads

`GET /api/v1/markets/{port}/leads` answers "where does each good sell for the most" for the signed-in captain at that port ([trade leads](economy.md#trade-leads)). It is read-only and can be called anywhere, like a board. Response:

```json
{"leads": {"port": "gn-3164603", "tick": 998142, "surveyedAtMs": 1797161400000, "serverTimeMs": 1797162210000,
  "limits": {"rangeKm": 1500, "evaluate": 40, "nearby": 10, "keep": 3},
  "buy":  {"glass": [{"observedAt": 1797161400000, "source": "docked", "serverTimeMs": 1797162210000, "port": "gn-2512989", "km": 1071, "sell": 1576, "roomBand": "plenty", "units": 11, "profitableUnits": 44, "cost": 7104, "proceeds": 17104, "profit": 10000, "cap": 44, "ladder": [[1, 1576], [2, 3149], [5, 7840], [10, 15571], [11, 17104], [20, 30707], [44, 65259]]}]},
  "held": {"olive-oil": [{"observedAt": 1797161400000, "source": "docked", "serverTimeMs": 1797162210000, "port": "gn-3190261", "km": 419, "sell": 300, "roomBand": "plenty", "units": 60, "profitableUnits": 60, "cost": 11520, "proceeds": 17799, "profit": 6279, "cap": 60, "ladder": [[1, 300], [2, 599], [5, 1499], [10, 2995], [20, 5978], [50, 14861], [60, 17799]]}]}}}
```

- `buy` has one entry per good listed at `{port}`: buying here at observed stock (live at the quay), capped like **Max buy** by the captain's purse, free hold (the active hull's capacity) and the stock. `held` has one entry per good in the captain's hold, priced against its recorded cost (`cost` and `profit` are null when the stack's cost is unrecorded). A good can appear in both. An empty list means no buyer in range pays. Before the first order the captain has the starting purse and an empty hold, so `held` is `{}`.
- Each list is the `keep` most profitable buyers, then the best silver per km if it is not already among them. Buyers are other towns that list the good within `rangeKm` straight-line km of the quay (settlement positions), shortlisted as the `evaluate` dearest posted sell prices above the first unit's cost plus the `nearby` nearest of those. Limits are the tuning defaults in `coastal-markets.json` (`leads`).
- `profitableUnits` is the last unit whose observed resale price still covers its cost with a positive margin. For unpriced cargo it is the full saleable amount. The suggested `units` equals that amount except for purchases between markets where the larger target is at least three times the smaller. Those suggest a quarter, rounded up. Cost, proceeds, profit and ranking refer to the suggestion. `sell` and `roomBand` are what the buyer's board posts for one unit; `sell` equals the first rung. `ladder` gives the whole-sale proceeds at 1, 2, 5, 10… units up to `cap`, plus `units` and `profitableUnits`. Clients read other quantities on the straight line between rungs, which is never above the real proceeds. Prices are soldi.
- Each buyer uses its own observation time. The survey tick dates the request window only.
- Same session, captain header, rate limit and captain-pin check as the board. Errors: 401 `unauthenticated`, 404 `port_unknown`, 409 `captain_unknown`, 429 `rate_limited`.

#### Price history

`GET /api/v1/markets/history/{commodity}` returns 403 `market_fog` for signed-in players, including queries with a port. Global history would expose unobserved prices.

Transactions, lock order, ledger invariants and failure cases: [backend README](../backend/README.md#command-runner).

### Outposts

`/api/v1/outposts/{outpost}` sells food to a fort, tower, light, monastery or shore works. `{outpost}` is an id from [`points-of-interest.json`](../shared/data/world/mediterranean/points-of-interest.json). Rules and balance: [outpost provisions](economy.md#outpost-provisions). Registered captains only. A guest may dock, and keeps its sales in its own page. All three routes share the market's rate limit and honour the captain pin.

- **`GET`** answers `{board: {lines, stock, observedAt, serverTimeMs, purse, hold, cost, refits}, receipt: null}` while the ship lies off. Elsewhere `lines` is absent and `stock` is what the fleet saw on its last visit, or `{}` if it never called. An outpost has no buy price in any answer.
- **`POST {commandId, commodity, units, epoch, minTotal}`** sells, with exactly these five fields. `minTotal` is the least the sale may earn. The receipt is `{outpostId, outpostName, commodity, units, epoch, minTotal, total, profit, stockAfter, kind: "outpost", commandId, appliedAtMs, revision, purseMinor}`. `profit` is the total less what the goods cost, or null when that is unknown. The same `commandId` returns the same receipt.
- **Errors**: 401 `unauthenticated`, 403 `account_suspended`, 404 `outpost_unknown`; 409 `outpost_closed`, `not_wanted`, `helm_required`, `not_lying_off` (more than 475 m off, anchored, sails set, oars out or moving), `not_aboard` and `store_full` (both with `available`), `price_changed` (with `units`, `total` and `minTotal`), `idempotency_conflict`; 422 `invalid_order`, `unknown_goods`; 429 and 503 `busy`.

### Captain's log

`GET /api/v1/captain/log` answers the tab captain's [log](captains-log.md). Send `version` when you kept a copy. Registered captains only. It honours the captain pin.

- `entries` are rows `[kind, id, atMs, nearestPort|null]`. `kind` is `goal`, `port`, `landmark`, `place`, `species`, `outpost`, `good`, `ground` or `patron`.
- `counters` are running totals by measure. Money is in soldi.
- `more: true` means older receipts remain to be counted. Ask again with the new version.
- Errors: 401 `unauthenticated`, 409 `no_captain` and `captain_unknown`, 429, 503 `busy`.

There is no way to write to it. The answer to any movement, market or outpost order that changed the log carries `log: {version, entries, counters}` with only the new entries and the counters that moved. Apply it when `version` is yours plus one. Ignore it when it is not newer, and read the log again when it is further ahead. `POST /api/v1/movement/sync` takes an optional `look: true`, which makes the server check what is in sight of the ship on that poll.

### Stories

The rules are in [stories](stories.md). Registered captains only. All of it honours the captain pin and shares one rate limit per user.

- **State** travels as `story: {version, base?, open, threads, seaAt, quayAt, dress, done, finds, others?}` in the answer that changed it, or with the log when `story` is sent. `others` comes with the log and with a choice that can move the standing: `[[ms, points]…]`, the choices of the fleet's other captains that count towards it. With `base`, `done` and `finds` hold only what is new: apply it when `base` is your version, and read again otherwise. When `M` is current, the state is `{version}`, with `others` if there are any. The seed is never sent.
- **Offers** come with docking and with a movement poll that carries `look: true`. Nothing asks for one.
- **`choice`** answers `{receipt: {encounter, choice, end, silverMinor, change, "good:<id>"…}}`. `end` is the index of the end that was drawn, `change` the standing moved. The same `commandId` returns the same receipt.
- **`dress`** is whole: a slot left out goes back to the yard's own. The roster's `dress` is six codes, `"2.3.1.3.2.7"`, and absent on a ship as built.
- **Errors**: 401 `unauthenticated`; 409 `story_gone`, `story_needs`, `story_short`, `story_busy`, `story_moving`, `hold_full`, `captain_unknown`, `idempotency_conflict`; 422 for a malformed order; 429 and 503 `busy`.

### Town crises

The rules are in [town crises](town-crises.md). Registered captains only. There is no endpoint of their own.

- **Asking:** `POST /api/v1/movement/sync` takes an optional `crisis`, the `v` of the state you hold, or `""` for none. Anything but a string of up to 48 characters is a 422. Without the field nothing is read or sent.
- **Answer:** `crisis: {v, id, kind, port, stage, untilMs, goal, got, fleets, yours, met?}`, or `{v: "calm"}` between crises. It is left out when you hold that very state. `stage` is `warning`, `peak`, `better` or `worse`. `untilMs` is when the stage ends. `met: true` during `peak` means that the goal is reached: `untilMs` is then the next half hour, when the relief starts.
- **Helping:** sell a needed good through the [market](#markets). The receipt then carries `crisis`, the number of the crisis it counted for, and the answer carries the new state.

### Ship's company

`/api/v1/captain/company` holds the tab captain's [officers](ships-company.md). Registered captains only. It honours the captain pin and shares the market's rate limit.

- **`GET`** answers `{company}`: `{rev, crew, met, xp, forks, owed, unpaid, port, finds, paid}`, or null before the first captain. `crew` and `met` list officer ids. `xp` and `forks` are keyed by id. `owed` and `paid` are in soldi, `port` is where the last payday was and `finds` counts log entries at that payday.
- **`POST {commandId, epoch, action, officer, fork, total}`** takes no other field. `action` is `hire`, `release`, `fork` or `pay`. `officer` is an id from [`officers.json`](../shared/data/captain/officers.json), absent for `pay`. `fork` is 0 or 1 and matters only to `fork`. `total` is the silver the page showed, in soldi. The answer is `{receipt, company}`. The receipt is `{settlementId, action, officer, fork, total, purseMinor, kind: "company", commandId, appliedAtMs, revisionAfter}` and the same `commandId` returns it again.
- **Errors**: 401 `unauthenticated`, 403 `captain_unknown`; 409 `company_refused` with the reason in words, `price_changed` (with `total`), `insufficient_balance`, `helm_required`, `dock_required`, `hold_full`, `idempotency_conflict`; 422 `invalid_order`; 429 and 503 `busy`.

Any docking, market or outpost order that changed the company carries the same `company` object. Keep it when its `rev` is higher than yours. Market and outpost boards add `berthKg`, the hold the officers' gear takes (negative when the carpenter found room), and `haggle: {buy?, sell?}`, the percentages officers take off or add to this captain's own totals here. Both are absent when zero. `sea.hands` in movement answers holds the [officers at work](ships-company.md#at-sea) as bits, and is absent when there are none.

### Commissions

`/api/v1/captain/calling` holds the tab captain's [commission and callings](commissions.md). Registered captains only. It honours the captain pin and shares the market's rate limit.

- **`GET ?port=`** answers `{calling: {record, task, board}}`, or null before the first captain. `record` is `{rev, xp, traits, regard, taken, badge}`. `task` is `{rev, now}`, where `now` is the commission in hand or null. `board` lists the papers of `port`, and is empty without one.
- **`POST {commandId, epoch, action, offer, end, traits}`** takes no other field. `action` is `take` (with `offer`, a key from the board), `choose` or `finish` (with `offer`, the key of the paper in hand, and `end`, 0 or 1), `drop` (with that `offer`) or `carry` (with `traits`, the whole list to carry). `calling_refused` answers an order whose `offer` or `end` is no longer the one in hand. The answer is `{receipt, calling}`. The receipt is `{settlementId, action, purseMinor, offer?, work?, end?, patron?, total?, traits?, kind: "calling", commandId, appliedAtMs, revisionAfter}` and the same `commandId` returns it again, under a newer `epoch` too.
- **Errors**: 401 `unauthenticated`, 403 `captain_unknown`; 409 `calling_refused` with the reason in words, `helm_required`, `dock_required`, `hold_full`, `idempotency_conflict`; 422 `invalid_order`; 429 and 503 `busy`.

Any docking, market, fishing, hail or `look` answer that moved the commission carries `calling` with the parts that changed. Keep a part when its `rev` is higher than yours. After an order without an answer, read this endpoint again: what moved is not repeated.

### Unchanged answers

Every successful JSON `GET` under `/api/` carries an `ETag`, a digest of the finished answer (the added `log`, `story`, `company` and `crisis` included) with the server time left out, and `X-Server-Time` when the answer has a `serverTimeMs`. A request with that tag in `If-None-Match` gets an empty 304 when the answer is still the same. The tag is compared after the session, captain and rate checks, so it saves transfer and never opens a read. A `-gzip` or `-br` suffix added by Apache's compression is accepted.

Answers remain `no-store`. [`apiRequest.ts`](../frontend/apps/ocean-lab/src/apiRequest.ts) keeps the last 24 in the tab's memory, forgets them on a 401, and puts the time of a 304 in place of the old one wherever it appears. All JSON calls of the game outside the movement sync and the account pages go through that file. Two views that read the same path at once share one request, but not across an order.

A refusal thrown by the game rules (`CaptainRefusal`, `MarketRefusal`, `MovementException`, `ChartPinRefusal`) becomes its JSON error in `ApiExceptionListener`, for every controller.

### Market moves

The following endpoints require a signed-in account. Guests receive 401.

- **Feed** `GET /api/v1/markets/moves` returns `{moves: [], mine, limits: {watch: 8, thresholdBp: 400}, serverTimeMs}`. The captain’s own watch list, cargo types, name and seen mark remain available. No away summary is sent, even with `?away=1`.
- **Regional events** `GET /api/v1/markets/events` returns `{events: [], serverTimeMs}`. Numeric regional shifts could reveal changes outside the book. Nearby event rumours give only words.
- **Watched goods** `PUT /api/v1/markets/watch {goods: [commodity]}`: replaces the list. At most 8 different known commodities (422 `invalid_watch` or `unknown_goods`); an empty list clears it. Answers `{mine}` without `away`.
- **Seen mark** `POST /api/v1/markets/moves/seen {throughId}`: moves the mark to that entry. It never goes back and never passes the newest entry. Answers `{seenId}`.
- **Errors**: 401 `unauthenticated`, 409 `captain_unknown` (the header names another account's captain), 409 `no_captain` (watch or seen without a captain), 422 `invalid_input` (unknown fields or a malformed body), 429 `rate_limited`.

The account's naming choice is an HTML form on `/account` (`POST /account/market-name`, CSRF token `market-name`, `marketName=shown|hidden`), not an API endpoint.

### Chart pins

A captain's own pins on the world chart ([chart pins](chart-pins.md)). Signed-in accounts only: a guest gets 401 and keeps pins in the page. The tab's `X-Maestrale-Captain` header applies; without it the routes act on the default captain. Every success answers the captain's whole list, oldest first, with `Cache-Control: private, no-store`: `{"pins": [{"id": "0123456789abcdef0123456789abcdef", "x": -233984, "z": 827901, "icon": "pin", "good": "cork", "port": "gn-3164603", "note": "Cheap in spring"}], "limit": 100}`. `x` and `z` are world metres; `icon` is a mark id from `shared/data/world/chart-pins.json`; `good` and `port` are a commodity id and a settlement id, or null.

- **List** `GET /api/v1/captain/pins`. Captain read rate limit.
- **Set** `PUT /api/v1/captain/pins/{id} {x, z, icon, good?, port?, note?}`: adds the pin, or changes the one with that id. `id` is 32 lowercase hexadecimal characters chosen by the game (anything else is 404). With `port`, the server takes the town's own position and `x` and `z` may be left out; without it they must be whole metres inside the chart bounds. `note` is tidied to one line of at most 60 characters. A town carries one pin per good: a second pin of the same good at the same town changes the first, and the answer shows it under its existing id. Repeating a request changes nothing.
- **Remove** `DELETE /api/v1/captain/pins/{id}` with an empty JSON object as body (state-changing requests are JSON). Removing a pin that is gone succeeds.
- **Errors**: 401 `unauthenticated`, 409 `captain_unknown` (the header names another account's captain), 409 `no_captain`, 409 `pin_limit` (the chart already holds `limit` pins; changes to existing pins still pass), 422 `invalid_input` with `fields` (unknown mark, good, town or field, a place off the chart, a note that is too long), 429 `rate_limited` (writes: a burst of 30, then 10 per 10 seconds per account).

A write locks the captain row and nothing else, and keeps the captain's `revision` ([storage and concurrency](chart-pins.md#storage-and-concurrency)).

### Expected arrivals

`GET /api/v1/arrivals` answers the same board to every signed-in captain: the NPC traders due at each port within the window, as a coarse level ([rules and decision](economy.md#expected-arrivals)).

```json
{"serverTimeMs": 1797163212345, "fromMs": 1797163200000, "untilMs": 1797166800000, "nextMs": 1797163800000,
 "windowMs": 3600000, "levels": ["quiet", "busy", "crowded"],
 "ports": {"gn-3164603": {"level": "crowded", "npcTraders": 14}, "gn-3176219": {"level": "quiet", "npcTraders": 7}}}
```

- `ports` lists only ports with at least one trader due; a missing port is `quiet` with 0. `level` is one of `levels`, in rising order. `npcTraders` counts NPC merchants only: no player ship, voyage, actor id or name ever enters the answer.
- The board changes at `nextMs` (each 10-minute tick); clients keep it until then. Like every API answer it is `Cache-Control: no-store`.
- Guests and signed-out visitors get 401 `unauthenticated`; the game counts the built-in timetable for them in the browser. 429 `rate_limited` above a token bucket of 10, then 2 per minute per user.
- It is never part of the [movement poll](movement-sync.md#api).

### Game client notes

The online build ([online mode](client.md#online-mode)) plays the Mediterranean game:

- `GET /api/v1/auth/session` decides the first screen. Its `guestPlay` is read as on only when it is `true`; a failed check is Harbour closed, never a guest voyage. Sign-in, registration, password reset and sign-out go through `@aos/game-api`.
- A signed-in captain joins `/api/v1/movement` and trades through `/api/v1/markets/{port}`. The client keeps no copy of the purse or hold; a 401 from the market opens the sign-in dialog over the running scene.
- The game never calls the [market moves](#market-moves) endpoints: the list they send is always empty.
- An open market reads its board every minute and the [trade leads](#trade-leads) only when the board changed.
- A guest calls no captain or market endpoint: the voyage runs the solo market rules in the page and is never sent to the server or imported into an account on registration. It calls only `POST /api/v1/auth/guest` and the [movement routes](movement-sync.md#guests), so its ship is seen on the shared sea.
- Signed-in play reads the outfit through `/api/v1/captain` and commissions or updates the captain on save. The client sends no `X-Rules-Version` header.

### Interim presence reports

Request: `{"sceneId": "sea:lab-region", "x": 1520.5, "z": -830.2, "headingDeg": 74, "speedKn": 6.5}`. `x` and `z` are world metres at sea, or town metres for `port:velastra` and `port:torre-grigia`. `speedKn` is optional.

```json
{"outcome": "stored", "serverTimeMs": 1796652000000, "leaseUntilMs": 1796652035000, "nextPollMs": 3000}
```

`outcome` is `stored`, `throttled` (less than 3 s since the last stored report; nothing written) or `rejected_jump` (the move is faster than the scene allows; the last plausible position is kept). An unknown scene is 422 `scene_unknown`; a position outside the chart or port area is 422 `position_out_of_bounds`.

**This is not the protocol described above.** The client reports its own position and the server only bounds it. It feeds the admin world view and nothing else: no gameplay rule, trade or docking check may read it. No game build calls it since the shared sea moved to [movement sync](movement-sync.md); the admin's online status and counts read the movement lease instead. The `/presence/sync` row of the proposal, with movement plans, nearby players and chat, replaces it. Details: [backend README](../backend/README.md#presence-and-the-world-view).

## Daily fishing grounds

The Mediterranean build selects a bank by the UTC day modulo the number of surveyed spots for that port. The following proposal concerns a future regional draw.

The proposed server sends `"fishingDay":{"seed":59644,"utcDay":20800}` for the active region in the existing throttled `/presence/sync` response. Both fields are unsigned 32-bit integers. Use `floor(serverTimeMs / 86400000)` for the day, independent of the sailing calendar. On entry, reconnect and the first sync after UTC midnight, rebuild the chart from the [regional areas](../shared/data/economy/fishing-areas.json). Ignore stale scenes. If the draw is missing, malformed or inconsistent with server time, suspend new casts until the next valid sync.

The [offline PHP reference](../tools/economy/daily-fishing.php) takes the first four bytes of HMAC-SHA256 over `aos/fishing/v1/{regionId}/{utcDay}` as a big-endian unsigned seed. Inject one persistent random 32-byte key per world on the server only. All workers and captains share the same draw. No midnight job or per-player seed storage is needed. The day selects one of two disjoint banks so consecutive grounds move even if seeds collide. Run `php tools/economy/check-parity.php` on 64-bit PHP to compare against the [shared vectors](../shared/data/economy/fishing-parity.json).

Rate-limit cast and haul commands per captain. Accept an idempotency key and, for haul, the server-issued cast ID. At cast, regenerate the current grounds and verify the ship's accepted position, speed, gear and cooldown. Never trust a client clock, seed, ground, trajectory or catch. Save the accepted circle, stable ground ID, day, rules revision and server times with the cast. Midnight moves new casts only. Restore an open cast on reconnect until haul or expiry.

At haul, check the accepted trajectory against the original circle for the entire bounded interval. Follow the [stock and catch transaction](wildlife.md#83-stock-and-catches). Lock the captain and cast before stock. Keep stock and cooldowns keyed by stable ground ID across midnight. Consume the cast atomically with the stock debit, hold credit, ledger and receipt. Roll back together on failure. A retry returns the saved receipt and a different key cannot settle the cast again.

## Regional events

These are the island lab's daily draws. Mediterranean market events (harvests, storms, blockades) are [regional market events](economy.md#regional-market-events).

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

## Kraken orders

A signed-in `POST /api/v1/movement/sync` may include `kraken`. The [typed reader](../frontend/packages/net-sync/src/kraken.ts) accepts these fields.

- `window` contains the name, world `x` and `z`, `radiusM`, `startsMs`, `endsMs`, `maxParticipants`, `rewardSilver` and `rewardPerExtraSilver`. Times are server UTC milliseconds. It is the hunt the ship is in, or else the nearest Kraken still open to this captain.
- `others` lists further Kraken in the same form, for the chart. A missing event clears every mark.
- `waiting: true` means the fight has reached capacity. No combat orders or damage apply while waiting.
- `battle` contains the window id (`startsMs`), participant `revision`, encounter `cursor`, deadlines, committed `pass`, strength, ships, own hull, kits, ammunition, reload and permitted actions. A terminal snapshot includes the result and `shareMinor` in soldi. A withdrawal notice is sent once. A sunk ship keeps receiving results at normal speed.
- Active fighters receive `pollMs` and a matching `nextPollMs` of 1000. Use the existing sync loop. Retain the last standing and patrol offer when a combat poll omits them. The patrol deadline still applies.

Send `POST /api/v1/movement/kraken` with the signed-in tab's captain pin and JSON `{epoch, id, revision, commandId, order}`. Use `fire`, `brace` or `repair`. Keep using normal helm intents to turn, sail or row away. Do not send a target, time, hit, cargo or prize. The server checks its own [movement and combat state](pve.md#request-driven-encounter-simulation).

An accepted reply contains `{commandId, serverTimeMs, opened, salvo, battle}`. `opened` counts newly opened powder and shot sets. Each outgoing round in `salvo` has a station, nominal damage and arrival time `dueMs`. The returned battle and subsequent syncs determine actual results. Under the same epoch retry a lost reply unchanged. Order by cursor, breaking ties by server time. Discard replies for an old epoch.

Extra fields and invalid data return 422. Conflicting command keys, stale revisions, a closed encounter and unavailable actions return 409 with `idempotency_conflict`, `encounter_stale`, `encounter_closed` or `order_unavailable`. Refresh the helm on the next sync. Normal lease errors still apply. Orders share the intent bucket. Contention can return 503. Active fights reject attempts to start an offline voyage or leave by API with `offline_encounter`.

## Practice duels

Two signed-in captains on different accounts can use `POST /api/v1/movement/duel`. Use the tab's captain pin. Send the lease `epoch`, a unique `commandId` and an `order`. An `invite` names a public movement actor with `targetId`. For `accept`, `decline`, `cancel` or `fire`, send the duel `id` and the caller's latest `revision`. Only `fire` takes a `side` (`port` or `starboard`). The server evaluates both plans, weapon readiness, ammunition and contact at command time.

A receipt returns `commandId`, `serverTimeMs`, `opened` and `duel`. A lost reply can be recovered with the identical command. Both `movement/join` and `movement/sync` can include the private `duel` snapshot. Use `nextPollMs` on the existing movement loop. Never charge for a replay or apply a hit locally. The [wire fields, rejection cases and transaction rules](duels.md#orders-and-snapshots) describe how to reconcile command and sync responses.

## Pirate tolls

Signed-in `POST /api/v1/movement/sync` may include `toll`. Missing or null means no offer. `safe` lists negative NPC IDs with passage among nearby armed patrols in range. A patrol event includes `status` (open, paid, cargo or skip), `targetId`, `name`, `issuedMs`, `deadlineMs` and `amountMinor` in soldi. Times are UTC milliseconds. Show the payment controls only while open. A cargo event reports the catalogue value already taken.

Send `POST /api/v1/movement/factions/toll` with the captain pin and JSON `{commandId, epoch, targetId, issuedMs, action}`. Use `pay` or `refuse`. The server identifies the quote by captain, NPC and issuance time. The receipt includes action, patrol, amountMinor debited, purseMinor remaining, commandId, appliedAtMs and revisionAfter. Retry a lost reply unchanged. A reused key with different fields returns 409 `idempotency_conflict`. An expired, settled, protected or out-of-range order returns 409 `toll_closed`. Refresh by sync. Normal lease errors still apply. Invalid fields return 422 and lock contention can return 503.

An explicit refusal or a confirmed `menace` faction signal can start an [NPC engagement](npc-combat.md). Its private `duel` is part of the toll receipt or the signal’s `receipt` and is stamped by `appliedAtMs`. Join and sync also return the current engagement. A negative `opponentId` identifies the scheduled ship in `duel.npc.plan`. An optional `duel.npc.escort` identifies an ally. Its shots have their own negative actor ID. Keep the ally’s identity for earlier shots if it withdraws. Send only `fire` through the [duel order endpoint](duels.md). Escape uses normal movement.

A new pursuit starts at the captain’s current condition, recorded in `duel.npc.startHull`. During the fight display `duel.hull` for current damage. The private survey still shows the last settled condition. On resolution the crew keeps at least 35 of 100 points for sailing, even when the combat result shows zero. Escape, victory and disconnect all keep the damage through resolution. Calculations stop at the old lease if the captain disappears. The crew never spends silver automatically. A pursuit without `startHull` began under the earlier temporary damage rules. It finishes under those terms. Practice duels, Kraken hunts and their patch kits leave the owned hull unchanged.

## Market notes and news

Signed-in captains use the usual tab pin and JSON headers at `/api/v1/market-notes`. GET returns up to 20 unexpired incoming `offers`, dockside `rumours`, `serverTimeMs`, `reports` and a nullable [harbour bulletin](living-reports.md#scope-and-reads). The `bulletin` contains `{port, issuedAt, arrivals, overdue, storms, relief}` while ashore. Both this endpoint and `GET /api/v1/bank` include the server clock in milliseconds for relative times. Each offer includes `seller` (captain id), `name` (offering captain’s name, falling back to the account display name for unnamed captains), `offerId`, `priceMinor`, `expires` (UTC ms) and `ports` mapping port ids to original UTC milliseconds.

Each [food report](economy.md#finding-a-food-shortage) carries `{port, observedAt, source, severity?}` with the settlement ID, UTC milliseconds and either `harbour` or `tavern`. Severity is `warning` for dwindling supplies, absent for ordinary famine and `severe` when every staple is below 10%. An active lease and a server-recorded shore visit are required. At sea `reports` is empty. A report grants no remote quote or market book entry. Existing market book entries can include `severeFood: true`, calculated solely from their frozen observations.

POST an offer with `commandId`, `epoch`, `recipient` (captain name), `port` (id or `*`) and integer `priceMinor` (zero gives a gift). POST acceptance with a new `commandId`, the buyer's `epoch`, `seller` and `offerId`. The server retrieves the terms. The receipt includes the offer id and, on acceptance, the applied entry count in `entries`. Retry uncertain responses with the identical body. A 409 such as `note_stale`, `note_expired`, `note_faction` (one Merchant and one Pirate fleet), `note_trade_first` (the buyer has not yet sold at a profit in enough ports to pay for notes; goods a captain had already bought in a port do not count there), `note_sold_limit` or `note_bought_limit` leaves the exchange unsettled. See [market news and notes](economy.md#market-news-and-notes).

POST `/api/v1/movement/hail/{target}` with the helm epoch accepts negative NPC ids and may include `news`. A successful new merchant observation includes `departure: {port, observedAt}` so guests can check their own local economy at that time. Positive targets still signal a player. Dock replies include `bookChange`. Market book entries carry optional `sourceRef` for the ship or giver and retain the original `observedAt`.
