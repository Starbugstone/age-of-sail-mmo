# Maintainer decisions

Decisions taken by the maintainer that settle open questions in the other docs. Newest first. Each entry states what was decided and what it changes.

![Maintainer decision map](diagrams/decision-map.svg)

*The diagram summarises early decisions and votes. Dated entries below record subsequent changes.*

## 2026-12-13 — Server-owned captain and interim berth

The maintainer asked for each account to carry the in-game state, with the backend as the source of truth and the game as a cache. The first backend slice owns the captain.

| Topic | Decision | Consequence |
| --- | --- | --- |
| Authority split | Purse, hold, entrepot, owned hulls and outfits, active hull, look and guide are **server-owned and verified**: integer soldi on the `captain` row, cargo and item rows, every silver and cargo change in an append-only ledger in the same transaction. The client sends intents only. | [API](api.md#captain), [backend README](../backend/README.md#captain). Lab saves never seed an online captain; the starting purse comes from `lab-trade.json`. |
| Interim berth trust | Until server movement decides docking, the client's dock claim is **trusted within a bound**: a dock at S is accepted only once the straight line from the last departure to S could have been sailed at 42 m/s (`shared/data/economy/online-interim.json`, server clock). Re-docking at the port just left is immediate. The first refusal per leg is audited. | A modified client can dock without sailing, at most once per straight-line minimum passage, and can create neither silver nor goods. Presence reports are never read. Movement replaces the claim behind `App\Captain\CaptainLocation`; the movement transition must lock the captain row first. |
| Not online yet | Fishing, contracts, PvE and piracy depend on simulation outcomes the server cannot check. They stay offline-demo features until server movement lands. | `features` in the bootstrap answer says what the online game may offer. |
| Transactions | One lock root per captain (the `captain` row), a fixed lock order, receipts keyed by the client's command id, at most 3 attempts on deadlock then 503 `busy`. Rejected commands are not stored. | [Command runner](../backend/README.md#command-runner) |
| Access control | `security.yaml` denies `/api/v1/` to anonymous requests except `/api/v1/auth/`; controllers also carry `#[IsGranted]`. `GET /api/v1/auth/session` always answers 200 so the game boots without a 401. | A test sends an anonymous request to every API route. |
| Account deletion | Cascades through the captain, receipts and ledger. | Accepted for alpha; evidence of cheating is lost with the account. Retention is decided with IP retention before launch. |

The 42 m/s cap, the rate limits and the 5 s lock wait are tuning defaults to measure against real sailed passages.

## 2026-12-13 — Trade authority seam for the server-backed game

The game will keep the captain's purse, cargo, berth, ships and look on the server. This first step changes no offline behaviour: it gives the client one interface that the offline lab and a later server-backed authority both implement.

| Topic | Decision | Consequence |
| --- | --- | --- |
| Interface | `TradeAuthority<Look>` in `@aos/trade-lab` lists exactly what the ocean lab uses. Reads (`state`, `snapshot`, `now`, `observe`) stay synchronous for the fixed step and render loop. `dock`, `undock`, `trade`, `transfer`, `outfit`, `showGuide` and `setLook` return `LabCommand<R>`: a result, or a promise that resolves (never rejects) with one | `LabTradeAuthority` still returns plain values. `startLab` takes the authority from an optional factory, defaulting to the lab one |
| Snapshot | `buildSnapshot()` is a pure function shared by both authorities. The snapshot gains `authority: 'lab' \| 'server'`, `features` and `pending` | Offline: `'lab'`, every feature on, never pending. A golden test pins the offline snapshot to its form before the extraction |
| Callers | `settle(result, onOk)` runs the continuation at once for a value and on resolution for a promise. Sim changes after dock and undock, hull reloads and snapshot publishing all wait for the result. `resetShip` and `setPose` move the ship only after a successful undock, and do nothing while a command is pending. Dialogs disable their buttons and show "Confirming…" while a command is pending | `window.__aosLab.control` still returns results synchronously and throws if it ever gets a promise, so the Playwright recipes are unchanged |
| Features off | Contracts (the tavern book and the active-contract choices), the pirate patrol (the hunt panel and the ship-orders engage), merchant raids, fishing and repairs read `snapshot.features` and show "Offline demo only — opens when ships sail on server time" when they are off | Online: off unless both the server's `features` and the client turn them on (only trade, entrepôt and shipyard today) |
| Online authority | `ServerTradeAuthority` (`src/account/serverAuthority.ts`, online build only) mirrors the server's captain into the save shape. Money and cargo are pessimistic: one command in flight, the mirror replaced by the server's answer, refusals included; the pure lab rules only refuse instantly before a request. Look and guide are optimistic and rolled back. A lost answer is retried with the same `commandId` (1, 2, 4 … 30 s, honouring `Retry-After`, 60 s in all), then the captain is refetched and the player told the command was not confirmed | [Online mode](ocean-lab.md#online-mode). `lab.ts` is unchanged: the online build passes its factory to `startLab` |
| Online cache | `aos.online.captain.v1.<userId>` paints the captain at once; it is revalidated (`GET /captain?knownRevision`) before the first command. `aos.online.voyage.v1.<userId>` keeps the position locally. Both are cleared on sign-out and for any other account. `aos.tradeLab.v1` is never read, written or deleted online; a one-time notice says demo progress stays on its device | If the server's berth, hull or look no longer match the running scene (another tab or device), the page reloads from the updated cache |
| Commission | A signed-in account without a captain picks a look, then `POST /api/v1/captain`. The captain's name is the account's display name, as the server decided; there is no separate name field | Repeating the commission returns the same captain |
| Guest play | `GET /api/v1/auth/session` carries the admin's `guestPlay` switch; only an explicit `true` opens it, and a failed session check is Harbour closed, never a guest voyage. When open, the front door offers **Sail as a guest** ("Nothing is saved when you leave."); when closed it says guest voyages are closed. A guest plays the demo rules (`LabTradeAuthority`, every feature on) against an in-memory store: nothing is written to `localStorage` (not `aos.tradeLab.v1`, not the captain or voyage caches), nothing is sent to the economy or captain endpoints, and nothing is imported into an account on registration. A new hull is refused, because the lab rebuilds the ship by reloading the page. An always-visible status line says "Guest voyage — nothing is saved when you leave. Register to keep your captain and cargo." with Register and Sign in links marked "(ends this voyage)" | A reload or leaving loses the voyage and returns to the front door (`?door=register` or `?door=sign-in` opens that form). `OnlineAccount.identity` is a `PlayerIdentity` (`captain` with `userId` and `displayName`, or `guest`), so the shared sea can join guests later without reading the session |

## 2026-12-13 — Backend on Symfony 7.4 LTS and PHP 8.3

The hosting account runs one PHP version for every site: 8.3, because several other production sites haven't been checked on 8.4 yet. PHP 8.4 and 8.5 are installed, and the maintainer plans to move the account later. Symfony 8 needs PHP 8.4, so the backend is pinned to **Symfony 7.4 LTS** (security fixes until November 2029) with `config.platform.php` set to 8.3.0, so Composer can't lock packages that need 8.4.

| Topic | Decision | Consequence |
| --- | --- | --- |
| Versions | Symfony 7.4, doctrine-bundle 2.x, doctrine-migrations-bundle 3.x, monolog-bundle 3.x, PHPUnit 12; Doctrine ORM 3 and DBAL 4 are unchanged | The local Docker image runs PHP 8.3. CI runs the backend on 8.3 and 8.5, and the release build on 8.3. |
| Behaviour | Configuration changed, not behaviour. A few Symfony 8 features are replaced by equivalent code: the refresh-time user check moved into `User::isEqualTo()`, the allowed `APP_ENV` values are enforced in `Kernel`, and tests select the mock session storage | [Backend README](../backend/README.md) |
| Returning to Symfony 8 | When the maintainer moves the account to PHP 8.4 or later: raise `config.platform.php`, move to Symfony 8.x and drop the replacements above | PHP 8.3 security support ends on 31 December 2027, so the move must happen before then. |

## 2026-12-13 — Accounts, admin panel and deployment

The maintainer asked for the backend to start now, with email sign-in, an admin panel and the O2switch auto-deploy used by the other projects.

| Topic | Decision | Consequence |
| --- | --- | --- |
| Accounts | Email and password, with email confirmation and password reset. Supersedes "guest access only" in the [start-up choices](#2026-12-07--start-up-choices). | Mailpit starts with `make up`. Production needs a mailbox (`MAILER_DSN`). Guest play stays possible later as a separate design. |
| Admin panel | Server-rendered Symfony pages under `/admin`: overview with statistics, players (search, suspend, roles, end sessions, reset, delete), audit log and a live world view polled every 3 s. | No WebSockets or SSE. Every administrator action is audited. [Backend README](../backend/README.md) |
| Live positions (interim) | Until server-approved movement exists, a signed-in client reports its position with `POST /api/v1/presence/sync`. The server bounds the scene, coordinates, rate and jump distance, and uses the report **only** for the admin world view. | No gameplay rule may read it. The [presence design](presence.md) replaces it with movement plans. The ocean lab does not call it yet. |
| Deployment | The `symfony-vite` profile of the test-auto-deploy controller, copied unchanged at `9e94f20`. CI gates every deployment. | [Deployment runbook](deployment.md). The domains, databases and tokens are still to be set up by the maintainer. |
| Preprod | `develop` deploys to a preprod target with its own domain and database; `main` deploys to production. Pull requests go into `develop`; a release is a pull request from `develop` into `main`. | CI runs on both branches. GitHub Pages still publishes from `main`. [Release flow](deployment.md#release-flow) |
| What `/` serves | The online build of the ocean lab (`npm run build`): a sign-in front door, then the game, until a game shell exists. Symfony serves `/api`, `/admin` and the account pages. | The GitHub Pages demo is the separate `npm run build:demo` and never calls a backend. [Online mode](ocean-lab.md#online-mode) |
| Backend gates | PHPUnit with DAMA transactions, PHPStan level 8, PHP-CS-Fixer (`@Symfony`), Symfony lints and migrations up/down/up on MariaDB 10.6 in CI. Deptrac is not added yet. | `make backend-check` runs the same gate locally. |

The interim presence report, the audit retention (90 days with IP addresses) and the lab at `/` were implementation choices made with this request. The maintainer may revise any of them; IP retention needs a decision before launch.

## 2026-12-13 — Game name: Maestrale

The game is called **Maestrale**, after the north-westerly Mediterranean wind. The working title "Age of Sail MMO" is already in use elsewhere and is retired. Use Maestrale in every player-facing string, page title, doc heading and skill description. "The age of sail" stays acceptable as the name of the historical period.

The internal code namespace is unchanged for now: the `@aos/*` package scope, `AOS_*` environment variables and shader defines, the `aos`/`aos_test` database schemas, `aos-*` Compose project names and the `aos.tradeLab.v1` save key. Renaming them touches every package and invalidates local saves and database volumes, so it waits for a coordinated pass when no other branches are open. The GitHub repository and Pages URL (`age-of-sail-mmo`) also keep their names until the maintainer renames the repository.

## 2026-12-12 — Rotating demo events

Keep the demo useful for replaying a specific voyage. Many events in the future game will follow a rotating server seed. The [local schedule](gameplay-demo.md#replaying-a-regional-draw) uses the existing real UTC day for now. Each event has an independent named draw. Keep the weather service, settlement ownership and private chance rolls separate. The [API proposal](api.md#regional-events) describes the transition to a server-issued schedule. The three jobs, fees, distances and encounter timings are tuning choices for playtesting.

## 2026-12-12 — Regional fishing and settlement control

The [server issues a daily seed](api.md#daily-fishing-grounds) for all captains in a region and decides who controls each port. A change of fishing grounds does not invalidate a cast already accepted. Personal reputation stays separate from [settlement control](api.md#settlement-control-and-faction-wars). Port ownership can change as a result of faction wars. The offline demo uses a date-based seed and an example control snapshot, with no simulation of a war.

## 2026-12-12 — Live Mediterranean weather and daylight

The [online server](architecture.md#mediterranean-weather-and-daylight) will fetch current weather across the Mediterranean every hour and calculate local time, sunrise and sunset from real-world locations. Each region’s live wind direction and strength will govern sailing there. If a storm hits the Greek coast after dark, captains there should sail through a storm at night while other regions keep their own conditions. The single-player demo keeps its local forecast and 36-minute day.

## 2026-12-12 — Waypoint steering and arrival

Sail and rowing orders keep the pilot on course. Manual steering, Clear and Escape cancel the whole route. Carry sail through intermediate marks. Plan the final approach to stop at the mark, including when sailing to a single waypoint. This supersedes the earlier rule that any manual input overrides the pilot. [Approach model](wind-physics.md#9-tacking-navigation-and-waypoints)

## 2026-12-12 — Factions and port access

Start with Pirates and Merchants. The full game will add more factions and restrict access to certain ports by faction. Keep admission rules with port data so adding a faction does not require rewriting docking logic. The [faction design](game-design.md#factions-and-port-access) leaves the specific restrictions open. Both demo ports currently accept all captains.

## 2026-12-12 — Gameplay demo before the MMO backend

Use the [single-player demo](gameplay-demo.md) to judge the visuals and hands-on gameplay. Review sailing, graphics, weather, land generation and the optional pirate encounter. Build one walkable port at Velastra and test the journey from deck to street and back. Keep the two existing fixed-price markets for gameplay and regression tests. Economy balance, market simulation, the wider world and multiplayer belong to the backend milestones. This supersedes the earlier proposal to test a third market before M0.

Each player has **one private entrepôt across all ports**. A rare item stored in Velastra frees space aboard and can be retrieved in Torre Grigia. Changing ships leaves the store intact. The hold and entrepôt use item icons, counts and stack limits. Explore the harbour in third person with a customisable captain and skeletal animation.

Keep the standalone ocean lab for regression tests. The backend owns movement, inventory, money and progression once online. Local saves carry no rights into the MMO.

### Local implementation notes

Going ashore at either port suspends the helm, sailing simulation, ocean rendering and sea audio. The voyage loads the harbour interface and required WebGL code up front so an open tab can still enter port after a Pages deployment replaces the hashed scripts. The lab builds the scene and loads the [skinned captain](provenance/velastra.md) on arrival. It uses the arrival sky, docked hull, local walking bounds and a third-person camera. Boarding disposes the harbour scene. The voyage record carries the last valid walking position and saved appearance. Restoring a position requires a berth at the same port.

The lab now starts with the optional wind trails off. On a low camera orbit their white strokes could cross the skyline or resemble foam moving with the camera. **Help → Wind lines** restores the assist and remembers the choice. This changes the initial setting described in the [earlier wind decision](#2026-12-08--wind-lines-assist-maintainer-decision). The [wind cues](wind-physics.md) on the sails and sea remain active.

The [inventory prototype](gameplay-demo.md#personal-entrepôt) stores counts per commodity and derives stacks for display. One local transfer updates both stores and delivery progress together. The seven eligible goods, stack sizes and storage capacity are provisional. The online eligibility rules remain open.

The lab keeps the voyage and economy in a single browser record so a cast and its location recover together. A docked ship can change hulls by reloading at its berth after a successful purchase. A local shipyard and optional delivery guide test progression. [Prices and effects](economy.md#local-shipyard) are provisional. Cosmetic hull trim and damped contact motion remain separate from sailing, damage and trading rules. Any future online ownership or combat state would require server authority.

The [demo pirate patrol](pve.md) runs continuously in the existing fixed sailing step. Crossing the marked radius starts a pursuit. The lab authority reads the captain’s course, speed, position, ship and hold, advances the raider and settles consequences. No separate arena, interaction pause or per-frame storage writes are needed. A lightweight helm model lets the pirate lead a moving target, circle, close or withdraw in the open-water patrol. The player ship retains its sailing model, with a brief speed loss after ramming and a reduced speed ceiling on a badly damaged hull. The view renders impacts and tracking independently. Online play would move all simulation and settlement decisions to the server.

Ramming is a consequence of physical contact. The lab authority reuses the sailing model’s waterline capsule test and records a single impact on contact entry. Boarding commits both crews’ odds and a single roll with the encounter revision. The rendered crew, ropes and sound follow simulation time. The [boarding rules](pve.md#boarding) describe the provisional odds and penalties. Local saves are editable and have no authority online.

## 2026-12-10 — One Medium water program through weather and dusk

The water uses a continuous cloud and daylight fade on Medium. Weather and time can change while a voyage is running. Compiling a second program on that path caused stalls and changed the foreground crests abruptly at dusk. Precompiling both versions would still require matching their appearances at the handover. The single program preserves per-pixel spilling crests and near capillary detail. The paired Intel UHD measurements put the paused midday and daytime storm at 13.8 and 15.4 ms p50, respectively. Medium reaches 21.1 ms at storm dusk and 21.1 ms at night, compared with 20.8 and 20.7 ms on the pre-water main branch (13a9b22). On High, the daytime storm and coastal water draw each cost 38% more GPU time at p50. Whole-frame p50 rose by 2.7 ms in the storm and 3.4 ms on the coast. The moving coastal passage reaches 14.4 ms p50 and 16.6 ms p95, including its wake uploads. [Third-pass measurements and moving route](ocean-lab.md#water-review-third-pass)

Keep the world-space stern lights independent of the wake texture. In the follow-up, Medium costs 17.1 ms at dusk and 17.3 ms at night. The same run measured 21.1 and 21.2 ms on merged main (aa704c8). [Lantern visibility and timings](ocean-lab.md#stern-lantern-visibility)

## 2026-12-09 — Wake pressure and the default water budget

Medium keeps the fitted waterline, the shoreward-moving breaker and depth-dependent absorption. It evaluates sky colour, broad wind packets and haze on the displaced mesh. Under a daylit, heavily overcast sky, a diffuse highlight follows the pressure arm. Low sun, moonlight and lanterns still use a resolved optical slope. The camera can read the smaller spume pores, caustics and rain rings on High. Rain rings fade as the sea begins to break. Medium caps the shared crest spray at 60 quads and the rain at 330. The water still takes one draw and the local wake field uses 576 KiB of GPU texture memory on every preset.

The paused Intel UHD comparison at native 1080p puts Medium at 14.4 ms p50 at midday and 14.2 ms in a 40 kn storm, down from 17.0 and 18.0 ms in the first review. Both p95s round to 16.7 ms. The coastal camera reaches 16.8 ms at p50 on Medium and 22.0 ms on High. The default keeps per-pixel direct highlights and foam detail at the cost of interpolating the broad diffuse lighting.

The straight track and curved track share the shipyard waterline measurements. The near bow slope ends at the stern and the history widens from the same five-percent-of-beam offset. Curvature limits the inner wake to three quarters of its turn radius. Defer hull reflections, geometric bow displacement and airborne storm spindrift until separate captures and hardware profiles justify each of them. [Water audit and measured costs](ocean-lab.md#water-review-second-pass)

## 2026-12-09 — Water depth, breaking surf and ship wakes

The ocean lab keeps one opaque WebGL 2 water draw. A bounded, timestamped stern history feeds separate surface foam, hull contact, entrained bubbles and pressure-ridge channels. The latter turns reflected light along the widening wake on Medium and High. The same bathymetry used for shoaling sets the optical depth and surf line. High spends additional material work near a visible bed, breaking foam or rain. The hull, wildlife and navigation continue to sample the shared wave surface. No new network messages, persistent state or auxiliary render targets are involved. [Audit, preset costs and verification](ocean-lab.md#water-review-9-december-2026)

## 2026-12-09 — Scrub, exposed beds and the golden-hour sky

Recover olive-green scrub on the south-facing approaches and keep limestone exposed on steep faces. Retain broad pigment contrast offshore while fine rock relief fades with viewing distance. Keep the golden-hour zenith blue until the sun approaches the horizon. The solar glow and its opposite horizon can warm earlier. Both decisions preserve the established scene lights and the authoritative region. The existing water shader samples `horizon()` for far-sea haze. Accept the measured dusk warmth at sea to keep the horizon continuous. The coordinated sea and sky review will decide full dusk reflection parity through `AOS_SKY_AIR`.

From the ship, spend the 30 detailed olive slots on the nearest qualifying crowns within 305 m on Medium and 340 m on High. The two ports and the back of the beach have authored grove centres within those sightlines.

[Material calibration and measurements](provenance/world.md#third-review--scrub-bedding-and-the-golden-hour-sky)

## 2026-12-09 — Preserve ship lighting on the island approach

Restore the established solar and hemispheric light curves for the whole scene. Tune the limestone, scrub and wet sand in the terrain material. Land, ship and water use the existing scene fog. Direct ridge occlusion follows daylight and the blended clear-sky fraction. Put the available olive triangles into the nearest crowns and derive their ground contact from the visible instances. Medium and High animate foliage when motion is enabled.

A coordinated sea and sky review will decide filmic tone mapping and grading. The scenery revision also defers cliff overhangs and rock kits, real directional shadows, emissive night windows, a new cumulus atlas and ground clutter.

[Revised terrain, assets, lighting and costs](provenance/world.md#review-revision--limestone-grove-selection-and-atmospheric-light)

## 2026-12-09 — Light and vegetation on the island approach

Keep the coast on the shared heightfield. Cliff bedding, wet sand, canopy shade and haze can change the appearance of a face down to the waterline without moving its vertices or the harbour obstructions. Use the existing environment direction and fog colour for ridge shadows and aerial perspective. Keep the sky and sea on their shared celestial directions and cloud density. Medium adds material relief and clustered olives, High adds finer pigment and cloud-edge lighting, and Low skips the additional tree batches and ridge lookups. Defer cascaded shadow maps and displaced cliffs pending a hardware profile and a geometry envelope at the coast.

[Ranked audit, source assets and rendering costs](provenance/world.md#island-material-and-lighting-review-december-2026)

## 2026-12-09 — Sweeps, anchoring room and mooring alongside

The port playtest triggered the earlier decision to revisit sweeps. **Row (O)** puts out the sweeps and the same order ships them. The crew can row with any sail plan. They can pull a hull through the eye of the wind with canvas still set, then let the sails take over on a reach. The faster of the sail and sweep targets drives the hull. Empty-hull sweep defaults are 2.92 kn for the coaster, 2.33 kn for the brig and 1.85 kn for the trader. Load, shallow water, acceleration and voyage scale apply as usual. The crew can help turn from the first stroke. Dropping anchor or taking a berth ships the sweeps.

The sweeps rest fore-and-aft on paired timber chocks along the gangways. Running them out takes 5 seconds and shipping them takes 4.5 seconds. The fixed sailing tick carries the phase and the fraction deployed. A repeated order keeps progress, and a reversed order starts from the same fraction. Sweep thrust and the extra turning authority build from the first catch, at 72% deployment, to full pull. Taking a berth or anchoring suspends sweep propulsion immediately while the deck watch finishes shipping. The PHP replay uses the same voyage settings.

The watch takes the grips, lifts the feathered blades over the gunwale, slides the looms out and lowers the blades to the local water surface. The hands start in succession and settle into a common beat over two strokes. Reduced motion spreads the lift and turn over more of the manoeuvre and slows the strokes. Navigation and order timing use the same fixed clock for every player.

The old Velastra berth had 7.48 m of keel clearance on the empty brig's first eastbound tick. At the old chart mark, the brig at 219° with a 14 kn wind from 247.5° had 8.34 m of clearance and stayed at 0 kn for ten seconds. Full port helm brought it to 205.7° and 0.57 kn in that time. A wind from exactly 260° gave a 41° wind angle and 1.31 kn on the same straight course. The brig's no-go half-angle is 36°.

Docking used to leave a dropped anchor active. Its swing could push the hull against a jetty, whose collision height counted as ground. Thirty seconds after anchoring and docking in the 260° wind, the brig reported aground at both ports with **7.41 m** clearance at Velastra and **7.48 m** at Torre Grigia. An accepted dock now secures the ship at the surveyed berth with furled sails and the anchor aboard. Reload restores that berth. Undock releases the lines at rest. A quay can block a turn or forward motion while the keel remains clear.

The new chart marks lie 100.3 m from the nearest pier face at Velastra and Torre Grigia. A drop uses the bow position and requires room around it for the full cable excursion plus half the hull length (75 m for the brig). At the berth the HUD directs the captain to the charted anchorage. In the two-minute browser replay, the brig dropped at each mark on heading 260°, with a 14 kn wind shifting from 260° to 90° at one minute. The minimum reported keel clearances were 16.73 m at Velastra and 19.98 m at Torre Grigia. After casting off and rowing for nine seconds straight and ten seconds at starboard helm, she made 2.12 and 2.26 kn respectively.

## 2026-12-09 — Lab test of buying, selling and fishing

After a playtest of the public demo the maintainer asked for "2 test settlements that we can buy and sell and also fishing". The lab now has a test of that loop. It is lab-only: the persistent economy comes with the backend, and the [economy design](economy.md) stands unchanged. The lab test has no stock, price impact, projection over time, quotes with expiry, ledger, idempotency keys or PHP parity.

- **Settlements.** Velastra, a fishing village in Cala Velastra, and Torre Grigia, a salt and grain outpost on Sorella Grigia. Positions, quays, anchorages and docking radii are in [`settlements.json`](../shared/data/economy/settlements.json), which the harbour buildings also read.
- **Fixed prices.** Each settlement has an integer buy and sell price per commodity, in [`lab-trade.json`](../shared/data/economy/lab-trade.json). The sell price is below the buy price everywhere, so selling straight back in the same port always loses. Each port's exports sell at a profit in the other port. The seven [commodities](../shared/data/economy/commodities.json) each have a unit mass. A captain starts with 300 silver, held as 30,000 minor units (soldi).
- **Docking.** A ship may dock inside a settlement's radius at under 1 kn, or once its anchor holds there. Trading requires being docked. The captain casts off with Undock. The hold capacity is the hull's cargo capacity, and the cargo's mass sets the sailing load fraction. The default start is therefore an empty hold; `?load=` and `setLoad` remain manual overrides.
- **Fishing.** These lab defaults leave [wildlife §12](wildlife.md#12-open-questions-for-the-maintainer) open for the real game:
  - **Cast and haul.** Casting needs the ship inside a charted ground, under 1 kn or anchored. The nets can be hauled after 60 s of game time, and the catch stops growing at 120 s. Making way or leaving the ground fouls the nets, and the catch is lost.
  - **Catch.** Rate × seconds × 1.5 during a feeding bout × a deterministic variation of 0.8–1.2, hashed from (ground, character, cast). The catch is capped by hold space. A cast is settled once.
  - **Feeding bout.** A bout is a scheduled bluefin-tuna event at the ground in the shared wildlife schedule.
  - **Grounds and gear.** The two grounds, Banco dei Tonni (shoal) and Secca dei Franti (reef), are charted from the start ([`fishing-grounds.json`](../shared/data/economy/fishing-grounds.json)). Every ship carries basic gear.
  - **Limits.** Each ground has a 300 s cooldown per captain after a haul. There is no shared stock, regeneration, abundance band or spoilage.
- **Lab authority.** The rules are pure TypeScript in `@aos/trade-lab`. An in-browser lab authority holds the purse, hold, dock and nets. It reads position, speed, anchor and time from the lab simulation, never from the HUD. It saves to the localStorage key `aos.tradeLab.v1`, rejects a tampered save, and offers **Reset lab save** in Help. The demo has no backend, so nothing here is trusted. The backend replaces the authority.

The net renderer reads cast progress and the settled catch. The authority retains its last cast outcome in memory so the crew can finish hauling or clear fouled nets after the save has settled. The save contains a live cast. The [December 12 review](gameplay-demo.md#reloading-at-sea-or-during-a-cast) found that restoring at spawn immediately fouls it. Replaying a visual never settles a second catch. Gear uses the ship's rail stations, shared wave sampler and simulation clock. [Visual construction](provenance/ships.md#fishing-net)

[Rules, tests and journeys](economy.md#lab-test-fixed-prices-and-fishing)

## 2026-12-09 — The tuna boil is drawn, and only where it is true

The Banco dei Tonni's feeding bout now shows on the water: churned foam, tuna leaping and slashing, shearwaters and gulls wheeling and plunging. It is cosmetic and client-side.

- **One schedule.** The app draws a fishing-cue species only inside a ground that lists it, while the catch's own `feedingBout` query says yes. Scheduled tuna elsewhere are not drawn. The lab has no abundance band.
- **Foam through the wake mask.** `OceanSystem.setChurn` stamps the patch into the texture the water shader already samples for wakes. No new mesh, draw call or shader input; the patch is limited to the mask's 720 m window.
- **Stateless motion.** Fish and birds are pure functions of the event key and the clock. Splashes are derived from the pose, so they spend no wave samples.
- **Procedural tuna first.** A 2 m bluefin built in TypeScript, as the other species were before their Blender models. Splash audio waits for a licensed recording.

[Design](wildlife.md#98-the-tuna-boil)

## 2026-12-09 — The tuna boil is heard, by the same gate as it is seen

The maintainer asked for the splash sound the boil was waiting on. It has a churning loop, splashes for single fish and more frequent gulls.

- **Heard only while drawn.** The sound reads the boil slots motion posed in the last frame, not the schedule. No boil drawn, no sound: the honest-cue rule holds for the ear as for the eye.
- **Splashes follow the fish.** Each is the fall of a drawn fish, reported by motion and played through a gate that limits the rate. A random scheduler was rejected: it would splash with no fish in the air.
- **Stand-in recordings.** No CC0 or CC BY recording of tuna feeding at sea was found. The churn is hand-thrashed water and the splashes are freshwater fish, all CC0, and the provenance says so.
- **Levels are not yet judged by ear.** Range (750 m), curve and trims are tuning defaults chosen from loudness figures.

[Design](wildlife.md#98-the-tuna-boil) · [Provenance](provenance/audio.md#tuna-boil)

## 2026-12-09 — Fishing grounds show their fish at all times

The maintainer asked that fishing spots have visible fish in the water. Both lab grounds now do: tuna shadows cruising under the Banco dei Tonni, reef-fish schools milling over the Secca dei Franti.

- **Scenery, not state.** The fish are pure functions of the ground's id and UTC. They do not read the catch, the nets or the schedule, and nothing reads them. The tuna boil stays the only honest cue of a feeding bout; during one the pods close in under it.
- **Only on the ground.** Nothing is drawn outside the charted circle, so seeing fish means the ship is on the ground.
- **One draw, no texture, no sample of its own.** A pooled mesh of flat quads with the shapes drawn in the shader, inside what the scheduled wildlife leaves of `WILDLIFE_BUDGETS`. A fish drawn into the water shader itself was rejected: the wake mask is 3.75 m a pixel, too coarse for a fish, and a per-fragment loop over fish would cost the whole sea.
- **Flat quads with a depth allowance.** Reusing the ocean's wave function in a second shader would bind the layer to every uniform of the water shader. The quads take the sea's height at their pod and a depth bias instead.

[Design](wildlife.md#99-fish-on-the-fishing-grounds)

## 2026-12-09 — The ship's birds fly; they are not carried

Play-test report: gulls crossing astern seemed to follow the boat sideways. The local flock was placed on a circle round the ship facing the tangent, so under way it moved at the ship's world speed (log speed × the voyage scale of 4.3) with its body across that motion. The flying fish had the same fault.

- **A bird is a small flight model.** Place, heading and airspeed, stepped each frame; position only ever moves along the heading. Heading, bank and pitch cannot disagree with the path. This costs the company its statelessness, which it did not need: it is local, unscheduled and not shared between clients.
- **Airspeed is capped in data** (`shared/data/wildlife/flight.json`): 15 m/s for the gull, 16 m/s for the shearwater. A ship faster than that through the world leaves them astern; they are dropped past 350 m and return from 300 m astern when she slows. With the voyage scale that is any log speed above about 6.8 kn, so at cruise the company is usually absent. That is honest to the scale. The maintainer confirmed it on 2026-12-09: the ship may outrun the gulls, so the cap stays at a realistic airspeed and is not scaled with the voyage scale.
- **Slow ships get a world-anchored wheel**, not an orbit of the hull.
- **Flying fish bursts are anchored where they start** and each fish glides its own straight line.

[Design](wildlife.md#910-the-ships-company-of-birds-and-flying-fish)

## 2026-12-09 — Coastal anchoring

Give the captain one helm action to drop or weigh anchor. A 40 m cable makes anchoring available near the coast. Dropping furls the sails and cancels waypoint steering. The hull takes several seconds to lose way, then rides head to wind within two ship lengths of the drop point. Weighing takes four seconds. The captain can set sail again once the anchor is aboard. [Anchor rules and trials](ship-physics.md#anchoring)

## 2026-12-09 — Voyage time scale after the second public playtest

The maintainer found map exploration too slow. At full sail the opening trip to Cala Velastra took about six minutes. Aim for 60–90 seconds to the near shore, about 20–25 m/s over the chart on a Force 4–5 broad reach and 6–8 seconds for a quarter turn at cruise. Show the hull’s sailing speed in nautical knots. Apply the same 4.3× straight-line voyage scale to player and traffic, easing it back in a hard turn so the ship can still round a headland. Keep the 30 Hz movement clock and allow at least ten seconds of shoal warning on the opening approach. For the shorter passages, bring the clear-water tack dwell to about 14 seconds and the full-helm recovery from irons to 21–31 seconds. [Voyage measurements](ship-physics.md#voyage-time-scale)

## 2026-12-09 — Helm response after the first public playtest

The maintainer found the brig too slow and sluggish. Prioritise a helm that responds within the first few seconds of play. With full sail and half cargo, aim for 9–12 kn on a Force 4–5 broad reach, 80% of cruising speed in 6–10 s, and a 90° turn under full rudder in 8–12 s at cruising speed. Running should be fast, and a close-hauled leg should cost speed. A furled ship should carry enough way to finish a manoeuvre. Preserve low-speed steerage, the slower laden turn, the coaster’s agility and the three-master’s advantage on a reach.

Player and traffic use the same hull definitions and 30 Hz movement step. The first view puts the camera closer to the water so a captain can judge speed from the wake and the sea alongside. These are playtest defaults. [Stepped handling trials](ship-physics.md#public-playtest-handling-trials)

## 2026-12-09 — Public playable demo on GitHub Pages

Publish the ocean laboratory as a playable demo at <https://starbugstone.github.io/age-of-sail-mmo/>. The workflow `.github/workflows/pages.yml` builds it on every push to `main` and deploys it. The lab is static and client-side, with no backend, API, secrets or server-side state, so nothing in it is authoritative. Its URL and console test hooks are fine to expose. Pages is free for this public repository, so this adds no paid service. Since 2026-12-13 Pages publishes `npm run build:demo`; `npm run build` is the online game for the host, and the workflow checks that the published page is the demo and contains no API client.

Everything the demo ships is original, CC0, or CC BY with attribution. That covers the ships, world, wildlife models, atlas and the sounds listed in [audio provenance](provenance/audio.md). The two CC BY anchor sounds are credited in the lab's Sound credits dialog. Licensing of the code is still undecided; the demo grants no reuse rights. The game's own hosting stays the o2switch pull deployment below.

## 2026-12-08 — Close wildlife seen from the deck

Use a distinct close mesh for wildlife within 60 m of the camera on High, and for birds and swimmers within 60 m on Medium. Low uses the existing distance levels. Each species uses one thin-instance draw per retained mesh level and shares the same painted albedo. The draw planner still budgets 6, 12 and 20 calls on Low, Medium and High, including effects.

| Close mesh | Triangle ceiling per animal |
| --- | ---: |
| Yellow-legged gull, Mediterranean shag, Scopoli’s shearwater | 1,500 |
| Grey heron | 2,000 |
| Bottlenose dolphin, monk seal, goat | 3,000 |
| Fin whale | 8,000 |

The close tier spends triangles on the parts that change the silhouette from deck level, including primary feathers, flukes, hooves and horns. Beyond the near band the procedural full and simplified meshes keep their existing costs. The renderer can also derive its distant cards from the close model. The first eight exports use 1,416–6,368 triangles each. Their actual counts and the High-preset GPU measurement are in the [wildlife asset record](provenance/wildlife.md#close-model-cost).

## 2026-12-08 — Wind-lines assist (maintainer decision)

| Topic | Decision | Consequence |
| --- | --- | --- |
| Wind-lines assist | Replace the chart-hatch arrows with original painterly wind trails above the sea. This supersedes the panel's ban on stylised streaks for the assist. | On during the first voyage until dismissed. Reduced motion uses still strokes. The three-second direction-reading trial runs with the HUD and assist off, then with both on. See the [wind-trail design](art-and-sailing.md#wind-trails). |

## 2026-12-08 — Wildlife and points of interest (delegated to Opus)

The maintainer delegated these to one agent (Opus). Design, rationale and rejected alternatives: [wildlife](wildlife.md). All numbers are tuning defaults. The maintainer may overturn any row; open questions are listed in the design's §12.

| Topic | Decision | Consequence |
| --- | --- | --- |
| Roster | About twenty plausible Mediterranean species in five habitats: open sea, coast and shallows, reef, harbour, land near the shore. A small night set; no birds in a storm. | Draft data in `shared/data/wildlife/`. Content grows one species at a time after the ocean and ship look is approved. |
| Who sees what | Occasional and rare groups (dolphins, whales, the monk seal) come from a shared deterministic schedule, so every client sees the same species, place, start and track. Ambient life and ship-relative flourishes (bow-riding, gulls trailing your ship) are client-side. | Captains talking about a pod see the same pod. No server entities, polling or database work for animals. |
| Schedule key | Region, wildlife revision, seed, layer, 1 km cell or site or 8 km zone, and UTC window, hashed like gusts. Not the weather revision. Conditions are read from the snapshot in effect at the event's start; a later revision can end an event early but never starts one mid-window. | A weather change does not reshuffle the sea. Pure function; replayable; ready for a PHP port. |
| Habitat data | Baked to whole-number JSON from the region tiles (habitat per cell, anchors, lane checks), plus authored sites and lanes. | PHP and TypeScript read the same integers and never classify floating-point terrain. |
| Rarity and cooldowns | Common (always present when conditions allow), occasional (2–4 an hour of sailing), rare (0.3–0.8 an hour, never two within 20 minutes). One event per cell per window; species cooldown of two windows; one zone event per 30 minutes. Notices are rate-limited per client; scheduled groups are never hidden. | Checked by a deterministic rate harness before any art. |
| Noticing | Sight, positional sound and an optional log line with the bearing in words and degrees. The camera never moves for wildlife. Live groups never appear on the chart or minimap. | No radar for farming; accessible without sound or colour. |
| What counts | Cosmetic in the lab and alpha. Later, a captain's journal of first sightings: claims folded into sync, verified by the server against its own schedule and the accepted trajectory, idempotent per character and event. No gold, XP or items. | Server-authoritative when it exists; nothing to farm. |
| Sharks and harm | Sharks are ambient points of interest only, never a hazard. Wildlife never creates or alters a PvE encounter, never collides with ships, and cannot be hunted or harmed. | Consistent with [PvE](pve.md); no PvP and no co-op requirement. |
| Fishing (later) | Grounds are region data. Their cues come from the same schedule, gated by a server-published abundance band. Stock is a server row advanced by elapsed time; cast and haul are atomic, idempotent commands; fish are ledgered commodities with integer prices. | Pointers in [economy](economy.md#fish-and-fishing-later), [game design](game-design.md) and [roadmap](roadmap.md). Built after the M3 economy and a separate review. |
| Packages | `@aos/wildlife` holds the pure schedule (no Babylon or DOM). `@aos/wildlife-view` holds the rendering. The app composes them through `contracts/src/wildlife.ts`, which lint keeps portable. | Matches the existing package boundaries. |
| Rendering | Thin instances per species and LOD, procedural vertex animation, impostors at range, and per-preset caps (40/120/240 animals, 6/12/20 draw calls). Swimmers and skimming birds follow `heightAt` per group. Reduced motion removes breaches and close flocks. | Budgets are to be validated by profiling on the reference machines. |

## 2026-12-07 — Wind, gusts, recovery and player contact (delegated panel)

The maintainer delegated these to a panel of three agents (Fable, Astra, Opus). Each voted independently and the majority decided. Two earlier independent reviews (Gemini Neon, Opus) had already agreed the baseline: no forward push inside the no-go zone. The maintainer may overturn any row.

| Topic | Decision (vote) | Consequence |
| --- | --- | --- |
| Player vs player ships | Pass through each other everywhere, with a visual fade or outline where they overlap (3–0). Berths are assigned by the server. | No pairwise player resolution on path segments. NPC and terrain contact stay as implemented ([ship physics](ship-physics.md)). |
| Push into the wind | Never. A gust multiplies a zero polar inside the no-go zone (unanimous, both reviews). | [Wind physics](wind-physics.md) §4 and the first row of §13 stand. |
| Recovery from irons | Smooth, blended rudder-authority floor peaking at about 0.22 when the true wind angle is inside the no-go sector and speed is low. Target 35–50 s to bear away, empty and laden (3–0). Turning only, never propulsion. | Replaces the 3.5–5 minute stall. Tuning default, measured in tests. |
| Getting into port against a headwind | Neither sweeps nor towing until docking playtests show a need (3–0). Each port must be reachable on tacks within its approach radius, checked as a data test once ports exist. | No new propulsion path. |
| Gameplay gusts | Built now as a pure, deterministic `effectiveWind(snapshot, serverUtcSec)`, enabled for gameplay only behind a lab flag that is off by default (3–0). Cosmetic layers (cloth, flags, audio, cat's-paws) read the same schedule. The MMO keeps gameplay gusts off until PHP parity fixtures pass. | One gust schedule for visuals and physics. |
| Gust shape | Speed only, ×0.85–1.15 (the schedule never exceeds 1.15; 1.2 is only the upper limit of the lab's capture override), 35–70 s plateaus plus ramps, mean 1.0 over every 10-minute block, uniform across the region (coastal shelter is visual only). Direction shifts (±5–8° over 3–6 min) wait until the tack planner is proven. | From the two reviews; not contested by the panel. |
| Gusts crossing 12 m/s in `rough` | Allowed, briefly (2–1). The gale/reef HUD cue uses hysteresis: show above 12.5 m/s, clear below 11.5 m/s. | The cue follows mean wind in cosmetic mode and effective wind in gameplay mode, matching the wind used for the §6 efficiency loss. |
| Schedule vs revisions | Gusts are a schedule inside a weather revision, keyed by region, revision, seed and UTC; never a revision per gust (3–0). | No extra polling, writes or segment splits. |
| Attentive helm vs autopilot | At most 3% faster passage for attentive helming (2–1), enforced by a deterministic fixture that also checks gusts against steady wind. | Skill is rewarded through routing, docking and hazards rather than babysitting. |
| Alternating auto-tack | On by default for traders; any manual input overrides immediately (3–0). Hold each tack for at least about 60 s and until speed recovers to 80% of target, with a maximum dwell. Hazard and clearance checks override the hold: tack early while there is room, or report the waypoint unreachable. Gust ramps never reset its hysteresis. | Implements the [wind physics](wind-physics.md) §9 planner. |
| Wind-lines assist | Chart-hatch wind lines, on during the first voyage until dismissed, then off; static under reduced motion (3–0). | The 3-second wind-direction test runs with the HUD and the assist off. |
| Cat's-paws under reduced motion | Near-static and faded (2–1). The gust state is also shown as text or an icon in the HUD. | The 3-second test must also pass with reduced motion on. |
| Wind visuals | Cat's-paws and wind-aligned spume texture (Beaufort ≥6) on every preset. Airborne spray, rain slant and port smoke from Medium; windrows and shore foliage sway on High. No dust or leaves at sea, and no stylised camera-following streaks. Airborne spray is cut under reduced motion. Diagnostics show true and apparent wind. | From the two reviews; not contested by the panel. Status labels ("In irons", "Luffing", gale) must not flicker with gusts. |

## 2026-12-07 — Start-up choices

| Topic | Decision | Consequence |
| --- | --- | --- |
| Priority | Build the M0A ocean laboratory first. Backend scaffolding waits until the look, sailing feel and physics are approved. | Superseded on 2026-12-13: `backend/` now holds accounts and the admin panel. The lab still runs without it (`make lab`). |
| Accounts at M0 | Guest access only. Real accounts come later. | Superseded on 2026-12-13 by [email accounts](#2026-12-13--accounts-admin-panel-and-deployment). |
| Licence | Not chosen yet. | Add no `LICENSE` file. Do not accept outside contributions or import assets whose terms depend on our licence. |
| Large assets | Plain git for now, no Git LFS. | Keep committed binaries small: compressed textures, optimised GLB, short audio loops. Revisit if the repository grows uncomfortably. |
| Reference hardware | The Windows machines available here: this workstation (Windows host of the WSL2 environment) and the Windows PC on the LAN ("ordi-nat"), using the browsers installed on them. | Record CPU, GPU, browser version and resolution with every M0A profile. Exact specifications still to be filled in. |
| Deployment | Reuse the o2switch auto-deploy pattern from [Starbugstone/test-auto-deploy](https://github.com/Starbugstone/test-auto-deploy): GitHub CI validates a commit, the hosting account polls by cron, fetches that commit, builds it and switches the live version, keeping two previous versions for rollback. | No SSH from GitHub runners. Added on 2026-12-13: [deployment runbook](deployment.md). |
| Local environment | Docker Compose in [`.docker/`](../.docker/README.md): Apache/PHP 8.5 (8.3 since 2026-12-13), MariaDB 10.6, Node 24 Vite servers, optional Adminer, Mailpit and Playwright. | `make help` lists the commands. |
| Lint and quality gates (2026-12-07) | ESLint 10 flat config with typescript-eslint 8.75 type-aware rules (supports TypeScript 6.0) and eslint-plugin-vue; Prettier 3.10.2 pinned; package boundaries and Babylon deep imports enforced as lint rules; GitHub Actions CI runs lint, format check, typecheck, Vitest, build and the Playwright smoke test on pushes and pull requests to `main`. No git hook. | Run `make check` before every push. Rules and commands in [code quality gates](quality.md). PHPStan and PHP-CS-Fixer joined CI with the backend on 2026-12-13; Deptrac has not. |
