---
name: ocean-lab-verify
description: Prove changes to the Maestrale ocean laboratory in the running lab, without asking anyone. Use when changing or reviewing ocean, sky, weather, sailing physics, ships, terrain/coast/world, camera, HUD, chart or minimap (frontend/apps/ocean-lab, frontend/packages/*), when comparing the lab with the concept art, when running several lab worktrees side by side, or when checking the Symfony backend, the online build (front door, accounts, guests, shared quay markets), the admin world view, movement sync or offline voyages (`?mp=1`, `make journeys-online`, `tools/sync`), the gun range and Kraken practice scenes, the shared Kraken hunt or practice duels (`tools/kraken`, `tools/duel`).
---

# Verify the ocean laboratory

Everything runs in Docker from the checkout you are in; no host Node needed. Scripts live in
`.claude/skills/ocean-lab-verify/scripts/` (below: `S=.claude/skills/ocean-lab-verify/scripts`).
Rules from `AGENTS.md` still apply. Playwright runs headless Chromium with software WebGL
(SwiftShader): its frame times, long-frame counts and soak timings are never performance evidence,
only correctness and leak signals. Frame-time evidence comes from the
[real-hardware recipe](journeys/profile-real-hardware.md). At 2–4 fps, anything that integrates
rendered frames over real time (camera smoothing, particles) samples too little motion to compare
two short windows; prove it with a unit test driving the class directly (`cameraRig.test.ts`).

## Choose the scene

Opening the URL from `lab-up.sh` starts the **Mediterranean game**. Run `$S/run.sh smoke` to
check Venice, the helm and the atlas. For a live reading use
`GAME=1 $S/lab-eval.sh 'quality=low' 'return s.inspect()'`. Here `s` is `window.__maestrale`.
Its `inspect()` (`atlas/sailing.ts`, `SailingInspection`) returns `pos`, `headingRad`, `speedKn`,
`target`, `legs`, `utcMs`, `seaBasin`, `activeGround` (the fishing ground in reach, with its `bout`),
`fishingBoats`, `merchants`, `net`, `arrow`, `groundFish`, `wildlife`, `kraken`, `battle`, `gunnery` (the
practice scenes) and `sightings`.
The game has no lab controls or frame stepping: its clock is `Date.now()` and its position the
`maestrale.mediterranean.solo.v1` save, so the specs shift both with `page.addInitScript`
(`journeys-atlas.spec.ts`). Use the [shared sea recipe](journeys/backend-movement.md#shared-sea-in-the-game)
for a signed-in captain.

Unless marked Mediterranean, the sailing recipes below use the **island test fixture**.
Read every `/?…` in those recipes as parameters for `openLab(page, params)` or the query argument
to `$S/lab-eval.sh`. Pasting the URL in a normal tab will open the game. Doctor checks fixture
readiness. Use smoke as well when changing the game entry point.

The eval and media helpers load `/src/laboratory.ts` in the test browser through
`scripts/fixture.mjs`, following `e2e/support/lab.ts`. Run the standalone probes through
`$S/webgl-probe.sh`. It loads `fixture-probe.mjs` for dev pages and `fixture-build.mjs`
for the sampler's private production build. The sampler adapter also corrects the probe's
old 48-sample motion check to match the [current budget](journeys/wave-agreement.md#motion-sample-budget).
These adapters run only inside the probe process. To preserve earlier wind captures, pass
`WIND_PROBE_OUTPUT=lab-captures/wind/recheck` to the wrapper.
For manual island testing use the [fixture preview](journeys/profile-real-hardware.md).

## Start, check, stop

| Step | Command | Notes |
| --- | --- | --- |
| Start | `$S/lab-up.sh` | Fresh worktree OK: runs `make init` (creates `.docker/.env`), runs `npm ci` in the container when `frontend/node_modules` is missing or older than `package-lock.json` (a merge added a dependency), chooses and binds the port under a host-wide lock, refuses a Windows-reserved `LAB_PORT`, starts the lab detached, waits for `__aosLab.ready` (checks twice: a cold Vite pre-bundle can fail the first page load). `LAB_SUBNET=<private /26>` creates this project's network on that subnet when Docker's address pools are full. Prints the URL. |
| Doctor | `$S/doctor.sh` | Exit 0 only if `node_modules` is current, the port is not Windows-reserved, this project's lab container is healthy, mounts **this** checkout, answers HTTP and the 3D scene is ready with no console error. `--quick` skips the browser. |
| Recreate | `$S/lab-up.sh --recreate` | Replaces this project's running lab container with a fresh Vite server (still bound to `127.0.0.1`). The cure for a dev server left stale by a large merge or branch switch: the page or doctor fails with "The requested module '…' does not provide an export named '…'". Stops any suite running against this lab. The port is chosen again and can change (5197 → 5196 on 2026-12-09): use the URL it prints. |
| Run suites | `$S/run.sh <suite> [playwright args]` | `smoke`, `health`, `journeys` (two quick checks), `journeys-full`, `capture`, `soak`, `all` (refuses `online`, `kraken`, `duel` and `review`: they have their own entry points). A file or `-g` selects specific journeys. See [local checks](#local-checks-and-full-journeys). With dependencies installed, `--list --reporter=list` previews tests without starting the lab. |
| Captures | `$S/captures.sh [-g …]` | Concept-art framings, navigation HUD, ship physics and loaded waterlines; comparison sheets. |
| Visual review | `$S/review.sh <base-ref>` | Before/after pairs of the fixed shot list (sea, ship, shore, town, land) for the maintainer to approve before a push: renders the base commit in its own worktree and lab with this checkout's runner, then this checkout, refuses pairs framed differently, writes sheets, a key-flip `index.html` and `report.md` under `lab-captures/review/pairs/`. `REVIEW_SUBJECT=ship`, `REVIEW_SHOTS=<ids>`, `REVIEW_PRESETS=high` narrow it; `REVIEW_BASE_SUBNET` gives the base lab its own subnet when the address pools are full; `review.sh HEAD` renders one commit twice and must report no change. [visual-review](journeys/visual-review.md) |
| Browser probes | `$S/webgl-probe.sh [webgl\|windAssist\|benchmarkSampler [/@fs/dir]]` | `@aos/ocean`'s probes in the e2e container: `webgl` (default) shader/CPU wave agreement (deep and shoaling), the hull-centred grid and context restore; `windAssist` the wind-trail draw, gusts, presets, dismissal, reload and still mode; `benchmarkSampler` the CPU sampler's cost per call on the 34-animal motion fixture, optionally paired with older modules. |
| One-off check | `$S/lab-eval.sh '<query>' '<js>'` | Opens the lab at `/?<query>`, runs `<js>` as an async body with `s` = `__aosLab`, `c` = `control`, prints the JSON it returns; fails on an exception or console error. `SHOT=name` saves `lab-captures/eval/name.png`; `VIEWPORT=WxH`; `REDUCED_MOTION=1`; `DPR=2`; `TABS=<1..4>` runs it in that many tabs of one browser, `RELOAD=1` then reloads each; `GAME=1` keeps the Mediterranean entry (`s` = `window.__maestrale`, no `c`, no `FRAMES`); `FRAMES=<n>` writes stepped frames for `media.sh`. Saved bodies in `scripts/evals/` (`"$(cat $S/evals/bow-ride.js)"`). No test runner, so it can run beside a suite. |
| Clip | `$S/media.sh <name> <frames> '<query, paused=1>' ['<setup js>']` | Deterministic frames (one `step(1/30)` and one render each; byte-identical between runs) encoded by the host's ffmpeg as H.264 to `lab-captures/media/<name>.mp4`. Interrupted (SIGTERM, SIGINT, SIGHUP) or failed part-way, it removes its own runner, encodes what it has to `<name>-partial.mp4` and exits non-zero; finish with the same command and `RESUME=1` (renders only the missing frames) or `media.sh <name> --encode` (encodes the frames already written). |
| Unit tests | `$S/unit.sh [file filters]` | Vitest in the node container, e.g. `unit.sh tackPlanner gusts`. The pre-push gate stays `make check`. |
| Stop | `$S/down.sh [--dry-run\|--runs]` | Removes only this project's containers and network, selected by its exact Compose project label; refuses if they mount another checkout. `--runs` removes only this project's one-off e2e runs (a stuck Playwright run) and keeps the lab. |

**Parallel worktrees.** `env.sh` gives each checkout its own Compose project and port: the main
checkout is `aos` on 5174; a worktree is `aos-<dir name>` on a free, non-reserved port in
5181–5199, searched from a slot derived from the project name. A port is only "free" until Docker
binds it, so `lab-up.sh` chooses it again under a host-wide `flock` (`/tmp/aos-lab-ports.lock`) and
holds the lock until the container has bound it; `run.sh`, `webgl-probe.sh`, `lab-eval.sh` and
`media.sh` start a missing lab through `lab-up.sh`. (Before this lock, two worktrees starting at
once both took 5184 and the second failed with "port is already allocated", 2026-12-08.) Raw
`make lab-up` takes no lock: use the scripts when other agents are starting labs. When a
coordinator hands out ports, set both variables explicitly and keep them for every command of the
session.
Override explicitly when you want: `COMPOSE_PROJECT_NAME=aos-sea LAB_PORT=5181 $S/lab-up.sh`, then
use the same `COMPOSE_PROJECT_NAME` for `run.sh`, `doctor.sh` and `down.sh`. Raw make works too:
`COMPOSE_PROJECT_NAME=aos-sea LAB_PORT=5181 make lab-up lab-wait journeys down`.
Pick one way and keep it: a lab started with an explicit `COMPOSE_PROJECT_NAME` is invisible to a
later command run without it (that command derives another name and starts a second lab).
`make` starts the lab with `--no-recreate`, so a later command with a different `LAB_PORT` never
restarts a running lab; to change the port, `down.sh` first.
The shell's `COMPOSE_PROJECT_NAME` beats the compose file's `name: aos`, and the shell's `LAB_PORT`
beats `.docker/.env`. Each project has its own network, so its e2e runner reaches its own
`ocean-lab`; the health check also compares the lab's `LAB_CHECKOUT` with the runner's.
Never use Windows-reserved ports (7598–7697, 7779–7878 and 7979–8478 here on 2026-12-08; list them with
`netsh.exe int ipv4 show excludedportrange protocol=tcp`; `lab-up.sh` and `doctor.sh` check the live
list when `netsh.exe` is reachable from WSL). The rest of the stack uses 5173
(game), 3307 (db) and 8600–8602 (API, Adminer, Mailpit), above the reserved ranges. Other stacks
often hold some of them already (2026-12-13: `aos-backend` on 8610/3317, `aos-sync` on 8620–8623,
others on 8650+), so whenever you start the backend (`make up`), also in the main checkout, set
`COMPOSE_PROJECT_NAME`, `API_PORT`, `DB_PORT`, `MAILPIT_PORT` (and `ADMINER_PORT`) to a free block of
8600+; recipe in [backend-movement](journeys/backend-movement.md).

**Clean up only your own project.** Several agents run labs on this machine at once. Stop and
remove things with `$S/down.sh` (or `down.sh --runs`) from your own checkout, which selects by the
exact `com.docker.compose.project` label of this worktree and refuses a project whose containers
mount another checkout. **Never remove containers or kill processes by a name or command-line
pattern shared across worktrees** (`docker rm -f $(docker ps -q --filter name=e2e-run)`,
`pkill -f 'run.sh journeys'`, `pkill -f playwright`): every worktree's runner is called
`…-e2e-run-…` and runs the same commands. On 2026-12-08 one such `docker rm -f` killed other
worktrees' journey runs. To stop one of your own processes, use its PID (`ps -o pid,args` and check
the checkout path) or `down.sh --runs`.

**Viewing from Windows.** Docker Desktop forwards `127.0.0.1` ports to Windows: open
`http://localhost:<port>/` (from `doctor.sh` or `make lab-url`) in any Windows browser on this
machine. The compose file binds `127.0.0.1` unless `LAB_BIND` says otherwise; `make lab-lan`
(maintainer's command for phones and the other PC on the LAN) sets `LAB_BIND=0.0.0.0` and
force-recreates the lab, which also needs an inbound Windows Firewall rule and the workstation's
LAN IP in the URL. That exposes a dev server on the LAN: the maintainer's decision, not an
agent's; to recreate a stale lab use `lab-up.sh --recreate`, which stays on loopback. For the game use
`make lab-preview` (demo build via `npm run build:demo`, the same files as the GitHub Pages demo,
`.github/workflows/pages.yml`) for measurements. Use the fixture preview for F3.

## Feature map

Frontend paths start at `frontend/`. Other paths start at the repository root.
Inside the table a `\|` in a `-g` filter is an escaped bar: type a plain `|` on the shell.
The Mediterranean rows cover offshore fishing (#23) and the ports, captains and market changes
in #33. On an earlier checkout, check which specs exist before choosing a filter.

| Feature (owner) | Recipe | Proven by | Source anchor |
| --- | --- | --- | --- |
| Mediterranean launch and helm | [boot](journeys/boot.md) | `smoke` loads the Campanile, raises sail and opens the atlas | `e2e/ocean-lab.spec.ts`, `apps/ocean-lab/src/main.ts` |
| Mediterranean instruments and phone menu | [hud](journeys/hud.md#mediterranean-instruments) | `journeys journeys-instruments` (3 tests) checks rotation, touch targets, the quick-dock button, wind, settings and waypoint ETA, then phone fishing without the menu (`quick-fish`) and the full-height ledger ashore. Known failure on 2026-12-20 @ 02f24364, also alone at load 2: after the command panel is restored, tapping Compass and wind leaves `hud-wind` out of the viewport (`journeys-instruments.spec.ts:108`) | `apps/ocean-lab/src/atlas/MediterraneanGame.vue`, `SailingInstruments.vue` |
| Mediterranean sky and relief | [weather-time](journeys/weather-time.md#mediterranean-sky) | `journeys journeys-navigation` checks Venice daylight to night and the local relief response | `apps/ocean-lab/src/atlas/sailing.ts` |
| Mediterranean routes | [waypoints](journeys/waypoints.md#the-mediterranean-game) | `journeys journeys-navigation` checks approach routing, edits, markers and remaining time estimates. Use `unit.sh route.test atlas/course.test` for route state | `apps/ocean-lab/src/atlas/course.ts`, `WorldAtlas.vue`, `arrival.ts` |
| Fixture boot and URL parameters (app) | [boot](journeys/boot.md) | `journeys -g boot`: ready, no console error, valid settings applied, traffic spawned, bad params warn, control throws RangeError | `apps/ocean-lab/src/testParams.ts`, `laboratory.ts` |
| Helm: sails, gather way, turn (sailing-model, app input) | [helm](journeys/helm.md) | `journeys -g 'helm: raise sail'`: real W/D/S keys: "Full sail", speed > 1 kn, heading turns clockwise > 3°, slows when furled | `packages/sailing-model`, `apps/ocean-lab/src/input.ts` |
| Anchoring with a visible bower (sailing-model, ships, app) | [helm](journeys/helm.md#coastal-anchor) | `journeys -g 'drop anchor at Cala'`: X key and Anchor button; "Too deep to anchor (80 m)"; `hud-anchor` "Dropping anchor" → "Anchored" → "Weighing anchor"; `hud-point-of-sail` "At anchor"; rides 120 s within 60 m, head to wind, not grounded; `inspect().ship.anchorVisual` stowed → falling → underwater → rising → stowed; `unit.sh anchor.test` | `packages/sailing-model/src/anchor.ts`, `packages/ships/src/anchorPose.ts`, `apps/ocean-lab/src/lab.ts` (`setAnchor`), `HelmControls.vue`, `shared/data/sailing/anchor.json` |
| Rowing: sweeps run out, row, ship (sailing-model, ships, app) | [helm](journeys/helm.md#sweeps-and-port-departures) | `journeys journeys-harbours -g 'cast off under oars'`: O key and Row button; "Running out sweeps…" then "Under oars" after 5 s, "Shipping sweeps…" for 4.5 s; > 1.5 kn under oars and answers the helm; crew activity `rowing`; refused while anchored or docked; `unit.sh sweeps model.test` | `packages/sailing-model/src/rowing.ts`, `apps/ocean-lab/src/lab.ts` (`setRowing`), `HelmControls.vue`, `packages/ui/src/CompassRose.vue`, `shared/data/sailing/voyage.json` |
| Test harbours Velastra and Torre Grigia: fender line, solid jetty, anchor refusal by the pier, mooring, casting off (world, sailing-model, app) | [helm](journeys/helm.md#sweeps-and-port-departures), [hull-contact](journeys/hull-contact.md) | `journeys journeys-harbours` (7 tests): every heading at each mark, fender line clear by > 1 m, a pose 8 m inland throws; "Too close to the pier to swing at anchor. Use the charted anchorage."; a 120 s swing through a wind shift; `dock` pins the berth at 0 kn, furled, sweeps stowed; `journeys -g 'approach land: an opening'`: the jetty stops the opening passage without grounding; `unit.sh harbourLayout model.test` | `packages/world/src/harbourLayout.ts`, `harbours.ts`, `packages/contracts/src/footprint.ts` (`bedAt`), `packages/sailing-model/src/contact.ts` |
| Deck crew: sailors and a captain on every hull (ships) | [ship-lod](journeys/ship-lod.md#deck-crew) | `journeys -g 'crew:'` (`journeys-sea`, 2 tests): the crew work the sheets, take the capstan and rest under reduced motion; a passing coaster carries a watch only inside the near camera band; `inspect().ship.crew` `{lod, count, activities}`, also per `traffic` entry | `packages/ships/src/crew*.ts`, `apps/ocean-lab/src/inspect.ts` |
| Compass, current tack, on-screen helm, Help, interface scale, keyboard modals, chart place names (ui, app) | [hud](journeys/hud.md) | `journeys -g 'compass\|helm controls\|drop anchor at Cala\|layout\|keyboard\|wind: autopilot\|wind: cosmetic'`; `capture -g 'navigation HUD'` at 1280×720, 1920×1080, 390×844: `hud-tack` text, every chart place name painted ≥ 6 px apart in Fit region and zoomed in, Fit region restores positions | `apps/ocean-lab/src/LabHud.vue`, `HelmControls.vue`, `packages/ui/src/CompassRose.vue` |
| Waypoints from the 3D view, minimap and chart; chart pan/zoom (ui, app) | [waypoints](journeys/waypoints.md) | real clicks on sea, minimap and chart map to the right world point; ships and islands reject the ray; pan/zoom keeps the mapping; autopilot closes distance | `apps/ocean-lab/src/waterInput.ts` (`bindWaterInput`), `ChartPanel.vue`, `packages/ui/src/chart.ts` |
| Pinch and wheel zoom on the sea view, chart and minimap (ui, app) | [waypoints](journeys/waypoints.md#pinch-and-wheel-zoom) | `journeys journeys-pinch` (7 tests, including fish-symbol and anchorage taps and 5× deck zoom by pinch and wheel): on a phone, a two-finger pinch halves and restores the camera radius without orbiting, page zoom or a waypoint pick, and a one-finger drag still orbits; chart and minimap pinch scale and pan about the moving midpoint without a pick; desktop ctrl+wheel zooms the chart about the cursor; `unit.sh pointerGesture chart.test cameraRig` | `packages/ui/src/pointerGesture.ts`, `ChartCanvas.vue`, `chartView.ts`, `apps/ocean-lab/src/waterInput.ts`, `cameraRig.ts` |
| Mediterranean game camera: turns with the ship only under the manual helm at sailing distance (app) | [waypoints](journeys/waypoints.md#the-mediterranean-game) | `run.sh journeys journeys-camera` (1 test, about 9 min at load 40–46): a minimap waypoint turn and a zoomed-out (5 wheel notches) manual turn keep the camera yaw within 2°, a close manual turn on D turns it with the ship. The game has no `__aosLab`, so the spec imports the page's own `/src/cameraRig.ts` URL and wraps `update` (dev server only); `unit.sh cameraRig` | `apps/ocean-lab/src/cameraRig.ts` (`cameraFollowsHeading`, `OVERVIEW_DISTANCE_M`), `atlas/sailing.ts` |
| Mediterranean ports: dock, Venice on foot, tavern rumour, quay market, plot approach, start solo in another port (app) | spec only | `run.sh journeys journeys-atlas -g 'visit the visible town'` (1 test: "Dock at Venice", Sailing menu quality and mute, "Venice on foot", the coat, the tavern rumour, Undock; atlas Market at Athens reads "Prices only · trade at the quay" with no Buy button; at Venice the trade desk ranks "Buy here" with the Short hops / Best trip toggles, selects Grain, sets 5 on the order slip and buys at the total on the button ("Buy 5 sacks · <silver>", which follows the stock), then sells all 5; "Plot approach" gives "Pilot ·"; "Start solo here" docks at Istanbul with the Hagia Sophia) | `apps/ocean-lab/src/atlas/ShoreVisit.vue`, `TownVisit.vue`, `PortMarket.vue`, `markets.ts`, `harbour.ts`, `WorldAtlas.vue` |
| Port names and quay controls at Sète | spec only | `run.sh journeys journeys-atlas -g 'port names'` checks the night nameplate, HUD and chart visibility, Dock and Row clear. There is no fishing prompt at the quay. | `apps/ocean-lab/src/atlas/portNameplates.ts`, `atlas/MediterraneanGame.vue` |
| Trade desk: ledger ranked by trade leads, order slip, other-port compare, All goods finder | spec only | `run.sh journeys journeys-products` selects Grain, compares Sète by name on the order slip ("Sells at Sète for about", "Profit per trip"), then in **All goods** checks all 23 products, nearest-first ports, the importer filter, availability and quoted prices; **Compare** returns Marghera to the slip; paging and Show Marghera on chart. Known failure on 2026-12-20 @ 02f24364: the spec still counts 23 product buttons, the finder shows 25 since f66c756d added powder and shot (a stale spec, not a desk bug). `unit.sh tradeDesk tradeLeads leads` covers ranking, wording, slip arithmetic, the online lead book (mocked `GET /markets/{port}/leads`) and solo leads. For the solo lead cost, time `soloLeadBook` in the browser at a major port (`GAME=1 lab-eval.sh` importing `/src/atlas/tradeLeads.ts`). | `apps/ocean-lab/src/atlas/PortMarket.vue`, `TradeLedger.vue`, `OrderSlip.vue`, `tradeDesk.ts`, `tradeLeads.ts`, `leads.ts`, `ProductFinder.vue`, `portSearch.ts`, `WorldAtlas.vue` |
| Chart pins: pin a town, open water or a good from the market; marks, notes, the Pins list, clusters; per captain online | spec only | `run.sh journeys journeys-pins` (1 test: **Pin town**, mark and note, a good's icon, one-shot **Place pin** with the foot on the tapped water and no waypoint, **P** pins the centre, Remove and Undo, the trade desk's small pin buttons (tooltip, buyer left as chosen, receipt **Show <port> on the chart** and **Undo**, the ledger's pinned mark, the port itself, **Other port…** and its "Pinned for" choices), the same button in **All goods**, the Pins list, a ringed cluster at Fit that zooms apart, reload, phone widths). Known failure on 2026-12-20 @ 02f24364: at phone width the spec waits for an "Adjust order" button that 97000059 removed with the mobile market rework, and times out. `unit.sh chartPins captainPin` covers tidying, one pin per good per town, the limit, the solo and online books (mocked fetch) and layout. Signed in: `make journeys-online E2E_ARGS='-g "chart pins"'` (two captains of one account in two tabs: the PUT carries the tab's captain header, the other captain's chart stays empty, nothing in localStorage, the pin survives a reload). PHPUnit `--filter ChartPins`. | `apps/ocean-lab/src/atlas/chartPins.ts`, `ChartPins.vue`, `PinEditor.vue`, `PinIcon.vue`, `WorldAtlas.vue`, `ProductFinder.vue`, `shared/data/world/chart-pins.json`, `backend/src/Chart/ChartPins.php`, docs/chart-pins.md |
| Square inventory and transfers | spec only | `run.sh journeys journeys-inventory` (2 tests) checks inventory at sea, a second page of stacks, depositing 3 sacks, withdrawing 2 and a reload on a phone. Expect 69 grain aboard at 1.86 silver per sack. The town's entrepôt opens the market window on its **Entrepôt** tab; fish with no recorded cost reads "Cost unknown" on the trade desk. | `apps/ocean-lab/src/atlas/SeaInventory.vue`, `atlas/CargoInventory.vue`, `apps/ocean-lab/src/CargoSlots.vue` |
| Shipyard and faction signals | spec only | `run.sh journeys journeys-shipyard journeys-factions` checks the sweeps, light canvas and a 4-pounder pair (purse 160.00 before the guns, 96.00 silver and "1 / 3 pairs" after the reload; shipyard also runs in CI); factions (3 tests): a captain reporting a pirate keeps the reward after reload (303.00 silver), demanding tribute reverses both crews' responses, and an offshore raider challenges the solo captain. | `apps/ocean-lab/src/atlas/PortShipyard.vue`, `atlas/shipyard.ts`, `atlas/factions.ts`, `atlas/ShipsNearby.vue` |
| Port plans, captain figures and walking | unit tests | `unit.sh port/district port/appearance port/gait` checks the generated waterfront, saved appearance and motion. For a visual check, visit two towns and inspect a clean-shaven face and a walking resident at the quay. | `apps/ocean-lab/src/port/district.ts`, `port/gait.ts`, `port/appearance.ts`, `shared/data/captain/districts.json` |
| Channel steering, oars and hull contact | unit tests | `unit.sh atlas/harbour atlas/shipContacts` checks rowing away from shore, hull clearance and live ships at a crowded berth. Run `make backend-check` for the Sète and Marghera passage replays and server contact tests. | `apps/ocean-lab/src/atlas/shipContacts.ts`, `backend/tests/Unit/Movement/HarbourPilotTest.php`, `VoyagePilotTest.php`, `ShipContactTest.php` |
| Mediterranean fishing grounds and open-sea wildlife: zones at every chart scale, hove-to on an offshore shoal in a live tuna boil, anchoring on an offshore bank over reef schools, trolling lanes under way, tuna schools on the spots, anchored daily-ground haul (app, wildlife-view) | spec only | `run.sh journeys journeys-atlas` (7 tests including 5 for fishing. The fishing tests shift `Date.now()` and the `maestrale.mediterranean.solo.v1` save with `page.addInitScript`; test ids `active-ground`, `fish-action`; "Cast nets" → "Nets soaking", "Trail lines" → "Lines trailing"); `run.sh journeys journeys-navigation -g 'daily fishing ground'` (at the Sète reef, Anchor, Cast nets, "Haul 4 crates", check "4 crates · 100 kg" in Inventory and weigh anchor). `GAME=1 lab-eval.sh` reads `inspect().activeGround`, `groundFish`, `wildlife`, `sightings`; `unit.sh medWildlife atlas/fishing` | `apps/ocean-lab/src/atlas/fishing.ts`, `fishingChart.ts`, `medWildlife.ts`, `sailing.ts`, `shared/data/world/mediterranean/fishing-grounds.json`, `backend/src/Movement/MovementData.php` (online bank and lane checks) |
| Mediterranean "Row clear of shore" from a stalled brig (app) | spec only | `run.sh journeys journeys-navigation -g 'row clear'` (1 test: the button rows the brig into open water with the sails furled) | `apps/ocean-lab/src/atlas/recovery.ts`, `sailing.ts` |
| Night lamp catch and the Venice fishing boat (app) | spec only | `run.sh journeys journeys-navigation -g 'night lamp catch\|Venice fishing boat'` (2 tests: a night catch survives a reload and sells at the normal Venice fish market; the Venice fishing boat leaves and returns without joining commercial calls) | `apps/ocean-lab/src/atlas/fishing.ts`, `fishingBoats.ts`, `sailing.ts` |
| Phone trolling and feeding shoals that stay on the ground (app, wildlife-view) | spec only | `run.sh journeys journeys-trolling` (2 tests, skipped on the demo build: on a 375×690 phone "Trail lines" → "Lines trailing", minimize the command panel, `quick-fish` reads "Haul 3 crates" and hauls from the water view; on `lane-venice-istria` in a bout the towed net moves > 50 m while the boil drifts < 4 m in 12 s); `unit.sh atlas/fishing` (includes `fishingScenery.test.ts`) | `apps/ocean-lab/src/atlas/fishing.ts`, `MobileTools.vue`, `packages/wildlife-view/src/boil.ts` (`groundPatches`) |
| Mediterranean sightings drawn with painted close models: striped dolphin, blue shark, sperm whale (app, wildlife-view) | [wildlife](journeys/wildlife.md#mediterranean-game-wildlife) | `run.sh journeys journeys-wildlife` (3 tests, up to 150 s each, one per species, e.g. `-g 'blue-shark'`; the `shot=1&utc=…&pos=…` capture route: `inspect().sightings` has the species, `wildlife.activeMeshes[id].close` > 0, `assetErrors` empty, the shark's `finClearanceM` > 0.18); `unit.sh medWildlife` | `apps/ocean-lab/src/atlas/medWildlife.ts`, `sailing.ts`, `capture.ts`, `packages/wildlife-view/src/render/` |
| Phone touch navigation: helm, Ships in sight, chart search and Plot approach, a Venice trading call with pins, route overview, port shortcuts (app) | spec only | `run.sh journeys journeys-mobile` (3 tests at 390×844, skipped on the demo build; the first takes up to 9 min, `-g 'port shortcuts'` is the quick one: `quick-dock` → tavern gossip with "Venetian glass", the shipyard and "Back to town") | `apps/ocean-lab/src/atlas/MobileTools.vue`, `WorldAtlas.vue`, `ChartPins.vue`, `PortMarket.vue`, `TownVisit.vue` |
| Walkable home ports: quay to market, district place names, local market keepers (app port) | spec only | `run.sh journeys journeys-districts` (5 tests, up to 9 min each, skipped on the demo build: Venice, Genoa, Dubrovnik, Haifa, Palermo; `-g 'keeper in Venice'` for one); `unit.sh port/district` | `apps/ocean-lab/src/port/WalkablePort.vue`, `port/district.ts`, `atlas/ShoreVisit.vue`, `shared/data/captain/districts.json` |
| Food shortages: tavern report, the chart's Food reports filter and a relief run (app) | spec only | `run.sh journeys journeys-famine` (1 test: Venice tavern reports, the chart's food filter and mark, Plot approach); `unit.sh foodNews foodStores` | `apps/ocean-lab/src/atlas/foodNews.ts`, `foodStores.ts`, `WorldAtlas.vue`, `ShoreVisit.vue` |
| Kraken sighting and the solo Kraken fight (`?practice=sighting\|kraken`), nothing saved (app) | spec only | `run.sh journeys journeys-kraken journeys-battle` (3 + 4 tests, skipped on the demo build: the creature breaches, casts an arm and dives; reduced motion keeps it watching; the speaker follows its recordings; a phone captain turns, fires, braces the slam and escapes under sail; an idle reduced-motion brig sinks and can retry; a broadside frees a caught brig; a landscape phone settles the hit); `unit.sh atlas/kraken` | `apps/ocean-lab/src/gameBoot.ts` (`practiceKind`), `atlas/PracticeLinks.vue`, `atlas/kraken/`, `shared/data/pve/kraken.json`, docs/pve.md#local-kraken-exercise |
| Gun range (`?practice=guns`): four targets, practice shot only (app) | spec only | `run.sh journeys journeys-gunnery` (1 phone test, skipped on the demo build); `unit.sh atlas/gunnery` | `apps/ocean-lab/src/atlas/gunnery/`, `shared/data/pve/gunnery.json`, docs/armament.md |
| Approach land, shoal warning, footprint grounding, refloat hysteresis (world, sailing-model) | [approach-land](journeys/approach-land.md) | `journeys -g 'approach land'` (2 tests; the opening passage is in the harbours row): "Shoal water ahead" before grounding; centre and bow never over elevation > -draft; first scrape to grounding < 10 s; aground at 0 kn with "Aground" text; refloats after turning 160° with exactly one warning change (no aground/afloat flicker) | `packages/world` (`elevationAt`, tiles `shared/data/world/lab-region/`), `packages/sailing-model/src/contact.ts` |
| Hull support (tripod/waterplane), footprint clearance, shallow-water slowdown and squat, ship–ship contact, NPC laden handling (ocean, sailing-model) | [hull-contact](journeys/hull-contact.md) | `journeys -g 'shallow water\|traffic contact\|traffic uses'`; squat by `lab-eval` (0.18 m at 6 kn over 4.6 m, 0.009 m deep); `capture -g 'ship physics comparison\|loaded waterlines'` sheets and `load-trials.json` | `packages/sailing-model/src/contact.ts` (`shallowest`, `squatAt`, `terrainContact`), `packages/ocean/src/buoyancy.ts`, `dispersion.ts`, docs/ship-physics.md §9 |
| Cargo load and laden waterlines: draft, heave, speed, turning (sailing-model, ocean) | [cargo-load](journeys/cargo-load.md), [hull-contact](journeys/hull-contact.md) | laden vs empty from the same start: draft +0.5 m, mean heave > 0.5 m lower, < 97 % speed, < 95 % turn; `diag-load` slider; every hull empty vs laden on the `loaded waterlines` sheet | `packages/sailing-model/src/model.ts`, `packages/ocean/src/buoyancy.ts` |
| NPC traffic (app, ships) | [traffic](journeys/traffic.md) | 4 vessels, each deeper than its own draft and never grounded over 180 stepped seconds; drawn within 6 km only; each moves > 100 m | `apps/ocean-lab/src/traffic.ts` |
| Sail and flag cloth (ships) | [cloth](journeys/cloth.md) | `inspect().ship.cloth`: full sail drawn and pressed, furled gathered, flag streams in wind and lifts in light air (since 89778551 the flag and the sails both read the lifted sailing wind, `rig.apparentWindSpeedMs`); `unit.sh cloth.test` | `packages/ships/src/cloth.ts`, `index.ts` (`updateRig`) |
| Reduced motion: camera, particles, cloth (app, ocean, ships) | [reduced-motion](journeys/reduced-motion.md) | OS preference, URL override and diagnostics toggle reach the rig and HUD; rain and spray off; player and NPC cyclic cloth morphs stop; camera heave follow < 50 % of normal (Vitest `cameraRig.test.ts`) | `apps/ocean-lab/src/cameraRig.ts`, `packages/ocean/src/particles.ts`, `packages/ships/src/cloth.ts` |
| Quality presets keep motion identical (all) | [quality-determinism](journeys/quality-determinism.md) | same pose after the same stepped time under low / high→medium / medium→high; render width differs | `apps/ocean-lab/src/lab.ts` (`applyQuality`) |
| Gusts (cosmetic default, `gusts=gameplay`, `setGustOverride`), auto-tack (dwell, hazard override, unreachable), irons recovery, gale cue, current tack (sailing-model, app) | [wind-sailing](journeys/wind-sailing.md) | `journeys journeys-wind -g 'tacks\|recovers\|gusts'`: "Port tack · Auto-tacking", upwind arrival with ≥ 1 tack and no grounding, helm key cancels, "Waypoint unreachable", no way in irons then "Close-hauled" past 37°, cosmetic gusts change no speed and gameplay gusts do; gale cue reads the mean in cosmetic mode and the gusted wind (11.5–12.5 m/s hysteresis) in gameplay; `unit.sh tackPlanner windCues gusts model.test` for dwell, hazard override, escape, cue and tack hysteresis | `apps/ocean-lab/src/autopilot.ts` (`TackPlanner`), `windCues.ts`, `lab.ts`, `packages/sailing-model/src/gusts.ts`, docs/wind-physics.md |
| Wind on the water per preset, wind-lines assist (wind trails), reduced motion (ocean, app) | [wind-visuals](journeys/wind-visuals.md) | `inspect().effects` per preset (low: no rain or spray); `journeys -g 'wind lines'` (opt-in from Help since 2026-12-13: off unless `aos.windLinesDismissed` is `0`; dismissal survives reload, static under reduced motion); `webgl-probe.sh windAssist` (one trail draw after the water, perspective width, sail occlusion, gust advection, still under reduced motion); `capture -g 'far-zoom wind lines'` (trails visible at far, medium and close zoom); `unit.sh windVisuals` (budgets, windrows only on High, Beaufort-6 spume, frozen drift under reduced motion) | `packages/ocean/src/windVisuals.ts`, `windAssist.ts`, `particles.ts`, `apps/ocean-lab/src/state.ts` |
| Weather and time of day controls (ocean) | [weather-time](journeys/weather-time.md) | diagnostics controls change state; night darker than noon; storm image differs from calm; `journeys -g 'day cycle follows'`: without `hour` the hour advances with simulation time and crosses midnight (`diag-cycle`) | `packages/ocean/src/sky.ts`, `apps/ocean-lab/src/state.ts` (`dayCycle`) |
| Weather cycle: 18-minute forecast on sailing time, resume after reload, hold and rejoin, manual override (app, ocean) | [weather-transition](journeys/weather-transition.md#weather-cycle) | `journeys journeys-weather` (2 tests): breeze 244°/13 kn veers after `step(24)`, a reload mid-front resumes the blend, gale with rain at 165 s, calm at 360 s; `diag-weather-cycle` on by default, survives a `diag-hour` change, unchecking holds the blend, a wind or `setEnvironment({sea})` change unchecks it; `unit.sh weatherCycle` | `apps/ocean-lab/src/weatherCycle.ts`, `lab.ts`, `shared/data/ocean/lab-weather.json` |
| Observed sky and drifting clouds: MET Norway cloud cover and rain eased in, deck drifting with the wind aloft (backend, net-sync, ocean) | spec only | `lab-eval.sh` with `c.setEnvironment({cloud: 0…1, rainMm})` then `inspect().weather` (`cloudCover` is the shader's cover parameter, not a fraction: 0.47 for the breeze preset, 1.94 at `cloud: 0.9, rainMm: 2` after `c.step(20)`; `overcast`, `precipitation`); stills at `paused=1&sails=furled` before and after `c.step(30)` show the deck moving downwind; `unit.sh weather.test cloudDrift net-sync`; PHPUnit `--filter 'MovementWind\|PlanWindSky'` | `packages/ocean/src/weather.ts` (`observedSky`), `cloudDrift.ts`, `sky.ts`, `waterShader.ts`, `shared/data/ocean/sky.json`, `backend/src/Movement/MovementWind.php`, docs/weather-service.md#sky-on-the-client |
| Cloud shadows on the sea and the hills; quiet sheltered water with torn whitecaps (ocean, app) | spec only | [visual review](journeys/visual-review.md) of `venice-overview-far`, `dubrovnik-approach`, `hills`, `headland`, `sea-breeze-far`, `sea-storm`, `sea-night` (storm and night unchanged; review stills drift the deck 5–10 s, so shadows show at a distance); `lab-eval.sh` stills at `paused=1&t=100&sea=breeze&windFrom=315&windKn=13&sails=full&zoom=0.72&orbit=10&hour=14&heading=250&quality=high&hud=0` after `c.step(10)` and `c.step(150)` show a shadow drifting up to the ship and opening round it (by eye); close ship views keep their sun glitter; `unit.sh cloudShadow seaLook cloudDrift` (geometry against the drift, strength per preset, clear water round the ship, lookups per preset, sea room) | `packages/ocean/src/cloudShadow.ts`, `landCloudShadow.ts`, `seaLook.ts` (`seaRoom`), `waterShader.ts`, `packages/ocean/art/bake_cloud_shadow.py`, `apps/ocean-lab/src/atlas/coastalMaterial.ts`, `shared/data/ocean/cloud-shadow.json`, `sea-look.json`, docs/sea-rendering.md |
| Weather transitions, rain, storm (ocean) | [weather-transition](journeys/weather-transition.md) | `inspect().weather` blends over 14 s of lab time; interrupted blend starts from the mix; storm at 35 kn: Hs 6.11 m (the preset raised by the wind), storm visibility, rain on; paused change is immediate; Medium water draws on every frame with one program through calm, storm, dusk and night | `packages/ocean/src/weather.ts` (`MarineClimate`), `shared/data/ocean/weather.json` |
| Shader/CPU wave agreement, waves pass (crossing seas, foam, crest light, storm haze), sampler cost, context restore (ocean) | [wave-agreement](journeys/wave-agreement.md), [context-loss](journeys/context-loss.md) | `$S/webgl-probe.sh`: 600 samples agree in deep and shoaling water (< 4 mm) and around a hull far from the origin, multi-day clock folded, grid centred on the hull (≤ 1 mm); lose/restore context gives byte-identical pixels; `webgl-probe.sh benchmarkSampler` µs per `heightAt` call (relative only); storm clip by `media.sh`. Known failure on 2026-12-20 @ 02f24364: agreement (max 0.27 mm) and context restore pass, then the grid loop throws "Unexpected storm ripple uniform at high,0,0.91" (`packages/ocean/tests/webgl.js:464`): opened at `sea=storm` without `windKn` the sea reads `breaking` 0.34 (0.74 with `windKn=35`, same 18 m/s wind), so High keeps its rain ripples | `packages/ocean/src/waves.ts`, `dispersion.ts`, `packages/ocean/tests/webgl.js` |
| Wakes persist and fade (ocean) | [wakes](journeys/wakes.md) | `inspect().wake`: samples grow under way, oldest ≤ 5.6 s (24 s ÷ the voyage scale 4.3), ≤ 80 samples; stay after the ship stops; 0 after 25 s more | `packages/ocean/src/wake.ts` |
| Shore foam and shallow colour (ocean, world) | [shore-shallows](journeys/shore-shallows.md) | by eye: `wild-shore` and `close-coastal-approach` comparison sheets | `packages/ocean/src/waterShader.ts`, `shoreWater.ts`, `shore.ts`, `packages/world` |
| Ship LOD switching (ships) | [ship-lod](journeys/ship-lod.md) | `inspect().ship.lod` 0 → 1 → 2 with zoom at medium; low never 0; high 0 and 2 | `packages/ships/src/shipDetail.ts` (dithered LOD bands, `lodCoverage`) |
| Sound: recordings, gesture start, buses, mute, credits (audio, app) | [sound](journeys/sound.md) | every manifest file decodes; no `AudioContext` before a gesture, one after, output RMS audible; mute (Help dialog) and both buses at 0 silence the output; credits list every file; anchor, windlass and oar recordings play on their orders; fallback on garbage files | `packages/audio/src/sounds.ts`, `seaAudio.ts`, `apps/ocean-lab/src/LabHud.vue` |
| Gull calls from the ship's own gulls: only while they are drawn, by number and range from the camera, panned to the nearest (audio, wildlife-view, app) | [sound](journeys/sound.md#the-ships-gulls) | `run.sh journeys -g "ship's own gulls"` (`inspect().audio`: `gullRate` 0.3 with six gulls in company 600 m off the coast, 0 at night and in a storm, two `gullCalls` played within 60 s under way, never closer than 2.6 s); `unit.sh packages/audio motion` (rate 0 with no gull drawn, a call every 4–10 s with a company, storm cut, pan towards the nearest, shore and boil rates unchanged; motion counts only drawn gulls within 400 m of the camera); the mix and the pan by ear | `packages/audio/src/levels.ts` (`gullNearness`), `seaAudio.ts` (`inspect`), `packages/wildlife-view/src/motion/index.ts` (`drawCompany`, `companyGulls`), `apps/ocean-lab/src/wildlife.ts` (`hearGulls`), `lab.ts` (`updateAudio`), docs/wildlife.md §9.10 |
| Concept-art comparison (ocean, ships, world, ui) | [concept-captures](journeys/concept-captures.md) | sheets `frontend/lab-captures/sheets/*.png`, inspected by eye against the "Compare" line | `e2e/support/scenarios.ts` |
| Before/after visual review of any change to how the sea, ship, shore, towns or land look (ocean, ships, world, app) | [visual-review](journeys/visual-review.md) | `review.sh <base-ref>`: every pair either compared (pixels changed, counters) or refused with the framing values that differ; `review.sh HEAD` gives identical pairs; `unit.sh e2e/review captureShot` (shot list, pairing rule, PNG difference, sheets; the hook is inert in a build and on the shared sea) | `e2e/review/` (`shots.json`, `render.spec.ts`, `pair.spec.ts`), `apps/ocean-lab/src/atlas/capture.ts`, `captureShot.ts`, docs/client.md#visual-review |
| Soak: long sail, leaks, stutters (all) | [soak](journeys/soak.md) | 600 s simulated, no console error, retained heap growth < 16 MB, scene resource counts unchanged, frame report | `e2e/soak.spec.ts` |
| Wildlife schedule W1–W3 and motion (wildlife, wildlife-view, app) | [wildlife](journeys/wildlife.md) | `lab-eval` at `?wildlife=on&season=summer&hour=10&t=39600&x=780&z=-290&sea=breeze&paused=1`: one 4-dolphin pod event; random access equals sequential with the ship held still; a storm ends the pod after 20 s and it does not return; identical poses with wildlife off/on/fixture; two tabs and a reload give the same track (`TABS=2 RELOAD=1`); the real motion layer stays within 16/48/96 samples on the live events and its bow ride follows only the own ship, never under reduced motion (`evals/`); `unit.sh wildlife motion schedule notices rates` and `unit.sh --npm test:wildlife-tools`; the renderer's live `animals`, `drawCalls` and `samplesUsed` within the preset budget ([renderer checks](journeys/wildlife.md#renderer-checks)) | `packages/wildlife/src/schedule.ts`, `packages/wildlife-view/src/motion/`, `render/`, `apps/ocean-lab/src/wildlife.ts`, `shared/data/wildlife/`, docs/wildlife.md |
| Tuna boil on the Banco: churned water, fish breaking, birds working; honest cue gating (wildlife-view, ocean, app) | [wildlife](journeys/wildlife.md#tuna-boil) | `run.sh journeys journeys-boil` (first 2 tests: before the bout no boil and no cue line; in the bout `inspect().wildlife.boils` has the Banco's boil, fish break, birds go in, draws within the preset, the HUD reads "Birds working · tuna breaking"; reduced motion stops leaps, plunges and splashes; after the bout neither; scheduled tuna at an anchor with no ground are not drawn); `unit.sh boil fishingCues motion system ocean.test wildlife.test`; stills and a stepped clip by `lab-eval.sh`/`media.sh` (by eye) | `packages/wildlife-view/src/boil.ts`, `motion/index.ts` (`drawBoil`), `render/renderer.ts`, `packages/ocean/src/wake.ts` (`setChurn`), `apps/ocean-lab/src/fishingCues.ts`, `tradePresentation.ts` (cue text), docs/wildlife.md §9.8 |
| Tuna boil sound: churn by distance and strength, splashes on the falls of drawn fish, gulls; heard only while the boil is drawn (audio, wildlife-view, app) | [wildlife](journeys/wildlife.md#tuna-boil-sound) | `run.sh journeys -g 'tuna boil sound'` (`inspect().audio.boil`: silent before the bout, audible in it, fainter at 300 and 600 m, 0 at 1000 m, splashes only with the clock running and none under reduced motion, silent after); `unit.sh packages/audio boil motion` (level 0 with no boil, rises on approach, follows strength; splash gate plays each fall once and limits the rate; motion reports the falls); the mix by ear | `packages/audio/src/boil.ts`, `levels.ts`, `seaAudio.ts` (`fishSplash`, `inspect`), `packages/wildlife-view/src/motion/index.ts` (`drawBoil`), `apps/ocean-lab/src/lab.ts`, docs/wildlife.md §9.8 |
| Fish on the fishing grounds: tuna shadows under the Banco, reef-fish schools over the Secca, at all times and only inside the charted circles (wildlife-view, app) | [wildlife](journeys/wildlife.md#ground-fish) | `run.sh journeys journeys-boil` (third test: on the Banco outside a bout `inspect().wildlife.groundFish` has the tuna, by day and fainter by night, with no boil and no cue line; a kilometre off both grounds it is empty; over the Secca reef-fish schools with glints and ripples; reduced motion stops the ripples; draws within the preset); `unit.sh groundFish system wildlife.test`; stills and a stepped clip by `lab-eval.sh`/`media.sh` (by eye) | `packages/wildlife-view/src/groundFish.ts`, `groundFishView.ts`, `render/groundFishLayer.ts`, `apps/ocean-lab/src/wildlife.ts` (`groundFishFor`), docs/wildlife.md §9.9 |
| The ship's own gulls and shearwaters, and flying fish: each flies where it faces, wheels over a world spot when she is slow, works the wake under way, drops astern when outrun (wildlife-view) | [wildlife](journeys/wildlife.md#ships-company) | `unit.sh company motion` (sweep of ship speeds 0 to 12 kn × the voyage scale and turn rates: every bird's heading within 5° of its finite-difference path and its speed under the airspeed cap; wheel, follow, leave and rejoin; flying-fish glides); stepped clips by `media.sh` (by eye) | `packages/wildlife-view/src/motion/company.ts`, `motion/index.ts` (`drawCompany`, `drawFlyingFish`), `shared/data/wildlife/flight.json`, `render/fixtures.ts`, docs/wildlife.md §9.10 |
| Island trading, fishing, contracts and combat | [manual checks](journeys/trade-fishing.md) | `unit.sh trade-lab trade.test contractCourse voyageSave` | `packages/trade-lab/src`, `apps/ocean-lab/src/trade.ts` |
| Ashore: inventory stacks across ports, Velastra on foot, wardrobe, Torre Grigia night tavern (app port, trade-lab) | spec only | `run.sh journeys journeys-port` (4 tests; `-g 'inventory: split'` alone); `unit.sh port/ inventory.test portrait ashore` | `apps/ocean-lab/src/port/` (`CaptainEditor.vue`, `PortVisit.vue`), `InventoryDialog.vue`, `packages/trade-lab/src/inventory.ts`, `e2e/support/port.ts` |
| Quay preview hull: `hull=` moors that model at Velastra, fleet and save unchanged (app port) | spec only | `run.sh journeys journeys-quay` (1 test); `unit.sh voyageSave` | `apps/ocean-lab/src/testParams.ts` (`hull`), `lab.ts`, `state.ts` (`ship.visualHullId`), `port/PortVisit.vue` |
| Scenery: island and cloud detail per preset, horizon broken only by charted land, sunset cloud over the sun (ocean, world) | spec only | `run.sh journeys journeys-scenery` (3 tests; reads `scripts/evals/scenery-quality.js`, so keep that file's name); `unit.sh sky.test scenery.test quality.test` | `packages/ocean/src/sky.ts`, `packages/world/src/terrain.ts` |
| Backend stack: Compose startup, migrations and `backend-check` on override ports, accounts (backend) | [backend-movement](journeys/backend-movement.md#own-stack-with-port-overrides) | `/api/health` `{"status":"ok"}` after `make migrate` (503 before); `make backend-check` (lint, PHPStan, PHPUnit) | `.docker/compose.yaml`, `Makefile`, `backend/src/Controller/Api/HealthController.php` |
| Movement sync API: join, intent, sync, leave, stale seq, superseded, lease expiry (backend) | [backend-movement](journeys/backend-movement.md#movement-api-by-curl) | curl steps (200 accepted/stale, 422 `validation_failed`, 422 `scene_unknown`, 409 `lease_expired`, 401 signed out); `node tools/sync/trial.mjs two` (33 checks including the frozen away pose on lease expiry and leave) and `load`; `node --test "tools/sync/*.test.mjs"`; PHPUnit `backend/tests/Unit/Movement/` | `backend/src/Movement/`, `Controller/Api/MovementController.php` (also `POST /movement/duel` and `/movement/kraken`, rows below), `shared/data/sailing/movement.json`, docs/movement-sync.md |
| Admin weather map | [backend-movement](journeys/backend-movement.md#admin-weather-map) | Inspect station coordinates and missing observations on a clean database | `backend/src/Controller/Admin/WeatherMapController.php` |
| Admin world view: page, map, players, ships with live leases (backend) | [backend-movement](journeys/backend-movement.md#admin-world-view) | signed-in admin: `/admin/world` and the three JSON feeds answer 200, `ships.json` lists the joined captain with its plan; signed out 302 to `/login`; `AdminWorldShipsTest` | `backend/src/Controller/Admin/WorldController.php`, `backend/src/Admin/MovementWorldView.php`, `templates/admin/world.html.twig`, `public/ui/admin-world.js` |
| Shared sea in the game (`?mp=1`): join, intents from the helm, remote ships, badge (app, net-sync) | [backend-movement](journeys/backend-movement.md#shared-sea-in-the-game) | lab recreated with `AOS_API_URL`; `GAME=1 RELOAD=1 $S/lab-eval.sh` signs in then reloads into `mp=1`: `__aosMultiplayer.inspect()` `state` "live", live badge in the compact menu, `remotes` list the `trial.mjs load` captains; `unit.sh multiplayer net-sync`. Pending: a correction bound | `apps/ocean-lab/src/multiplayer/`, `packages/net-sync/`, `apps/ocean-lab/vite.config.ts` (proxy) |
| Online build: front door, register by Mailpit link, sign in, Venice market and refit, captain details, account sound settings, harbour closed and recovery, guests (no storage, closed guest play), two captains in two tabs, nameplates, hail and follow a merchant, sleeping guest arrival, ashore together, upwind route resumed (app, net-sync, backend) | [backend-movement](journeys/backend-movement.md#online-build-journeys) | `make journeys-online` with this project's `COMPOSE_PROJECT_NAME`, `LAB_PORT` and an 8600+ port block (22 tests in the separate Playwright project `online`: 19 in `online.spec.ts` plus the bank, market-book and market-notes journeys; it seeds and clears an NPC fleet fixture, `backend/tests/online-fleets.php`); `make down` (or `down.sh`) afterwards: the lab stays in online mode until recreated | `e2e/online.spec.ts`, `apps/ocean-lab/src/account/`, `atlas/MediterraneanGame.vue`, `ShipsNearby.vue`, `PortMarket.vue`, `multiplayer/`, `backend/src/Controller/Api/AuthController.php` |
| Offline voyages: a course set online keeps sailing with the tab closed, "While you were away", return past the old six-hour cutoff (net-sync, backend) | [backend-movement](journeys/backend-movement.md#offline-voyage-journey-mp1) | host Playwright with `AOS_E2E_ONLINE=1` (2 tests; skipped inside `run.sh journeys`; needs host Node and `docker compose` for its SQL row) | `e2e/journeys-offline.spec.ts`, `apps/ocean-lab/src/atlas/sailing.ts`, `backend/src/Movement/` |
| Fleet bank, market book and market notes for signed-in captains (app, backend) | [backend-movement](journeys/backend-movement.md#online-build-journeys) | only in the `online` project (they sign in as the seeded `gsea-*` fleet captains): `make journeys-online E2E_ARGS='journeys-bank'` (likewise `journeys-market-book`, `journeys-market-notes`); `run.sh` cannot run them | `e2e/journeys-bank.spec.ts`, `journeys-market-book.spec.ts`, `journeys-market-notes.spec.ts`, `apps/ocean-lab/src/atlas/FleetBank.vue`, `marketBook.ts`, `MarketNotes.vue`, `backend/src/Economy/FleetBank.php`, `backend/src/Market/MarketBook.php` |
| Shared Kraken hunt: timed server encounter on **M**, live captains in the 720 m ring join, real powder and shot, prize through the ledger (backend, app) | [backend-movement](journeys/backend-movement.md#shared-kraken-hunt-and-practice-duel) | `tools/kraken/local.sh escape` (cheapest browser case) or `journey` (Playwright project `kraken`, `online-kraken.spec.ts`, then `fixture audit`); `both '4 8 12'` for the HTTP load; PHPUnit `tests/Unit/Kraken`; `unit.sh onlineKraken` | `Controller/Api/MovementController.php` (`/movement/kraken`), `backend/src/Kraken/`, `apps/ocean-lab/src/atlas/onlineKraken/`, `shared/data/pve/kraken-online.json`, docs/pve.md#online-kraken-hunt |
| Practice duel: challenge from Nearby ships, consent, 100 practice hull points, no prize (backend, app) | [backend-movement](journeys/backend-movement.md#shared-kraken-hunt-and-practice-duel) | `tools/duel/local.sh decline` (cheapest) or `journey` (Playwright project `duel`, `online-duel.spec.ts`, then `fixture audit`); PHPUnit `tests/Unit/Duel tests/Functional/DuelTest.php tests/Integration/DuelLockTest.php`; `unit.sh atlas/duel` | `Controller/Api/MovementController.php` (`/movement/duel`), `backend/src/Movement/ChallengeWaters.php`, `apps/ocean-lab/src/atlas/duel/`, `ShipsNearby.vue`, `shared/data/pve/duel.json`, docs/duels.md |
| Real-hardware profile (maintainer) | [profile-real-hardware](journeys/profile-real-hardware.md) | downloaded `aos-lab-profile-*.json` per browser/GPU/preset; export journey in `journeys -g profile` | `apps/ocean-lab/src/profile.ts` |

## Local checks and full journeys

Follow [local verification](../../../docs/quality.md#local-verification). The feature map is a
menu. For visual changes start with `$S/run.sh journeys` (`make journeys`). This runs the
Mediterranean smoke and the water, hull, rig and spray test, with a five-minute Playwright limit
and one worker. On a cold start these tests check readiness themselves. Compare representative
views of the changed subject at the affected preset. Reuse evidence from unchanged code.

For a specific risk, select the smallest relevant test. A file name or title filter replaces
the quick selection. For example, use `$S/run.sh journeys -g 'ship LOD'` for detail switching.
For changes to rowing or harbour contact, include the opening passage and shallow-water checks.
Use `$S/run.sh journeys journeys-wind` if the whole wind feature changed. Avoid stacking whole
files for unrelated features. For shared test plumbing, first check discovery with
`$S/run.sh journeys-full --list --reporter=list` and run affected examples.

Use `$S/run.sh journeys-full` (`make journeys-full`) for a release to `main`, an explicit request
or a suspected widespread regression. Full journeys and `all` take the machine-wide lock
`/tmp/aos-full-journeys.lock`. Run one software-rendered suite at a time. If interrupted,
resume only the missing checks. Investigate failures individually and report any remaining gaps.

**Load-sensitive journeys** (rerun alone on a quiet host before calling a failure a regression):
`waypoints: click open water in 3D…` (`journeys.spec.ts:480` on 2026-12-15, the badge moving after a camera
orbit; one pixel read took 133 s under parallel load) and `HiDPI chart › waypoints…`
(`journeys.spec.ts:339`), as recorded in [waypoints](journeys/waypoints.md); `helm: raise sail` (real time,
see [helm](journeys/helm.md)); online `one account sails two captains in two tabs at once`
(`online.spec.ts:645`): at load 15–16 on 2026-12-16 both tabs' timers stalled for 25–40 s, one
tab's 50 s movement lease ran out and its sync answered 409 `lease_expired`, which the journey
counts as a console error (unchanged `develop` failed 3 of 3, a branch 4 of 6); `walk from the quay to market
and hear the local keeper in Venice` (`journeys-districts.spec.ts`): the captain walks the whole way on
SwiftShader, and on 2026-12-20 it failed twice at different steps (a 5 s text wait after the market at
load 17, boarding still under way when `boardShip`'s 90 s wait ran out at load 2).

Every journey test also fails on any console error or uncaught exception (`e2e/support/lab.ts`).

Not proved by any automated check (judge by eye or ear, and say so in a report): the look of
foam, shallows, cloth and lighting against the concepts; wave and lighting precision on a real
GPU (SwiftShader only); the sound mix; frame time (real-hardware recipe only).

## Test and control hooks

These parameters and controls apply to the island fixture. The server independently owns
movement, weather and time in the shared sea.

**URL parameters** (invalid → ignored, out of range → clamped; both listed in the diagnostics
panel and as console warnings; the `1|0` switches also take `true|false`, and an empty value means true):

| Param | Range | Meaning |
| --- | --- | --- |
| `quality` | `low\|medium\|high` | preset |
| `zoom` | 0–1 | 0 close chase … 1 far tactical |
| `orbit` | -180–180 ° | camera around the ship; + = starboard quarter |
| `hour` | 0–24 | time of day |
| `sea` | `calm\|breeze\|rough\|storm` | Explicit sea or wind settings hold the 18-minute forecast. Hour alone only fixes the lighting. |
| `events` | `fixture` or `utcDay-seed` | Pin the unseeded training scenario or repeat a public regional draw from F3. Two unsigned 32-bit decimal integers, e.g. `20799-789514418`. Omit for live UTC rollover. |
| `fishing` | `daily\|fixture` | Real UTC day by default. Choose fixture for fixed marks and known-time tuna bouts. |
| `gusts` | `cosmetic\|gameplay` | default cosmetic, gameplay also drives the player and NPCs |
| `wildlife` | `off\|on\|fixture` | default on (2026-12-09); `off` for comparisons; `fixture` bypasses the schedule |
| `season` | `spring\|summer\|autumn\|winter` | wildlife calendar, default summer |
| `wildlifeModels` | `off` | keep the procedural animal meshes instead of the Blender models (comparison only) |
| `windFrom`, `windKn` | 0–360 °, 0–50 kn | wind direction (from) and speed |
| `x`, `z`, `heading` | metres, 0–360 ° | ship pose (not navigable water → spawn + warning) |
| `sails` | `furled\|reefed\|full` | sail plan |
| `load`, `trafficLoad` | 0–1 | player and NPC cargo fractions; without `load` the player's load follows the hold's cargo mass (0 when empty, since 2026-12-09); traffic defaults to 0.6 |
| `hull` | `hero-merchant\|lateen-coaster\|three-mast-trader` | hull shown at sea and alongside (`ship.visualHullId`); default the saved captain's hull (hero-merchant on a fresh save); fleet and save unchanged |
| `mp` | `1` | join the shared sea from the Mediterranean entry on a dev server (lab created with `AOS_API_URL`; [shared sea](journeys/backend-movement.md#shared-sea-in-the-game)); not an island-fixture parameter |
| `practice` | `guns\|kraken\|sighting` | open the gun range, the solo Kraken fight or the Kraken sighting from the Mediterranean entry; nothing is saved; not an island-fixture parameter |
| `reducedMotion` | `1\|0` | overrides the OS preference |
| `t`, `paused` | seconds, `1\|0` | simulation clock start; `paused=1` freezes it (reproducible frames) |
| `chart`, `diag`, `hud` | `1\|0` | open chart / diagnostics; `hud=0` hides the HUD |

**`window.__aosLab`**: live state (`ready`, `error`, `quality`, `reducedMotion`, `gusts`,
`windAssist`, `windReadings`, `windCues`, `loadFraction`, `loadSource`, `trade`, `chart`, `ship` (pose, `sails`, `heaveM`,
`grounded`, `clearanceM`, `scraping`, `waypoint`, `route`, `routeWarningLegs`, `autopilot.tack`, `tack`, `elevationAhead`,
`anchor`, `rowing` (the order, boolean), `rowingPhase`), `lastContact`, `environment`, `traffic`, `audio`,
`stats`, `session`, `sim`, `ui` (dialogs and modes such as `ashore`, `marketOpen`, `contractsOpen`, `waypointNotice`), `paramWarnings`, `look`, `saveNotice`, `dayCycle`, `weatherCycle`, `ship.visualHullId`, `trade.captain`/`contracts`/`piracy`/`patrol`; typed in `apps/ocean-lab/src/state.ts`) plus `control` (strict: wrong type → TypeError, out of range →
RangeError; units are degrees, knots, seconds):
`setGustMode("cosmetic" or "gameplay")`, `setGustOverride(0.85–1.2 or null)`, `setZoom`, `setOrbit`, `setEnvironment({sea, hour, windFromDeg, windKn, cloud, rainMm})` (`cloud: null` returns the sky to the sea-state preset), `setQuality`, `setBuoyancyLayout("tripod" or "waterplane")`, `setLoad(0–1, or null to follow the cargo)`,
`setReducedMotion`, `setAnchor(down)`, `row(on)` (booleans; refused orders show their HUD notice), the lab trade hooks `dock(settlementId?)`, `undock()`, `quote({side, commodityId, quantity})`, `trade({…})`, `cast()`, `haul()`, `wallet()`, `hold()`, `resetSave()` (a refused action returns `{ok: false, reason}` with the HUD message; a malformed argument throws like the other hooks), `setWaypoint({x,z}|null)`, `setRoute([{x,z},…]|null)`, `route()`, `setPose({x,z,headingDeg,speedKn?})` (throws on
land; clears wakes), `resetShip`, `setHelm({sails?, rudder?: -1..1|null})`, `openChart`,
`openDiagnostics`, `showHud`, `pause`, `resume`, `isPaused`, `step(seconds ≤ 600)` (whole fixed
steps, independent of rendering), `pose()`, `elevationAt(x,z)`, `region()` (bounds, draft, chart
places), `camera()` (`zoom`, `deckMagnification`, `orbitRad`, `orbitDeg`, `radiusM`, `betaRad`, `targetY`, `reducedMotion`), `frameStats()`, `resetFrameStats()`,
`sceneResources()`, `nextFrames(n)`, `profile()`, `version`, and the read-only `inspect()`. Typed in
`apps/ocean-lab/src/control.ts`; Playwright helpers in `frontend/e2e/support/lab.ts`
(`openLab`, `lab(page, method, ...args)`, `labState`, `approachPose`, `meanLuminance`, ...).

**`control.inspect()`** (`apps/ocean-lab/src/inspect.ts`, added 2026-12-07 for these recipes):
a snapshot of what the renderer uses now, taking no arguments and changing nothing.
`weather` is the blended `WeatherState` plus wind (it lags `__aosLab.environment`, the target,
during a 14 s transition); `ship` has the rendered heave/pitch/roll, active `lod`, camera distance
and `cloth` morph weights, the copied `route` snapshot, `crew` `{lod, count, activities}`, `rowing` `{phase, deployment}`, `net` (the drawn nets: `phase`, `side`, `spread`, `lift`, `trail`, `catchUnits`, `floatCount`, `fishCount`, `drawCalls`, `floats`), `anchor` (order phase) and `anchorVisual` (`stowed`, `falling`, `underwater`, `rising`); `waterQuality` is the water preset actually compiled (it lags `setQuality`; wait for it before stepping); `ship` also has `lodCoverage`, `damageFraction`, `decorativeCannons`; `effects` has whether the `rain` mesh and how many `spray` meshes are
enabled; `audio` is what the sound engine plays now (`running`, `muted`, `marketLevel`, `gullRate`, `gullRecordings`, `gullCalls`, `boil` with `level`, `audible`, `splashes`, `combatMusic`); `ship` also has `smouldering` and `visible`; `wake` counts the player's live wake samples; `traffic` lists each NPC's `id`, position, speed,
grounding, depth, visibility, LOD and `lodCoverage`, cloth, crew, `damageFraction` and `smouldering`; `economy` is the lab trade authority's snapshot (wallet, hold, docked, dock refusal, market rows, fishing ground, bout, cast progress, cooldown, last message, save key); `wildlife` has the mode, the scheduled `events`
near the ship (a fishing-cue species only on its ground during its bout), the renderer's counts (`animals`, `samplesUsed`, `sampleBudget`, `drawCalls`, `bursts`,
`impostors`, `close`), `boils`: each tuna boil drawn now as `{x, y, z, radiusM, strength, fish, birds, plunging, groundId}`
(empty outside a feeding bout at a ground), and `groundFish`: each fishing ground whose fish are drawn in the water now as
`{groundId, speciesId, form, schools, fish, glints, ripples, visibility, nearestM}` (empty away from every ground). It reads `@aos/ocean`'s lab-only
`LabOcean.wakeStats()` and mesh names (`LOD<n>_*`, `rain`, `spray`); a rename there shows as a
`null`/0 in a failing journey, not a silent pass.

**Clocks the recipes must respect** (found the hard way):
- `step()` advances the player, NPC traffic (`traffic.step` is inside the fixed simulation step),
  waves, weather blends, wakes and the sky, **not** the camera's heave smoothing, particle
  animation or cloth trim: those run on rendered frames. Cloth reads the simulation clock, so one
  frame after a `step()` is enough (`nextFrames(1)`). Particles are on/off checks
  (`inspect().effects`); the camera's smoothing is a unit test (see the SwiftShader note above).
- Without `sea`, `windFrom` or `windKn` in the URL the 18-minute weather cycle (`lab-weather.json`)
  runs and blends over its own legs (45–95 s); a `setEnvironment` carrying sea or wind turns it off
  (`hour` alone does not). Without `hour`, the day cycle advances the hour. Pin both for repeatable
  recipes.
- `setEnvironment` while **paused applies at once**; while running it blends over 14 s of lab time.
  To test a blend from a paused lab, run `resume`, `setEnvironment`, `pause` inside one
  `page.evaluate` (no frame renders in between), then `step`.

For a fixed step and a state snapshot run
`$S/lab-eval.sh 'paused=1&zoom=0.4&hour=18.5&heading=250' 'c.step(30); return c.inspect()'`.

## Contracts the recipes rely on (keep them, or update the recipes in the same change)

- `WorldSystem.spawn` is open water; chart place id `wild-shore` exists near a shore.
- HUD texts: "Full sail", "Sails reefed", "Sails furled", "Shoal water ahead",
  "Aground — turn away from the shore", "Sound on"/"Sound off" (mute button, `aria-pressed`);
  point of sail (`hud-point-of-sail`) "Moored", "At anchor", "Running out sweeps…", "Under oars",
  "Shipping sweeps…", otherwise "In irons" or the point of sail; anchor tracker (`hud-anchor`)
  "Dropping anchor", "Anchored", "Weighing anchor"; refusals "Too deep to anchor (N m)", "Too
  close to the pier to swing at anchor. Use the charted anchorage."; buttons named "Anchor" and
  "Row" (the Row button's visible text follows the phase). Test ids `hud-speed`, `hud-tack`,
  `hud-waypoint`, `hud-route-stop`, `hud-route-remaining`, `world-waypoint`, `minimap`, `chart`,
  `diag-*` (including `diag-load`, `diag-ambient`, `diag-effects`, `diag-audio`), `profile-*`,
  `sound-credits(-open)`; player marker colour `#173E59` on chart canvases.
- Trade HUD: buttons "Dock at <settlement>", "Go ashore" (after boarding) and the on-foot "Market" destination, "Undock", "Cast nets", and the
  haul button (`hud-haul`) reading "Haul in M:SS" then "Haul"; test ids `hud-trade`, `hud-wallet`,
  `hud-hold`, `hud-docked`, `hud-dock-reason`, `hud-fishing`, `hud-haul`, `hud-trade-message`,
  `market`, `market-<commodityId>`, `market-receipt`, `reset-lab-save`, `diag-load-cargo`. The
  `hud-fishing` line names the ground (after a haul "<ground> rests · M:SS") and, in a tuna bout,
  "Birds working · tuna breaking" (`tradePresentation.ts`; the boil journey reads it beside
  `inspect().wildlife.boils`); the nets' status reads "Nets out", "Ready to haul", "Nets full". The
  save key is `aos.tradeLab.v1`; berths: Velastra (125, 43) heading 90°, Torre Grigia
  (2123, −1395) heading 180°.
- `inspect()` mesh-name contracts: ship detail meshes `LOD<n>_(Hull|Rig|Glass)` (`@aos/ships`), particle
  meshes `rain` and `spray` (`@aos/ocean` `createParticles(scene, kind)`).
- Weather presets and `transitionSec` live in `shared/data/ocean/weather.json` (the fixture cycle in
  `lab-weather.json`, separate from regional Mediterranean wind); the journeys read
  that file, so retuning a preset does not break them, but changing the blend shape (smoothstep
  over one duration) does.
- Visual randomness (spray, clouds) must be seeded from simulation time, or captures stop being
  reproducible.
- Long-running visual state must survive `control.step()` (it advances simulation without frames).

## Pitfalls

- **Do not edit lab source while a suite runs.** Vite hot-reloads the page; the running test fails
  with "Execution context was destroyed" or "Cannot read properties of undefined (reading
  'control')". That is the edit, not the app: rerun. Spec, recipe and script edits are safe.
- **The machine is shared.** With other labs running, SwiftShader is several times slower (the
  journeys took ~10 min at load average 20+ on 2026-12-07). Run a single spec or `-g` while
  iterating. Follow the local checks above before a push. Timeouts in `playwright.config.ts` are sized for
  that; a timeout on a loaded machine is not an app bug until it reproduces on a quiet one.
- **Node ESM cannot import the packages' JSON** (`import x from '*.json'` needs an import
  attribute), so a spec that needs package code with JSON either reads the JSON with `fs`
  (`journeys-sea.spec.ts` does this for `weather.json`) or imports the module **in the page** from
  the Vite dev server (the wave-agreement journey).
- **One Playwright run per checkout at a time.** Playwright wipes `frontend/test-results/` at start,
  so a second run in the same checkout deletes the first one's trace files (seen 2026-12-08:
  "ENOENT … .playwright-artifacts-0/traces"). `make lab-wait` is such a run (its health test):
  a raw `make lab-wait` or a doctor from before 2026-12-08 during a journeys suite emptied the
  directory, and the suite reported a trace ENOENT and lost two failure traces. `doctor.sh` and
  `lab-up.sh` now run the same health test with its output inside the container
  (`lab_wait` in `env.sh`), so they are safe during a suite. Separate worktrees are
  independent; `lab-eval.sh` and `media.sh` use no test runner. Two Compose projects on **one**
  checkout (another agent's `aos-sync-lab` beside yours) share the directory: pass
  `--output=/tmp/<name> --reporter=list` to `run.sh` (proven 2026-12-13: `frontend/test-results/`
  and `playwright-report/` kept their timestamps).
- **Vitest timeouts under heavy load.** At load average 60, `unit.sh --npm check` failed nine
  slow tests (autopilot, physics, schedule) with "Test timed out in 5000ms"; the same tree passed
  222/222 at load 30, and it happened again on 2026-12-09. A timeout is not an assertion failure:
  rerun only the failing files with a longer limit, `$S/unit.sh --testTimeout=60000 <file>`, and
  report both runs. The gate itself (`npm run check`) keeps Vitest's 5 s default.
- **Heavy shared load (load average 35–60 on 8 CPUs, 2026-12-09).** `run.sh`, `lab-eval.sh`,
  `media.sh`, `webgl-probe.sh` and `doctor.sh` print the load first and say when it is above 3 per
  CPU. Raise `PROBE_TIMEOUT` for the probes (windAssist needed more than 240 s at load 25). Then:
  run one SwiftShader job at a time from your checkout (a suite, an eval and a clip in parallel
  slow each other more than they save); start anything longer than a minute in the background
  with its output in a log. Killing a script does not stop its Docker runner: the runner keeps
  rendering, detached, and whatever came after it (ffmpeg, a report) never runs. `media.sh`
  handles this itself (above); for a killed suite, probe or eval, `down.sh --runs` removes the
  orphan. A clip that was cut off keeps its frames: finish it with `RESUME=1` or
  `media.sh <name> --encode`, never by starting over.
- **Docker address pools full.** If Docker reports "all predefined address pools have been fully
  subnetted", check existing networks with `docker network inspect` and choose an unused private
  subnet. For example, run `LAB_SUBNET=10.246.61.0/26 $S/lab-up.sh` if that range is free.
  The script creates the project's network before `npm ci`, so this works on a fresh checkout.
  It reuses an existing network and only cleans up its own new network if setup fails before
  the lab starts. Once the lab is up, use `$S/down.sh` to remove its containers and network.
- **Cold Vite pre-bundle.** On a fresh `npm ci` the first page load can make Vite pre-bundle a
  dependency again, and the health check fails on "504 (Outdated Optimize Dep)" (seen 2026-12-15 on a
  review base and 2026-12-20 on a fresh worktree). `lab-up.sh` checks a second time before failing;
  the second load is clean.
- **Stale dev server after a large merge.** A merge or branch switch that renames or adds
  exports can leave Vite serving an old module: the page, `doctor.sh` or every journey fails with
  "The requested module '…' does not provide an export named '…'" although the code is right
  (reported by agents on 2026-12-09; the audit could not reproduce it with in-place or
  rename-over edits, which the server picked up). `$S/lab-up.sh --recreate` (not `make lab-lan`,
  which also opens the lab to the LAN), then `doctor.sh`. If `doctor.sh` says `node_modules` is stale, plain `lab-up.sh` reinstalls first.
- **Screenshots under heavy load.** At load average 30–50 (several labs plus suites) one Medium or
  High SwiftShader frame can outlast Playwright's 30 s screenshot default ("page.screenshot:
  Timeout 30000ms exceeded" after "fonts loaded"); Low passes. `lab-eval.sh` waits 180 s. Rerun
  on a quieter machine before calling it a bug.
- **Where journeys live:** helm, land, waypoints, chart, HUD, presets, sound and contact in
  `journeys.spec.ts`; traffic, cloth, LOD, cargo, weather blends, wakes, reduced motion, audio
  output and crew in `journeys-sea.spec.ts`; wind sailing and wind lines in `journeys-wind.spec.ts`;
  pinch and wheel zoom in `journeys-pinch.spec.ts`, harbours and rowing in `journeys-harbours.spec.ts`,
  tuna boil and ground fish in `journeys-boil.spec.ts`, weather in `journeys-weather.spec.ts`,
  port visits in `journeys-port.spec.ts` and `journeys-quay.spec.ts`, horizon and clouds in `journeys-scenery.spec.ts`.
  Mediterranean game: launch smoke in `ocean-lab.spec.ts`; ports ashore, quay market and fishing
  grounds in `journeys-atlas.spec.ts`; chart pins in `journeys-pins.spec.ts`; sky, routes, row clear and anchored fishing in
  `journeys-navigation.spec.ts`; phone instruments in `journeys-instruments.spec.ts`; the camera in
  `journeys-camera.spec.ts`; the trade desk, inventory, shipyard and faction signals in
  `journeys-products`, `-inventory`, `-shipyard` and `-factions.spec.ts`; phone touch navigation in
  `journeys-mobile.spec.ts`, phone trolling in `journeys-trolling.spec.ts`, painted sightings in
  `journeys-wildlife.spec.ts`, walkable ports in `journeys-districts.spec.ts`, food shortages in
  `journeys-famine.spec.ts`; the Kraken sighting and solo fight in `journeys-kraken.spec.ts` and
  `journeys-battle.spec.ts`, the gun range in `journeys-gunnery.spec.ts`; offline voyages in
  `journeys-offline.spec.ts` (skips unless `AOS_E2E_ONLINE=1`, so `run.sh journeys-full` reports it
  skipped); the online build in `online.spec.ts`, `journeys-bank.spec.ts`,
  `journeys-market-book.spec.ts` and `journeys-market-notes.spec.ts` (Playwright project `online`,
  `make journeys-online` only: not in `run.sh`, `all` or CI; the `journeys` pattern
  `journeys(-[a-z]+)?.spec.ts` skips the two-word names and ignores bank); the shared Kraken hunt in
  `online-kraken.spec.ts` (project `kraken`, `tools/kraken/local.sh`) and the practice duel in
  `online-duel.spec.ts` (project `duel`, `tools/duel/local.sh`).
  Before adding a test, `grep -n "^test(" e2e/journeys*.spec.ts` and the capture spec: reuse a
  journey or capture that already exists rather than writing a second one (that grep also lists
  the three online-only journeys).
- Known app bugs are pinned with `test.fail(true, reason)`: the test passes while the bug exists and
  fails once it is fixed, telling the fixer to remove the marker.

## Evidence and cleanup

Run outputs are git-ignored and stay out of commits: `frontend/test-results/` (journey
screenshots, failure traces; wiped by the next run), `frontend/playwright-report/index.html`, and
`frontend/lab-captures/` (captures, sheets, `soak-report.json`, `load-trials.json`).

Rules for evidence:

1. **Hard rule: no captures in git.** Captures, sheets, crops, frames, clips, probe and eval output
   stay in git-ignored `frontend/lab-captures/`, `frontend/test-results/` or
   `frontend/playwright-report/`. Never `git add -f` them and never copy them into `docs/` or
   anywhere else in the tree. `npm run check` starts with `check:captures`
   (`tools/repo/check-no-captures.mjs`), which fails on any tracked file under `lab-captures/`,
   `test-results/`, `playwright-report/` or `docs/provenance/captures/`, and on any tracked image or
   video outside `docs/concept-art/`, `frontend/apps/*/public/assets/` and
   `frontend/packages/*/(art|assets)/`. It reads `git ls-files`, so it checks tracked files only:
   run it after `git add`. Inside the lab container there is no git and it skips with a warning
   ("skipped, git is not installed here"), so `unit.sh --npm check` and `make check` do not prove
   it; run `npm run check:captures` on the host (CI and the Pages workflow also run it).
2. **Committed evidence is text only**: numbers, tables, JSON or CSV in `docs/provenance/`, e.g.
   `docs/provenance/load-trials.json`. Report images by their local path in the handoff message.
   Keep evidence focused: a few stills that answer the question, not full matrices.
3. **Docs never link to captures**: they do not exist in a fresh clone. The same check fails on any
   Markdown link into `lab-captures/` or a `captures/` folder.
4. **SwiftShader timings are never performance evidence** (frame times, long frames, soak and
   probe durations). Real-GPU numbers come only from the
   [real-hardware recipe](journeys/profile-real-hardware.md) on the Windows machines.
5. **Deterministic media uses frame stepping**: open paused, then per frame `step(1/30)` and one
   render, then encode with ffmpeg as H.264 (`$S/media.sh`; it keeps frames in
   `lab-captures/media/<name>/`). Never record a real-time video of the lab as evidence: at
   SwiftShader's frame rate it shows the machine's load, not the sea. Clips stay local, like
   every other capture.

`$S/down.sh` stops only your project; it never removes volumes. The Playwright CI job runs the Mediterranean smoke and shipyard checks
on the demo build. See `.github/workflows/ci.yml`. Local suite selection defaults to `smoke`.
