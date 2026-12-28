---
name: ocean-lab-verify
description: Prove changes to the Maestrale ocean laboratory in the running lab, without asking anyone. Use when changing or reviewing ocean, sky, weather, sailing physics, ships, terrain/coast/world, camera, HUD, chart or minimap (frontend/apps/ocean-lab, frontend/packages/*), when comparing the lab with the concept art, when running several lab worktrees side by side, or when checking the Symfony backend, the online build (front door, accounts, guests, shared quay markets), the admin world view, movement sync or offline voyages (`?mp=1`, `make journeys-online`, `tools/sync`).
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
`merchants`, `arrow`, `groundFish`, `wildlife`, `sightings`, `net`, `crew`, `damageFraction`, `felt`,
`fishingBoats`, `finds`, `kraken`, `battle` and `gunnery`.
In play the game has no lab controls: its clock is `Date.now()` and its position the
`maestrale.mediterranean.solo.v1` save, so the specs shift both with `page.addInitScript`
(`journeys-atlas.spec.ts`). On the dev server `?shot=1&pos=…&heading=…&utc=…` opens a set scene with
frame stepping, `s.capture.step()`, `settled()` and `state()` ([capture hook](journeys/visual-review.md)). Use the [shared sea recipe](journeys/backend-movement.md#shared-sea-in-the-game)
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
| Start | `$S/lab-up.sh` | Fresh worktree OK: runs `make init` (creates `.docker/.env`), runs `npm ci` in the container when `frontend/node_modules` is missing or older than `package-lock.json` (a merge added a dependency), chooses and binds the port under a host-wide lock, refuses a Windows-reserved `LAB_PORT`, starts the lab detached, waits for `__aosLab.ready` (a cold Vite cache can fail the first page load, so it checks twice). Prints the URL. `LAB_SUBNET=<free private /26>` when Docker reports "all predefined address pools have been fully subnetted". |
| Doctor | `$S/doctor.sh` | Exit 0 only if `node_modules` is current, the port is not Windows-reserved, this project's lab container is healthy, mounts **this** checkout, answers HTTP and the 3D scene is ready with no console error. `--quick` skips the browser. |
| Recreate | `$S/lab-up.sh --recreate` | Replaces this project's running lab container with a fresh Vite server (still bound to `127.0.0.1`). The cure for a [stale dev server](#pitfalls). Stops any suite running against this lab. The port is chosen again and can change: use the URL it prints. |
| Run suites | `$S/run.sh <suite> [playwright args]` | `smoke`, `health`, `journeys` (two quick checks), `journeys-full`, `capture`, `soak`, `all`. The Playwright suites `online`, `review`, `kraken` and `duel` need their own launchers (`make journeys-online`, `review.sh`, [battles](journeys/battles.md)). A file or `-g` selects specific journeys. See [local checks](#local-checks-and-full-journeys). With dependencies installed, `--list --reporter=list` previews tests without starting the lab. |
| Captures | `$S/captures.sh [-g …]` | Concept-art framings, navigation HUD, ship physics and loaded waterlines; comparison sheets. |
| Visual review | `$S/review.sh <base-ref>` | Before/after pairs of the fixed shot list (sea, ship, shore, town, land) for the maintainer to approve before a push: renders the base commit in its own worktree and lab with this checkout's runner, then this checkout, refuses pairs framed differently, writes sheets, a key-flip `index.html` and `report.md` under `lab-captures/review/pairs/`. `REVIEW_SUBJECT=ship`, `REVIEW_SHOTS=<ids>`, `REVIEW_PRESETS=high` narrow it; `review.sh HEAD` renders one commit twice and must report no change. `REVIEW_BASE_SUBNET` does for the base lab what `LAB_SUBNET` does for yours. [visual-review](journeys/visual-review.md) |
| Browser probes | `$S/webgl-probe.sh [webgl\|windAssist\|benchmarkSampler [/@fs/dir]]` | `@aos/ocean`'s probes in the e2e container: `webgl` (default) shader/CPU wave agreement (deep and shoaling), the hull-centred grid and context restore; `windAssist` the wind-trail draw, gusts, presets, dismissal, reload and still mode; `benchmarkSampler` the CPU sampler's cost per call on the 34-animal motion fixture, optionally paired with older modules. |
| One-off check | `$S/lab-eval.sh '<query>' '<js>'` | Opens the lab at `/?<query>`, runs `<js>` as an async body with `s` = `__aosLab`, `c` = `control`, prints the JSON it returns; fails on an exception or console error. Ready bodies are in `scripts/evals/`; the recipes name them, and `handling.js`, `harbour-*.js`, `scenery-views.js` and `scenery-flyover.js` replay tables in docs/ship-physics.md and docs/provenance/world.md. `SHOT=name` saves `lab-captures/eval/name.png`; `VIEWPORT=WxH`; `REDUCED_MOTION=1`; `DPR=2`; `TABS=<1..4>` runs it in that many tabs of one browser, `RELOAD=1` then reloads each; `GAME=1` keeps the Mediterranean entry (`s` = `window.__maestrale`, no `c`, no `FRAMES`); `FRAMES=<n>` writes stepped frames for `media.sh`. Saved bodies in `scripts/evals/` (`"$(cat $S/evals/bow-ride.js)"`). No test runner, so it can run beside a suite. |
| Clip | `$S/media.sh <name> <frames> '<query, paused=1>' ['<setup js>']` | Deterministic frames (one `step(1/30)` and one render each; byte-identical between runs) encoded by the host's ffmpeg as H.264 to `lab-captures/media/<name>.mp4`. Interrupted (SIGTERM, SIGINT, SIGHUP) or failed part-way, it removes its own runner, encodes what it has to `<name>-partial.mp4` and exits non-zero; finish with the same command and `RESUME=1` (renders only the missing frames) or `media.sh <name> --encode` (encodes the frames already written). |
| Unit tests | `$S/unit.sh [file filters]` | Vitest in the node container, e.g. `unit.sh tackPlanner gusts`; `--tags-filter='!slow'` leaves the slowest out. The pre-push gate stays `make check`. |
| Stop | `$S/down.sh [--dry-run\|--runs]` | Removes only this project's containers and network, selected by its exact Compose project label; refuses if one of them was started from another checkout or mounts files from outside this one (the Kraken and duel fixtures do: their own `local.sh` stops them), or if Docker is not on this machine. `--runs` removes only this project's one-off e2e runs (a stuck Playwright run) and keeps the lab. |

**Parallel worktrees.** `env.sh` gives each checkout its own Compose project and port: the main
checkout is `aos` on 5174; a worktree is `aos-<dir name>` on a free, non-reserved port in
5181–5199, searched from a slot derived from the project name. `lab-up.sh` chooses the port under a
host-wide `flock` (`/tmp/aos-lab-ports.lock`) and holds the lock until the container has bound it, so
two worktrees cannot take the same one. `run.sh`, `webgl-probe.sh`, `lab-eval.sh` and `media.sh` start
a missing lab through it. Raw `make lab-up` takes no lock: use the scripts when other agents are
starting labs.

- To override: `COMPOSE_PROJECT_NAME=aos-sea LAB_PORT=5181 $S/lab-up.sh`, or raw make
  `COMPOSE_PROJECT_NAME=aos-sea LAB_PORT=5181 make lab-up lab-wait journeys down`. The shell's values
  beat the compose file's `name: aos` and `.docker/.env`. When a coordinator hands out ports, set both.
- Keep the same `COMPOSE_PROJECT_NAME` for every command of the session. Without it a later command
  derives another name and starts a second lab.
- The scripts derive this checkout's project name. A `docker compose` or `make` command typed by hand does
  not: without `COMPOSE_PROJECT_NAME` (or `-p`) it uses `aos`, the main checkout's stack, and a probe then
  tests that checkout's code. Run one-off probes through `$S/lab-eval.sh`, or name the project.
- `make` starts the lab with `--no-recreate`, so a different `LAB_PORT` never moves a running lab:
  `down.sh` first.
- Each project has its own network, so its e2e runner reaches its own `ocean-lab`; the health check
  also compares the lab's `LAB_CHECKOUT` with the runner's.
- Never use Windows-reserved ports (7598–7697, 7779–7878 and 7979–8478 here on 2026-12-08; list them with
  `netsh.exe int ipv4 show excludedportrange protocol=tcp`; `lab-up.sh` and `doctor.sh` check the live
  list when `netsh.exe` is reachable from WSL).
- The rest of the stack defaults to 5173 (game), 3307 (db) and 8600–8602 (API, Adminer, Mailpit), and
  other stacks often hold some of them. Whenever you start the backend (`make up`), also in the main
  checkout, set `COMPOSE_PROJECT_NAME`, `API_PORT`, `DB_PORT`, `MAILPIT_PORT` and `ADMINER_PORT` to a
  free block of 8600+; recipe in [backend-movement](journeys/backend-movement.md).

**Clean up only your own project.** Several agents run labs on this machine at once. Stop and
remove things with `$S/down.sh` (or `down.sh --runs`) from your own checkout, which selects by the
exact `com.docker.compose.project` label of this worktree and refuses a project with a container that
was started from another checkout (Compose's working-directory label) or mounts files from outside this one,
as the Kraken and duel fixtures do. **Never remove containers or kill processes by a name or command-line
pattern shared across worktrees** (`docker rm -f $(docker ps -q --filter name=e2e-run)`,
`pkill -f 'run.sh journeys'`, `pkill -f playwright`): every worktree's runner is called
`…-e2e-run-…` and runs the same commands (one such `docker rm -f` killed other worktrees' runs). To stop one of your own processes, use its PID (`ps -o pid,args` and check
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
The Mediterranean rows cover offshore fishing (#23) and the ports, captains and market changes
in #33. On an earlier checkout, check which specs exist before choosing a filter.
In the tables a `\|` inside a filter is an escaped bar: type a plain `|` in the shell.

| Feature (owner) | Recipe | Proven by | Source anchor |
| --- | --- | --- | --- |
| Mediterranean launch and helm | [boot](journeys/boot.md) | `smoke` loads the Campanile, raises sail and opens the atlas | `e2e/ocean-lab.spec.ts`, `apps/ocean-lab/src/main.ts` |
| Mediterranean instruments and phone menu | [hud](journeys/hud.md#mediterranean-instruments) | `journeys journeys-instruments` checks rotation, touch targets, wind, settings and waypoint ETA | `apps/ocean-lab/src/atlas/MediterraneanGame.vue`, `SailingInstruments.vue` |
| Fleet standing and purse, always in sight | spec only | `journeys journeys-standing` (3 tests) checks the plate at sea, over a window, on the chart, ashore, in the market and docked at 1600×900 and 390×844: on top, nothing under it, the change after a trade, Enter and Escape; a great purse from 320×568 to 1100×720. `unit.sh fleetStanding usePurse` covers wording, short amounts and which replies move the purse. Look at a duel or a hunt on a phone too: the report must start below the plate | `apps/ocean-lab/src/atlas/FleetStanding.vue`, `fleetStanding.ts`, `usePurse.ts`, `standingRoom.css` |
| Mediterranean sky and relief | [weather-time](journeys/weather-time.md#mediterranean-sky) | `journeys journeys-navigation` checks Venice daylight to night and the local relief response | `apps/ocean-lab/src/atlas/sailing.ts` |
| Mediterranean routes | [waypoints](journeys/waypoints.md#the-mediterranean-game) | `journeys journeys-navigation` checks approach routing, edits, markers and remaining time estimates. Use `unit.sh route.test atlas/course.test` for route state | `apps/ocean-lab/src/atlas/course.ts`, `WorldAtlas.vue`, `arrival.ts` |
| Fixture boot and URL parameters (app) | [boot](journeys/boot.md) | `journeys -g boot`: ready, no console error, valid settings applied, traffic spawned, bad params warn, control throws RangeError | `apps/ocean-lab/src/testParams.ts`, `laboratory.ts` |
| Helm: sails, gather way, turn (sailing-model, app input) | [helm](journeys/helm.md) | `journeys -g 'helm: raise sail'`: real W/D/S keys: "Full sail", speed > 1 kn, heading turns clockwise > 3°, slows when furled | `packages/sailing-model`, `apps/ocean-lab/src/input.ts` |
| Anchoring with a visible bower (sailing-model, ships, app) | [helm](journeys/helm.md#coastal-anchor) | `journeys -g 'drop anchor at Cala'`: X key and Anchor button; "Too deep to anchor (80 m)"; `hud-anchor` "Dropping anchor" → "Anchored" → "Weighing anchor"; `hud-point-of-sail` "At anchor"; rides 120 s within 60 m, head to wind, not grounded; `inspect().ship.anchorVisual` stowed → falling → underwater → rising → stowed; `unit.sh anchor.test` | `packages/sailing-model/src/anchor.ts`, `packages/ships/src/anchorPose.ts`, `apps/ocean-lab/src/lab.ts` (`setAnchor`), `HelmControls.vue`, `shared/data/sailing/anchor.json` |
| Rowing: sweeps run out, row, ship (sailing-model, ships, app) | [helm](journeys/helm.md#sweeps-and-port-departures) | `journeys journeys-harbours -g 'cast off under oars'`: O key and Row button; "Running out sweeps…" then "Under oars" after 5 s, "Shipping sweeps…" for 4.5 s; > 1.5 kn under oars and answers the helm; crew activity `rowing`; refused while anchored or docked; `unit.sh sweeps model.test` | `packages/sailing-model/src/rowing.ts`, `apps/ocean-lab/src/lab.ts` (`setRowing`), `HelmControls.vue`, `packages/ui/src/CompassRose.vue`, `shared/data/sailing/voyage.json` |
| Test harbours Velastra and Torre Grigia: fender line, solid jetty, anchor refusal by the pier, mooring, casting off (world, sailing-model, app) | [helm](journeys/helm.md#sweeps-and-port-departures), [hull-contact](journeys/hull-contact.md) | `journeys journeys-harbours` (7 tests): every heading at each mark, fender line clear by > 1 m, a pose 8 m inland throws; "Too close to the pier to swing at anchor. Use the charted anchorage."; a 120 s swing through a wind shift; `dock` pins the berth at 0 kn, furled, sweeps stowed; `journeys -g 'approach land: an opening'`: the jetty stops the opening passage without grounding; `unit.sh harbourLayout model.test` | `packages/world/src/harbourLayout.ts`, `harbours.ts`, `packages/contracts/src/footprint.ts` (`bedAt`), `packages/sailing-model/src/contact.ts` |
| Deck crew: sailors and a captain on every hull (ships) | [ship-lod](journeys/ship-lod.md#deck-crew) | `journeys -g 'crew:'` (`journeys-sea`, 2 tests): the crew work the sheets, take the capstan and rest under reduced motion; a passing coaster carries a watch only inside the near camera band; `inspect().ship.crew` `{lod, count, activities}`, also per `traffic` entry | `packages/ships/src/crew*.ts`, `figure.ts`, `gait.ts`, `wardrobe.ts`, `assets/blender/crew/`, `apps/ocean-lab/src/inspect.ts` |
| Compass, current tack, on-screen helm, Help, interface scale, keyboard modals, chart place names (ui, app) | [hud](journeys/hud.md) | `journeys -g 'compass\|helm controls\|drop anchor at Cala\|layout\|keyboard\|wind: autopilot\|wind: cosmetic'`; `capture -g 'navigation HUD'` at 1280×720, 1920×1080, 390×844: `hud-tack` text, every chart place name painted ≥ 6 px apart in Fit region and zoomed in, Fit region restores positions | `apps/ocean-lab/src/LabHud.vue`, `HelmControls.vue`, `packages/ui/src/CompassRose.vue` |
| Waypoints from the 3D view, minimap and chart; chart pan/zoom (ui, app) | [waypoints](journeys/waypoints.md) | real clicks on sea, minimap and chart map to the right world point; ships and islands reject the ray; pan/zoom keeps the mapping; autopilot closes distance | `apps/ocean-lab/src/waterInput.ts` (`bindWaterInput`), `ChartPanel.vue`, `packages/ui/src/chart.ts` |
| Pinch and wheel zoom on the sea view, chart and minimap (ui, app) | [waypoints](journeys/waypoints.md#pinch-and-wheel-zoom) | `journeys journeys-pinch` (7 tests, including fish-symbol and anchorage taps and 5× deck zoom by pinch and wheel): on a phone, a two-finger pinch halves and restores the camera radius without orbiting, page zoom or a waypoint pick, and a one-finger drag still orbits; chart and minimap pinch scale and pan about the moving midpoint without a pick; desktop ctrl+wheel zooms the chart about the cursor; `unit.sh pointerGesture chart.test cameraRig` | `packages/ui/src/pointerGesture.ts`, `ChartCanvas.vue`, `chartView.ts`, `apps/ocean-lab/src/waterInput.ts`, `cameraRig.ts` |
| Mediterranean game camera: turns with the ship only under the manual helm at sailing distance (app) | [waypoints](journeys/waypoints.md#the-mediterranean-game) | `run.sh journeys journeys-camera` (1 test): a minimap waypoint turn and a zoomed-out (5 wheel notches) manual turn keep the camera yaw within 2°, a close manual turn on D turns it with the ship. The game has no `__aosLab`, so the spec imports the page's own `/src/cameraRig.ts` URL and wraps `update` (dev server only); `unit.sh cameraRig` | `apps/ocean-lab/src/cameraRig.ts` (`cameraFollowsHeading`, `OVERVIEW_DISTANCE_M`), `atlas/sailing.ts` |
| The view from the captain's eyes: V, the eye button, free look, glass, back again (app, ships) | spec only | `run.sh journeys journeys-camera -g 'captain'` (1 test): the button and V switch it on a wide screen and a phone, a drag looks up, the outside view comes back as it was, and at a berth there is no button; `unit.sh captainView crewView waterInput helmKeyboard`. Look at it with a capture shot and a press of `v` | `apps/ocean-lab/src/captainView.ts`, `cameraRig.ts`, `packages/ships/src/crewView.ts` (`helmEye`), `figure.ts` |
| Mediterranean ports: dock, Venice on foot, tavern rumour, quay market, set course, start solo in another port (app) | spec only | `run.sh journeys journeys-atlas -g 'visit the visible town'` (1 test: "Dock at Venice", Menu quality and mute, "Venice on foot", the coat, the tavern rumour, Undock; atlas **Market prices** at Athens reads "Prices only · trade at the quay" with no Buy button; at Venice the trade desk selects Grain, sets 5 on the order slip and buys at the quoted total, then sells all 5; "Set course" gives the course line (test id `course`); the card at Constantinople names the Hagia Sophia and "Start solo here" puts the ship where **Dock at Istanbul** is offered) | `apps/ocean-lab/src/atlas/ShoreVisit.vue`, `TownVisit.vue`, `PortMarket.vue`, `markets.ts`, `harbour.ts`, `WorldAtlas.vue` |
| Lights and landmarks: chart marks, card, course and pin, name at sea | spec only | `run.sh journeys journeys-atlas -g 'lighthouse'` opens the Fanale of Livorno from its mark, reads its story, sets a course that ends off it, pins it and finds its name over the sea view. `unit.sh sights pointsOfInterest` checks placement and that every approach is reachable | `apps/ocean-lab/src/atlas/sights.ts`, `pointsOfInterest.ts`, `portNameplates.ts` |
| Port names and quay controls at Sète | spec only | `run.sh journeys journeys-atlas -g 'port names'` checks the night nameplate, HUD and chart visibility, Dock and Row clear. There is no fishing prompt at the quay. | `apps/ocean-lab/src/atlas/portNameplates.ts`, `atlas/MediterraneanGame.vue` |
| Trade desk: ledger ranked by trade leads, order slip, other-port compare, Find ports finder | spec only | `run.sh journeys journeys-products` selects Grain, compares Sète by name on the order slip ("Sells at Sète for about", "Profit per trip"), then in **Find ports** checks all 25 products, nearest-first ports, the importer filter, availability and quoted prices; **Compare** returns Marghera to the slip; on a phone a row opens the order sheet, paging and Show Marghera on chart. `unit.sh tradeDesk tradeLeads leads` covers ranking, wording, slip arithmetic, the online lead book (mocked `GET /markets/{port}/leads`) and solo leads. For the solo lead cost, time `soloLeadBook` in the browser at a major port (`GAME=1 lab-eval.sh` importing `/src/atlas/tradeLeads.ts`). | `apps/ocean-lab/src/atlas/PortMarket.vue`, `TradeLedger.vue`, `OrderSlip.vue`, `tradeDesk.ts`, `tradeLeads.ts`, `leads.ts`, `ProductFinder.vue`, `portSearch.ts`, `WorldAtlas.vue` |
| Outpost provisions: dock at a fort, tower, light or monastery, sell food, chart badge and name caption, solo and signed in (app, backend) | spec only | `run.sh journeys journeys-outposts` (2 tests: a loaded brig 500 m off Fort Sant'Andrea sets a course from its chart mark, docks with `quick-outpost`, sells the grain that fits, sees the store read **Full** and the purse rise by the quoted total, undocks, reloads and finds both; the same sale by touch at 390 × 844). Signed in, with a lost reply: `make journeys-online E2E_ARGS='online-outposts.spec.ts'`. Pictures go to `lab-captures/outposts/`. `unit.sh outposts outpostStores helmActions sights` covers the rules, the balance table of [economy.md](../../../docs/economy.md#outpost-provisions), PHP parity (`UPDATE_PARITY=1` rewrites `outpost-parity.json`), solo refusals and the visit log. Server: `phpunit tests/Functional/OutpostTest.php tests/Unit/Market/OutpostParityTest.php` (replay after a rejoin, two captains racing for the last room, refusals, consumption, guests, migration down and up). | `apps/ocean-lab/src/atlas/outposts.ts`, `outpostStores.ts`, `OutpostVisit.vue`, `NeedsBadge.vue`, `helmActions.ts`, `backend/src/Market/Outpost*.php` |
| Chart pins: pin a town, open water or a good from the market; marks, notes, the Pins list, clusters; per captain online | spec only | `run.sh journeys journeys-pins` (1 test: **Pin Venice** beside the name, mark and note, a good's icon, one-shot **Place pin** with the foot on the tapped water and no waypoint, **P** pins the chosen place or the centre, Remove and Undo, the trade desk's small pin buttons (tooltip, buyer left as chosen, receipt **Show on chart** and **Undo**, the ledger's pinned mark, the port itself, **Other port…** and its "Pinned for" choices), the same button in **Find ports**, the Pins list, a ringed cluster at Fit that zooms apart, reload, phone widths). `unit.sh chartPins captainPin` covers tidying, one pin per good per town, the limit, the solo and online books (mocked fetch) and layout. Signed in: `make journeys-online E2E_ARGS='-g "chart pins"'` (two captains of one account in two tabs: the PUT carries the tab's captain header, the other captain's chart stays empty, nothing in localStorage, the pin survives a reload). PHPUnit `--filter ChartPins`. | `apps/ocean-lab/src/atlas/chartPins.ts`, `ChartPins.vue`, `PinEditor.vue`, `PinIcon.vue`, `WorldAtlas.vue`, `ProductFinder.vue`, `shared/data/world/chart-pins.json`, `backend/src/Chart/ChartPins.php`, docs/chart-pins.md |
| Solo market book, the 3D town preview, hails that bring prices, food shortages on the chart | spec only | `GAME=1 lab-eval.sh 'quality=low' "$(cat $S/evals/market-book.js)"` opens the book with **B** (four ports to begin with), docks at Venice, finds its news now "seen in port", reads its prices, follows **Show on chart** and opens **See it in 3D**; `run.sh journeys journeys-factions` (**Hail for news**, the price card, hostile crews give none), `journeys-famine` (the directory's **Food shortages** list and the report on the place card); `unit.sh soloBook bookTable hailNews marketBook bound` | `apps/ocean-lab/src/atlas/soloBook.ts`, `marketKnowledge.ts`, `MarketBookDialog.vue`, `hailNews.ts`, `ShipsNearby.vue` |
| Captain's log, goals, discoveries, ranks; officers; stories with choices; ship ornaments (app, backend) | [captain](journeys/captain.md) | `run.sh journeys journeys-log` (2 tests, desktop and phone); `evals/captain-company.js` plays a story, signs on an officer and hangs an ornament; `make journeys-online E2E_ARGS="-g 'register, confirm'"` decides a story whose answer is lost; `unit.sh logRules captainLog companyRules company.test storyRules useStories turnOut`; PHPUnit log, company and story tests with parity | `apps/ocean-lab/src/atlas/captainLog/`, `company/`, `story/`, `shared/data/captain/`, `backend/src/Log/`, `Company/`, `Story/` |
| Commissions: the board on the quay, a paper in hand on the tracker and the chart, the decision, pay, titles and traits, the badge others see (app, net-sync, backend) | [captain](journeys/captain.md) | `run.sh journeys journeys-commissions` (3 tests: a first commission on desktop and phone, and the news of a crisis beside it on a phone held sideways); signed in, with a lost reply: `make journeys-online E2E_ARGS='online-commissions.spec.ts'`; `unit.sh callingRules calling.test`; PHPUnit `--filter Calling` (retry, reconnect, three tabs at once, wrong port, migration, query guard) | `apps/ocean-lab/src/atlas/calling/`, `captainLog/pursuit.ts`, `backend/src/Calling/`, `shared/data/captain/callings/`, `tools/economy/commission-seaways.mjs` |
| Town crises: one town in trouble for every captain, sales that count, the dressed quay (app, backend) | [captain](journeys/captain.md#a-town-in-trouble) | `evals/town-crisis.js` moves the clock through three stages and reads ribbon, chart mark, slip and board; `unit.sh crisisRules crisisWords fleetStanding`; PHPUnit `CrisisTest`, `Unit/Crisis/ScheduleTest` | `apps/ocean-lab/src/atlas/crisis/`, `shared/data/economy/crises.json`, `backend/src/Crisis/`, docs/town-crises.md |
| Gunnery practice, the Kraken, battle deck, duels and pirate tolls (app, backend) | [battles](journeys/battles.md) | `run.sh journeys journeys-gunnery journeys-battle journeys-kraken journeys-hunt` (9 tests, the last a solo hunt with a prize); online hunts (two Kraken always at sea) and duels only through `tools/kraken/local.sh` and `tools/duel/local.sh` | `apps/ocean-lab/src/atlas/gunnery/`, `kraken/`, `soloKraken/`, `duel/`, `onlineKraken/` |
| One-tap orders (**E**), first-voyage hints, announcements, captain's plate, target frame, shared look | [hud](journeys/hud.md#mediterranean-instruments) | `unit.sh helmActions useSeaFlow firstVoyage announcements`; `journeys-instruments` and `journeys-mobile` press the orders (`quick-<kind>`: dock, market, outpost, moor, fish, net, recover, course) | `apps/ocean-lab/src/atlas/helmActions.ts`, `useSeaFlow.ts`, `firstVoyage.ts`, `SeaBanner.vue`, `CaptainPlate.vue`, `TargetFrame.vue`, `packages/ui/src/theme.css`, `UiIcon.vue`, `ActionSlot.vue`, docs/navigation-and-hud.md |
| Phone: a full trading call from the helm, route overview, town shortcuts; the town stays in view ashore | spec only | `run.sh journeys journeys-mobile` (3 tests; market news sits behind **News**). The view of the town ashore: `VIEWPORT=390x844` stills by eye | `apps/ocean-lab/src/atlas/ShoreVisit.vue`, `TownVisit.vue`, `MobileTools.vue` |
| Towns on foot: painted fronts, residents, shop keepers, walk from quay to market (app port) | spec only | `run.sh journeys journeys-districts` (5 towns: Venice, Genoa, Dubrovnik, Haifa, Palermo; the keeper is named and greets differently the second time); `unit.sh port/ visitScene facadePaint facadeMaterial` | `apps/ocean-lab/src/port/visitScene.ts`, `port/district.ts`, `apps/ocean-lab/src/atlas/facadePaint.ts` |
| Towns, coast and town life seen from the sea | [visual-review](journeys/visual-review.md) | the game's town and land shots; `unit.sh townLife townAtSea townShade coastalLand coastline steepCover` | `apps/ocean-lab/src/atlas/townLife.ts`, `coastline.ts`, `steepCover.ts`, `coastalMaterial.ts`, docs/mediterranean.md |
| Engraved chart: worker drawing, inset, pan and zoom easing, late loading | spec only | `run.sh journeys journeys-navigation journeys-pins`; `unit.sh chartEngraving chartInset chartMotion chartSheet useLateChart` | `apps/ocean-lab/src/atlas/chartEngraving.ts`, `chartMotion.ts`, `chartSheet.ts`, `useLateChart.ts`, docs/chart-performance.md |
| Sea and sky finish: sheltered water, one light on white water, film grade, lightning, water at the hull | [visual-review](journeys/visual-review.md) | the sea shots at Low, Medium and High; `unit.sh stillWater whiteLight filmGrade lightning shipLight hullWater seaTone` | the files of those names in `packages/ocean/src/`, docs/sea-rendering.md |
| Hull carvings, liveries and lamps (ships) | [captain](journeys/captain.md#a-story-an-officer-and-an-ornament), [visual-review](journeys/visual-review.md) | `dress=` stills by eye; `unit.sh carving livery shipLamps` | `packages/ships/src/carving.ts`, `livery.ts`, `shipLamps.ts`, `apps/ocean-lab/src/atlas/livery.ts` |
| Sound of the game: town voices, bells, dogs and crickets by hour and month, whales breathing, wind and creaks from the drawn ship, coins and crates | [sound](journeys/sound.md) | `unit.sh shoreLife audioAssets packages/audio`; the game's `inspect()` has no audio, so the mix is judged by ear | `packages/audio/src/shoreLife.ts`, `levels.ts`, `apps/ocean-lab/src/atlas/seaSound.ts`, `tradeSound.ts`, docs/navigation-and-hud.md#what-the-captain-hears |
| Camera and helm response: easing, drag, motion at any refresh rate | [waypoints](journeys/waypoints.md#the-mediterranean-game) | `unit.sh cameraDirector orbitFeel helmFeel smoothMotion cameraRig`; `journeys-camera` | `apps/ocean-lab/src/cameraDirector.ts`, `orbitFeel.ts`, `apps/ocean-lab/src/atlas/helmFeel.ts` |
| Loading order, download budget, automatic graphics and frame pacing | unit tests | `unit.sh later useLateChart useVeil assetLoading slices graphics resolution`; after `npm run build`, `node ../tools/repo/check-download.mjs apps/ocean-lab/dist` from `frontend/`. Frame times: [real hardware](journeys/profile-real-hardware.md) only | `apps/ocean-lab/src/atlas/later.ts`, `useVeil.ts`, `graphics.ts`, `resolution.ts`, docs/client.md#loading |
| Trailing a net or lines on a phone; animals drawn at a helm sighting | [wildlife](journeys/wildlife.md) | `run.sh journeys journeys-trolling` (2 tests: a cast survives the minimised helm and hauls 3 crates; a net passes feeding tuna), `journeys-wildlife` (3: striped dolphin, blue shark, sperm whale) | `apps/ocean-lab/src/atlas/fishing.ts`, `medWildlife.ts` |
| Square inventory and transfers | spec only | `run.sh journeys journeys-inventory` checks inventory at sea, a second page of stacks, depositing 3 sacks, withdrawing 2 and a reload on a phone. Expect 69 grain aboard at 1.86 silver per sack. The town's entrepôt opens the market window on its **Entrepôt** tab; a second test gives cargo no recorded cost: the hold says "no purchase recorded" and the trade desk "Cost unknown"; a third opens a damaged solo save: a band names what was lost, **Got it** closes it for good and the original stays under `.damaged-1`. `unit.sh soloSaves soloMend soloDamage` covers [solo saves](../../../docs/client.md#solo-saves). | `apps/ocean-lab/src/atlas/SeaInventory.vue`, `atlas/CargoInventory.vue`, `apps/ocean-lab/src/CargoSlots.vue` |
| Shipyard and faction signals | spec only | `run.sh journeys journeys-shipyard journeys-factions` checks sweeps, light canvas and a pair of 4-pounders, with 96.00 silver left after reload. Factions (3 tests): a pirate report and its reward survive a reload, **Demand tribute** reverses both crews' answers, a raider challenges at the helm. | `apps/ocean-lab/src/atlas/PortShipyard.vue`, `atlas/shipyard.ts`, `atlas/factions.ts`, `atlas/ShipsNearby.vue` |
| Port plans, captain figures and walking | unit tests | `unit.sh port/district port/appearance port/gait` checks the generated waterfront, saved appearance and motion. For a visual check, visit two towns and inspect a clean-shaven face and a walking resident at the quay. | `apps/ocean-lab/src/port/district.ts`, `port/gait.ts`, `port/appearance.ts`, `shared/data/captain/districts.json` |
| Channel steering, oars and hull contact | unit tests | `unit.sh atlas/harbour atlas/shipContacts` checks rowing away from shore, hull clearance and live ships at a crowded berth. Run `make backend-check` for the Sète and Marghera passage replays and server contact tests. | `apps/ocean-lab/src/atlas/shipContacts.ts`, `backend/tests/Unit/Movement/HarbourPilotTest.php`, `VoyagePilotTest.php`, `ShipContactTest.php` |
| Mediterranean fishing grounds and open-sea wildlife: zones at every chart scale, hove-to on an offshore shoal in a live tuna boil, anchoring on an offshore bank over reef schools, trolling lanes under way, tuna schools on the spots, anchored daily-ground haul (app, wildlife-view) | spec only | `run.sh journeys journeys-atlas` (8 tests including 5 for fishing. The fishing tests shift `Date.now()` and the `maestrale.mediterranean.solo.v1` save with `page.addInitScript`; test ids `active-ground`, `quick-fish`; "Cast nets" → "Nets soaking", "Trail lines" → "Lines trailing"); `run.sh journeys journeys-navigation -g 'daily fishing ground'` (at the Sète reef, Anchor, Cast nets, "Haul 4 crates", check "4 crates · 100 kg" in Cargo and weigh anchor); `-g 'night lamp'` sells a night catch at Venice after a reload, `-g 'fishing boat'` follows a Venetian boat out and back. `GAME=1 lab-eval.sh` reads `inspect().activeGround`, `groundFish`, `wildlife`, `sightings`; `unit.sh medWildlife atlas/fishing` | `apps/ocean-lab/src/atlas/fishing.ts`, `fishingChart.ts`, `medWildlife.ts`, `sailing.ts`, `shared/data/world/mediterranean/fishing-grounds.json`, `backend/src/Movement/MovementData.php` (online bank and lane checks) |
| Mediterranean "Row clear of shore" from a stalled brig (app) | spec only | `run.sh journeys journeys-navigation -g 'row clear'` (1 test: the button rows the brig into open water with the sails furled) | `apps/ocean-lab/src/atlas/recovery.ts`, `sailing.ts` |
| Approach land, shoal warning, footprint grounding, refloat hysteresis (world, sailing-model) | [approach-land](journeys/approach-land.md) | `journeys -g 'approach land'` (2 tests; the opening passage is in the harbours row): "Shoal water ahead" before grounding; centre and bow never over elevation > -draft; first scrape to grounding < 10 s; aground at 0 kn with "Aground" text; refloats after turning 160° with exactly one warning change (no aground/afloat flicker) | `packages/world` (`elevationAt`, tiles `shared/data/world/lab-region/`), `packages/sailing-model/src/contact.ts` |
| Hull support (tripod/waterplane), footprint clearance, shallow-water slowdown and squat, ship–ship contact, NPC laden handling (ocean, sailing-model) | [hull-contact](journeys/hull-contact.md) | `journeys -g 'shallow water\|traffic contact\|traffic uses'`; squat by `lab-eval` (0.18 m at 6 kn over 4.6 m, 0.009 m deep); `capture -g 'ship physics comparison\|loaded waterlines'` sheets and `load-trials.json` | `packages/sailing-model/src/contact.ts` (`shallowest`, `squatAt`, `terrainContact`), `packages/ocean/src/buoyancy.ts`, `dispersion.ts`, docs/ship-physics.md §9 |
| Cargo load and laden waterlines: draft, heave, speed, turning (sailing-model, ocean) | [cargo-load](journeys/cargo-load.md), [hull-contact](journeys/hull-contact.md) | laden vs empty from the same start: draft +0.5 m, mean heave > 0.5 m lower, < 97 % speed, < 95 % turn; `diag-load` slider; every hull empty vs laden on the `loaded waterlines` sheet | `packages/sailing-model/src/model.ts`, `packages/ocean/src/buoyancy.ts` |
| NPC traffic (app, ships) | [traffic](journeys/traffic.md) | 4 vessels, each deeper than its own draft and never grounded over 180 stepped seconds; drawn within 6 km only; each moves > 100 m | `apps/ocean-lab/src/traffic.ts` |
| Sail and flag cloth (ships) | [cloth](journeys/cloth.md) | `inspect().ship.cloth`: full sail drawn and pressed, furled gathered, flag streams in wind and hangs lower in light air (it reads the same assisted apparent wind as the sails); `unit.sh cloth.test` | `packages/ships/src/cloth.ts`, `index.ts` (`updateRig`) |
| Reduced motion: camera, particles, cloth (app, ocean, ships) | [reduced-motion](journeys/reduced-motion.md) | OS preference, URL override and diagnostics toggle reach the rig and HUD; rain and spray off; player and NPC cyclic cloth morphs stop; camera heave follow < 50 % of normal (Vitest `cameraRig.test.ts`) | `apps/ocean-lab/src/cameraRig.ts`, `packages/ocean/src/particles.ts`, `packages/ships/src/cloth.ts` |
| Quality presets keep motion identical (all) | [quality-determinism](journeys/quality-determinism.md) | same pose after the same stepped time under low / high→medium / medium→high; render width differs | `apps/ocean-lab/src/lab.ts` (`applyQuality`) |
| Gusts (cosmetic default, `gusts=gameplay`, `setGustOverride`), auto-tack (dwell, hazard override, unreachable), irons recovery, gale cue, current tack (sailing-model, app) | [wind-sailing](journeys/wind-sailing.md) | `journeys journeys-wind -g 'tacks\|recovers\|gusts'`: "Port tack · Auto-tacking", upwind arrival with ≥ 1 tack and no grounding, helm key cancels, "Waypoint unreachable", no way in irons then "Close-hauled" past 37°, cosmetic gusts change no speed and gameplay gusts do; gale cue reads the mean in cosmetic mode and the gusted wind (11.5–12.5 m/s hysteresis) in gameplay; `unit.sh tackPlanner windCues gusts model.test` for dwell, hazard override, escape, cue and tack hysteresis | `apps/ocean-lab/src/autopilot.ts` (`TackPlanner`), `windCues.ts`, `lab.ts`, `packages/sailing-model/src/gusts.ts`, docs/wind-physics.md |
| Wind on the water per preset, wind-lines assist (wind trails), reduced motion (ocean, app) | [wind-visuals](journeys/wind-visuals.md) | `inspect().effects` per preset (low: no rain, bow spray only); `journeys -g 'wind lines'` (opt-in from Help since 2026-12-13: off unless `aos.windLinesDismissed` is `0`; dismissal survives reload, static under reduced motion); `webgl-probe.sh windAssist` (one trail draw after the water, perspective width, sail occlusion, gust advection, still under reduced motion); `capture -g 'far-zoom wind lines'` (trails visible at far, medium and close zoom); `unit.sh windVisuals` (budgets, windrows only on High, Beaufort-6 spume, frozen drift under reduced motion) | `packages/ocean/src/windVisuals.ts`, `windAssist.ts`, `particles.ts`, `apps/ocean-lab/src/state.ts` |
| Weather and time of day controls (ocean) | [weather-time](journeys/weather-time.md) | diagnostics controls change state; night darker than noon; storm image differs from calm; `journeys -g 'day cycle follows'`: without `hour` the hour advances with simulation time and crosses midnight (`diag-cycle`) | `packages/ocean/src/sky.ts`, `apps/ocean-lab/src/state.ts` (`dayCycle`) |
| Weather cycle: 18-minute forecast on sailing time, resume after reload, hold and rejoin, manual override (app, ocean) | [weather-transition](journeys/weather-transition.md#weather-cycle) | `journeys journeys-weather` (2 tests): breeze 244°/13 kn veers after `step(24)`, a reload mid-front resumes the blend, gale with rain at 165 s, calm at 360 s; `diag-weather-cycle` on by default, survives a `diag-hour` change, unchecking holds the blend, a wind or `setEnvironment({sea})` change unchecks it; `unit.sh weatherCycle` | `apps/ocean-lab/src/weatherCycle.ts`, `lab.ts`, `shared/data/ocean/lab-weather.json` |
| Observed sky and drifting clouds: MET Norway cloud cover and rain eased in, deck drifting with the wind aloft (backend, net-sync, ocean) | spec only | `lab-eval.sh` with `c.setEnvironment({cloud: 0…1, rainMm})` then `inspect().weather` (`cloudCover`, `overcast`, `precipitation`); stills at `paused=1&sails=furled` before and after `c.step(30)` show the deck moving downwind; `unit.sh weather.test cloudDrift skyCharacter lightning sky.test net-sync`; PHPUnit `--filter 'MovementWind\|PlanWindSky'` | `packages/ocean/src/weather.ts` (`observedSky`), `cloudDrift.ts`, `skyCharacter.ts`, `cloudLayer.ts`, `skyBake.ts`, `skyShader.ts`, `skyPalette.ts`, `sky.ts`, `shared/data/ocean/sky.json`, `backend/src/Movement/MovementWind.php`, docs/weather-service.md#sky-on-the-client |
| Cloud shadows on the sea and the hills; quiet sheltered water with torn whitecaps (ocean, app) | spec only | [visual review](journeys/visual-review.md) of `venice-overview-far`, `dubrovnik-approach`, `hills`, `headland`, `sea-breeze-far`, `sea-storm`, `sea-night` (no shadows in storm or at night); `lab-eval.sh` stills at `paused=1&t=100&sea=breeze&windFrom=315&windKn=13&sails=full&zoom=0.72&orbit=10&hour=14&heading=250&quality=high&hud=0` after `c.step(10)` and `c.step(150)` show a shadow drifting up to the ship and opening round it (by eye); close ship views keep their sun glitter; `unit.sh cloudShadow seaLook cloudDrift` (geometry against the drift, strength per preset, clear water round the ship, lookups per preset, sea room) | `packages/ocean/src/cloudShadow.ts`, `landCloudShadow.ts`, `seaLook.ts` (`seaRoom`), `waterShader.ts`, `skyBake.ts`, `apps/ocean-lab/src/atlas/coastalMaterial.ts`, `shared/data/ocean/cloud-shadow.json`, `sea-look.json`, docs/sea-rendering.md |
| Weather transitions, rain, storm (ocean) | [weather-transition](journeys/weather-transition.md) | `inspect().weather` blends over 14 s of lab time; interrupted blend starts from the mix; storm at 35 kn: Hs 6.54 m (from the wind), preset visibility, rain on; paused change is immediate; Medium water draws on every frame with one program through calm, storm, dusk and night | `packages/ocean/src/weather.ts` (`MarineClimate`), `shared/data/ocean/weather.json` |
| Shader/CPU wave agreement, waves pass (crossing seas, foam, crest light, storm haze), sampler cost, context restore (ocean) | [wave-agreement](journeys/wave-agreement.md), [context-loss](journeys/context-loss.md) | `$S/webgl-probe.sh`: 600 samples agree in deep and shoaling water (< 4 mm) and around a hull far from the origin, multi-day clock folded, grid centred on the hull (≤ 1 mm); lose/restore context gives byte-identical pixels; `webgl-probe.sh benchmarkSampler` µs per `heightAt` call (relative only); storm clip by `media.sh` | `packages/ocean/src/waves.ts`, `dispersion.ts`, `packages/ocean/tests/webgl.js` |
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
| Small things to come upon at sea: wreckage, mist at first light, a lit wake (app) | [wildlife](journeys/wildlife.md#things-to-come-upon) | `GAME=1 lab-eval.sh` at four fixed instants reads `inspect().finds` (`mist`, `sparkle`, `wreckage`); `unit.sh seaFinds` | `apps/ocean-lab/src/atlas/seaFinds.ts`, `wreckage.ts`, `fogBanks.ts`, `nightWake.ts` |
| Island trading and fishing by hand; contracts and combat by unit test only | [manual checks](journeys/trade-fishing.md) | `unit.sh trade-lab trade.test contractCourse voyageSave` | `packages/trade-lab/src`, `apps/ocean-lab/src/trade.ts` |
| Ashore: inventory stacks across ports, Velastra on foot, wardrobe, Torre Grigia night tavern (app port, trade-lab) | spec only | `run.sh journeys journeys-port` (4 tests; `-g 'inventory: split'` alone); `unit.sh port/ inventory.test portrait ashore` | `apps/ocean-lab/src/port/` (`CaptainEditor.vue`, `PortVisit.vue`), `InventoryDialog.vue`, `packages/trade-lab/src/inventory.ts`, `e2e/support/port.ts` |
| Quay preview hull: `hull=` moors that model at Velastra, fleet and save unchanged (app port) | spec only | `run.sh journeys journeys-quay` (1 test); `unit.sh voyageSave` | `apps/ocean-lab/src/testParams.ts` (`hull`), `lab.ts`, `state.ts` (`ship.visualHullId`), `port/PortVisit.vue` |
| Scenery: island and cloud detail per preset, horizon broken only by charted land, sunset cloud over the sun (ocean, world) | spec only | `run.sh journeys journeys-scenery` (3 tests; reads `scripts/evals/scenery-quality.js`, so keep that file's name); `unit.sh sky.test scenery.test quality.test` | `packages/ocean/src/sky.ts`, `packages/world/src/terrain.ts` |
| Backend stack: Compose startup, migrations and `backend-check` on override ports, accounts (backend) | [backend-movement](journeys/backend-movement.md#own-stack-with-port-overrides) | `/api/health` `{"status":"ok"}` after `make migrate` (503 before); `make backend-check` (lint, PHPStan, PHPUnit) | `.docker/compose.yaml`, `Makefile`, `backend/src/Controller/Api/HealthController.php` |
| Smaller server answers: unchanged parts left out, tagged reads, quiet sessions (net-sync, backend) | [backend-movement](journeys/backend-movement.md#movement-api-by-curl) | `unit.sh syncParts`; PHPUnit `--filter 'SmallAnswers\|AnswerTag\|SessionHandler'` | `packages/net-sync/src/syncParts.ts`, `backend/src/Movement/SyncParts.php`, docs/movement-sync.md#small-answers |
| Movement sync API: join, intent, sync, leave, stale seq, superseded, lease expiry (backend) | [backend-movement](journeys/backend-movement.md#movement-api-by-curl) | curl steps (200 accepted/stale, 422 `validation_failed`, 422 `scene_unknown`, 409 `lease_expired`, 401 signed out); `node tools/sync/trial.mjs two` (33 checks including the frozen away pose on lease expiry and leave) and `load`; `node --test "tools/sync/*.test.mjs"`; PHPUnit `backend/tests/Unit/Movement/` | `backend/src/Movement/`, `Controller/Api/MovementController.php`, `shared/data/sailing/movement.json`, docs/movement-sync.md |
| Admin weather map | [backend-movement](journeys/backend-movement.md#admin-weather-map) | Inspect station coordinates and missing observations on a clean database | `backend/src/Controller/Admin/WeatherMapController.php` |
| Admin world view: page, map, players, ships with live leases (backend) | [backend-movement](journeys/backend-movement.md#admin-world-view) | signed-in admin: `/admin/world` and the three JSON feeds answer 200, `ships.json` lists the joined captain with its plan; signed out 302 to `/login`; `AdminWorldShipsTest` | `backend/src/Controller/Admin/WorldController.php`, `backend/src/Admin/MovementWorldView.php`, `templates/admin/world.html.twig`, `public/ui/admin-world.js` |
| Account pages and the admin console: password change and reset, sign out on all devices, players, captain limit, suspension, logs (backend) | [accounts-admin](journeys/accounts-admin.md) | `web-tour.sh` (15 checks) against your own stack; PHPUnit `--filter 'AdminTest\|AdminTradeTest\|AccountDashboardTest\|PasswordResetTest\|CaptainsTest'` | `backend/src/Controller/Web/`, `backend/src/Controller/Admin/`, `backend/templates/account/`, `backend/templates/admin/` |
| Shared sea in the game (`?mp=1`): join, intents from the helm, remote ships, badge (app, net-sync) | [backend-movement](journeys/backend-movement.md#shared-sea-in-the-game) | lab recreated with `AOS_API_URL`; `GAME=1 RELOAD=1 $S/lab-eval.sh` signs in then reloads into `mp=1`: `__aosMultiplayer.inspect()` `state` "live", live badge in the compact menu, `remotes` list the `trial.mjs load` captains; `unit.sh multiplayer net-sync`. Pending: a correction bound | `apps/ocean-lab/src/multiplayer/`, `packages/net-sync/`, `apps/ocean-lab/vite.config.ts` (proxy) |
| Online build: front door, register by Mailpit link, sign in, Venice market, refit and a story, captain details, account sound settings, harbour closed and recovery, guests (no storage, closed guest play), two captains in two tabs, nameplates, hail and follow a merchant, sleeping guest arrival, a tab left in the background, a lost connection, a changed price, ashore together, upwind route resumed (app, net-sync, backend) | [backend-movement](journeys/backend-movement.md#online-build-journeys) | `make journeys-online` with this project's `COMPOSE_PROJECT_NAME`, `LAB_PORT` and an 8600+ port block (29 tests in 6 files, Playwright project `online`: 24 in `online.spec.ts`, plus `journeys-bank`, `journeys-market-book`, `journeys-market-notes`, `online-outposts` and `online-commissions`); `make down` (or `down.sh`) afterwards: the lab stays in online mode until recreated | `e2e/online.spec.ts`, `apps/ocean-lab/src/account/`, `atlas/MediterraneanGame.vue`, `ShipsNearby.vue`, `PortMarket.vue`, `multiplayer/`, `backend/src/Controller/Api/AuthController.php` |
| Offline voyages: a course set online keeps sailing with the tab closed, "While you were away", return past the old six-hour cutoff (net-sync, backend) | [backend-movement](journeys/backend-movement.md#offline-voyage-journey-mp1) | host Playwright with `AOS_E2E_ONLINE=1` (2 tests; skipped inside `run.sh journeys`; needs host Node and `docker compose` for its SQL row) | `e2e/journeys-offline.spec.ts`, `apps/ocean-lab/src/atlas/sailing.ts`, `backend/src/Movement/` |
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

**A failure on a busy machine:** look it up in [slow journeys](journeys/slow-journeys.md) and rerun it alone on a
quiet host before calling it a regression. Known there: some tests of `journeys.spec.ts`, `-log`, `-kraken`,
`-battle`, `-atlas`, `-products`, `-pins`, `-districts`, `-famine` and the online suite.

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
enabled; `audio` is what the sound engine plays now (`running`, `muted`, `layers`, `marketLevel`, `gullRate`, `gullCalls`, `gullRecordings`, `breaths`, `boil`, `combatMusic`); `ship` also has `smouldering` and `visible`; `wake` counts the player's live wake samples; `traffic` lists each NPC's position, speed,
grounding, depth, visibility, LOD, cloth and crew; `economy` is the lab trade authority's snapshot (wallet, hold, docked, dock refusal, market rows, fishing ground, bout, cast progress, cooldown, last message, save key); `wildlife` has the mode, the scheduled `events`
near the ship (a fishing-cue species only on its ground during its bout), the renderer's counts (`animals`, `samplesUsed`, `sampleBudget`, `drawCalls`, `bursts`,
`spouts`, `impostors`, `close`, `activeMeshes`, `culled`, `assets`, `assetErrors`), `boils`: each tuna boil drawn now as `{x, y, z, radiusM, strength, fish, birds, plunging, groundId}`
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
  "Row" (the Row button's visible text follows the phase on a wide screen and stays "Row" on a phone). Test ids `hud-speed`, `hud-tack`,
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
  `lab-weather.json`, separate from regional Mediterranean wind). The journeys read
  `transitionSec` and the preset visibility from the file. Two things are written into the specs and need changing
  with them: the wave heights at 4 and 35 kn (`journeys-sea`, from the wind table in `weather.ts`) and the winds of
  `lab-weather.json` (`journeys-weather`). So does the blend shape (smoothstep over one duration).
- Visual randomness (spray, clouds) must be seeded from simulation time, or captures stop being
  reproducible.
- Long-running visual state must survive `control.step()` (it advances simulation without frames).

## Pitfalls

- **Do not edit lab source while a suite runs.** Vite hot-reloads the page; the running test fails
  with "Execution context was destroyed" or "Cannot read properties of undefined (reading
  'control')". That is the edit, not the app: rerun. Spec, recipe and script edits are safe.
- **The machine is shared.** With other labs running, SwiftShader is several times slower. Run a
  single spec or `-g` while iterating. A timeout on a loaded machine is not an app bug until it
  reproduces on a quiet one.
- **Node ESM cannot import the packages' JSON** (`import x from '*.json'` needs an import
  attribute), so a spec that needs package code with JSON either reads the JSON with `fs`
  (`journeys-sea.spec.ts` does this for `weather.json`) or imports the module **in the page** from
  the Vite dev server (the wave-agreement journey).
- **One Playwright run per checkout at a time.** Playwright wipes `frontend/test-results/` at start,
  so a second run in the same checkout deletes the first one's trace files ("ENOENT …
  .playwright-artifacts-0/traces"). Raw `make lab-wait` is such a run; `doctor.sh` and `lab-up.sh` keep
  their health test's output inside the container (`lab_wait` in `env.sh`), and `lab-eval.sh` and
  `media.sh` use no test runner, so those four are safe during a suite. Separate worktrees are
  independent. Two Compose projects on **one** checkout share the directory: pass
  `--output=/tmp/<name> --reporter=list` to `run.sh`.
- **Vitest timeouts under heavy load** ("Test timed out in 5000ms", seen from load 60) are not
  assertion failures: rerun only the failing files with a longer limit,
  `$S/unit.sh --testTimeout=60000 <file>`, and report both runs. The gate itself (`npm run check`) keeps
  Vitest's 5 s default.
- **Heavy shared load (35–60 on 8 CPUs).** `run.sh`, `lab-eval.sh`, `media.sh`, `webgl-probe.sh` and
  `doctor.sh` print the load first and say when it is above 3 per CPU. Then run one SwiftShader job at
  a time from your checkout (in parallel they slow each other more than they save), start anything
  longer than a minute in the background with its output in a log, and raise `PROBE_TIMEOUT` for the
  probes (windAssist needed more than 240 s at load 25).
- **Killing a script does not stop its Docker runner.** The runner keeps rendering, detached, and
  whatever came after it (ffmpeg, a report) never runs. `media.sh` handles this itself; for a killed
  suite, probe or eval, `down.sh --runs` removes the orphan. A clip that was cut off keeps its frames:
  finish it with `RESUME=1` or `media.sh <name> --encode`, never by starting over.
- **Stale dev server after a large merge.** A merge or branch switch that renames or adds
  exports can leave Vite serving an old module: the page, `doctor.sh` or every journey fails with
  "The requested module '…' does not provide an export named '…'" although the code is right.
  `$S/lab-up.sh --recreate` (not `make lab-lan`, which also opens the lab to the LAN), then `doctor.sh`.
  If `doctor.sh` says `node_modules` is stale, plain `lab-up.sh` reinstalls first.
- **Screenshots under heavy load.** At load average 30–50 (several labs plus suites) one Medium or
  High SwiftShader frame can outlast Playwright's 30 s screenshot default ("page.screenshot:
  Timeout 30000ms exceeded" after "fonts loaded"); Low passes. `lab-eval.sh` waits 180 s. Rerun
  on a quieter machine before calling it a bug.
- **Where journeys live:** helm, land, waypoints, chart, HUD, presets, sound and contact in
  `journeys.spec.ts`; traffic, cloth, LOD, cargo, weather blends, wakes, reduced motion, audio
  output and crew in `journeys-sea.spec.ts`; wind sailing and wind lines in `journeys-wind.spec.ts`;
  pinch and wheel zoom in `journeys-pinch.spec.ts`, harbours and rowing in `journeys-harbours.spec.ts`,
  tuna boil, its sound and ground fish in `journeys-boil.spec.ts`, weather in `journeys-weather.spec.ts`,
  port visits in `journeys-port.spec.ts` and `journeys-quay.spec.ts`, horizon and clouds in `journeys-scenery.spec.ts`.
  Mediterranean game: launch smoke in `ocean-lab.spec.ts`; ports ashore, quay market and fishing
  grounds in `journeys-atlas.spec.ts`; chart pins in `journeys-pins.spec.ts`; sky, routes, row clear, anchored and night fishing in
  `journeys-navigation.spec.ts`; phones in `journeys-instruments.spec.ts` and `journeys-mobile.spec.ts`;
  the camera, captain's log, five towns, sightings, trailed nets, gunnery, the practice battle, the Kraken
  and the solo hunt in `journeys-camera`, `-log`, `-districts`, `-wildlife`, `-trolling`, `-gunnery`,
  `-battle`, `-kraken` and `-hunt`; `-standing`, `-outposts`, `-products`, `-inventory`, `-shipyard`, `-factions` and `-famine`
  as named; offline voyages in `journeys-offline.spec.ts` (skips unless
  `AOS_E2E_ONLINE=1`, so `run.sh journeys-full` reports it skipped); the online build in `online.spec.ts`,
  `journeys-bank`, `journeys-market-book`, `journeys-market-notes`, `online-outposts` and `online-commissions`
  (Playwright project `online`, `make journeys-online` only: not in `run.sh` or `all`; CI runs those tagged `@ci` in `online.yml`).
  Before adding a test, `grep -n "^test(" e2e/journeys*.spec.ts` and the capture spec: reuse a
  journey or capture that already exists rather than writing a second one.
  After renaming a control or writing a journey, run `npm --prefix frontend run check:journey-names` (seconds, no browser):
  it names each button, label or test id in `e2e` that the game writes nowhere.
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
