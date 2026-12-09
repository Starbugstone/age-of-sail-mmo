---
name: ocean-lab-verify
description: Prove changes to the Age of Sail ocean laboratory in the running lab, without asking anyone. Use when changing or reviewing ocean, sky, weather, sailing physics, ships, terrain/coast/world, camera, HUD, chart or minimap (frontend/apps/ocean-lab, frontend/packages/*), when comparing the lab with the concept art, or when running several lab worktrees side by side.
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

## Start, check, stop

| Step | Command | Notes |
| --- | --- | --- |
| Start | `$S/lab-up.sh` | Fresh worktree OK: runs `make init` (creates `.docker/.env`), runs `npm ci` in the container when `frontend/node_modules` is missing or older than `package-lock.json` (a merge added a dependency), chooses and binds the port under a host-wide lock, refuses a Windows-reserved `LAB_PORT`, starts the lab detached, waits for `__aosLab.ready`. Prints the URL. |
| Doctor | `$S/doctor.sh` | Exit 0 only if `node_modules` is current, the port is not Windows-reserved, this project's lab container is healthy, mounts **this** checkout, answers HTTP and the 3D scene is ready with no console error. `--quick` skips the browser. |
| Run suites | `$S/run.sh <suite> [playwright args]` | `smoke`, `health`, `journeys`, `capture`, `soak`, `all`. Starts the lab through `lab-up.sh` if needed. `journeys` runs `e2e/journeys*.spec.ts` (`journeys`, `journeys-sea`, `journeys-wind`); narrow with a file name or `-g`. |
| Captures | `$S/captures.sh [-g …]` | Concept-art framings, navigation HUD, ship physics and loaded waterlines; comparison sheets. |
| Browser probes | `$S/webgl-probe.sh [webgl\|windAssist\|benchmarkSampler [/@fs/dir]]` | `@aos/ocean`'s probes in the e2e container: `webgl` (default) shader/CPU wave agreement (deep and shoaling), the hull-centred grid and context restore; `windAssist` the wind-trail draw, gusts, presets, dismissal, reload and still mode; `benchmarkSampler` the CPU sampler's cost per call on the 41-animal fixture, optionally paired with older modules. |
| One-off check | `$S/lab-eval.sh '<query>' '<js>'` | Opens the lab at `/?<query>`, runs `<js>` as an async body with `s` = `__aosLab`, `c` = `control`, prints the JSON it returns; fails on an exception or console error. `SHOT=name` saves `lab-captures/eval/name.png`; `VIEWPORT=WxH`; `REDUCED_MOTION=1`; `DPR=2`; `TABS=2` runs it in two tabs of one browser, `RELOAD=1` then reloads each. Saved bodies in `scripts/evals/` (`"$(cat $S/evals/bow-ride.js)"`). No test runner, so it can run beside a suite. |
| Clip | `$S/media.sh <name> <frames> '<query, paused=1>' ['<setup js>']` | Deterministic frames (one `step(1/30)` and one render each) encoded by the host's ffmpeg as H.264 to `lab-captures/media/<name>.mp4`. |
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
(game), 3307 (db) and 8600–8602 (API, Adminer, Mailpit), above the reserved ranges. If you also
start the backend in a worktree (`make up`), override `GAME_PORT`, `API_PORT` and `DB_PORT` too
(for example 5175, 3308 and 8610: 8603 and up, never 7979–8478).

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
machine. For the other Windows PC on the LAN (ordi-nat) the lab would need a non-loopback bind
(the compose file binds `127.0.0.1` only), an inbound Windows Firewall rule for that port, and the
workstation's LAN IP in the URL. That exposes a dev server on the LAN: the maintainer's decision,
not an agent's. Prefer `make lab-preview` (production build) for anything you measure.

## Feature map

Paths below are relative to `frontend/` unless they start with `shared/` or `docs/`.

| Feature (owner) | Recipe | Proven by | Source anchor |
| --- | --- | --- | --- |
| Boot, URL start params, hook validation (app) | [boot](journeys/boot.md) | `smoke` + `journeys -g boot`: ready, no console error, every param applied, traffic spawned, bad params warn, control throws RangeError | `apps/ocean-lab/src/testParams.ts`, `main.ts` |
| Helm: sails, gather way, turn (sailing-model, app input) | [helm](journeys/helm.md) | real W/D/S keys: "Full sail", speed > 1 kn, heading turns clockwise > 3°, slows when furled | `packages/sailing-model`, `apps/ocean-lab/src/input.ts` |
| Compass, current tack, on-screen helm, Help, interface scale, keyboard modals, chart place names (ui, app) | [hud](journeys/hud.md) | `journeys -g 'compass\|helm controls\|layout\|keyboard\|wind: autopilot\|wind: cosmetic'`; `capture -g 'navigation HUD'` at 1280×720, 1920×1080, 390×844: `hud-tack` text, every chart place name painted ≥ 6 px apart in Fit region and zoomed in, Fit region restores positions | `apps/ocean-lab/src/LabHud.vue`, `HelmControls.vue`, `packages/ui/src/CompassRose.vue` |
| Waypoints from the 3D view, minimap and chart; chart pan/zoom (ui, app) | [waypoints](journeys/waypoints.md) | real clicks on sea, minimap and chart map to the right world point; ships and islands reject the ray; pan/zoom keeps the mapping; autopilot closes distance | `apps/ocean-lab/src/input.ts` (`bindWaterClick`), `ChartPanel.vue`, `packages/ui/src/chart.ts` |
| Planned routes, numbered chart and minimap stops, route HUD and pause/resume (ui, app) | [waypoints](journeys/waypoints.md#plan-and-sail-a-route), [hud](journeys/hud.md) | `journeys journeys-routes`: real Shift-click and touch, edit and cap, land rejection, submerged shoal warning, stepped arrivals, helm/anchor/unreachable pause, HUD at 1280×720 and 390×844; `unit.sh route.test` | `apps/ocean-lab/src/route.ts`, `lab.ts`, `ChartPanel.vue`, `LabHud.vue`, `packages/ui/src/chart.ts` |
| Approach land, shoal warning, footprint grounding, refloat hysteresis (world, sailing-model) | [approach-land](journeys/approach-land.md) | "Shoal water ahead" before grounding; centre and bow never over elevation > -draft; first scrape to grounding < 10 s; aground at 0 kn with "Aground" text; refloats after turning 160° with exactly one warning change (no aground/afloat flicker) | `packages/world` (`elevationAt`, tiles `shared/data/world/lab-region/`), `packages/sailing-model/src/contact.ts` |
| Hull support (tripod/waterplane), footprint clearance, shallow-water slowdown and squat, ship–ship contact, NPC laden handling (ocean, sailing-model) | [hull-contact](journeys/hull-contact.md) | `journeys -g 'shallow water\|traffic contact\|traffic uses'`; squat by `lab-eval` (0.17 m at 6 kn over 4.5 m, 0.009 m deep); `capture -g 'ship physics comparison\|loaded waterlines'` sheets and `load-trials.json` | `packages/sailing-model/src/contact.ts` (`shallowest`, `squatAt`, `terrainContact`), `packages/ocean/src/buoyancy.ts`, `dispersion.ts`, docs/ship-physics.md §9 |
| Cargo load and laden waterlines: draft, heave, speed, turning (sailing-model, ocean) | [cargo-load](journeys/cargo-load.md), [hull-contact](journeys/hull-contact.md) | laden vs empty from the same start: draft +0.5 m, mean heave > 0.5 m lower, < 97 % speed, < 95 % turn; `diag-load` slider; every hull empty vs laden on the `loaded waterlines` sheet | `packages/sailing-model/src/model.ts`, `packages/ocean/src/buoyancy.ts` |
| NPC traffic (app, ships) | [traffic](journeys/traffic.md) | 4 vessels, each deeper than its own draft and never grounded over 180 stepped seconds; drawn within 6 km only; each moves > 100 m | `apps/ocean-lab/src/traffic.ts` |
| Sail and flag cloth (ships) | [cloth](journeys/cloth.md) | `inspect().ship.cloth`: full sail drawn and pressed, furled gathered, flag streams in wind and droops in a calm | `packages/ships/src/cloth.ts`, `index.ts` (`updateRig`) |
| Reduced motion: camera, particles, cloth (app, ocean, ships) | [reduced-motion](journeys/reduced-motion.md) | OS preference, URL override and diagnostics toggle reach the rig and HUD; rain and spray off; player and NPC cyclic cloth morphs stop; camera heave follow < 50 % of normal (Vitest `cameraRig.test.ts`) | `apps/ocean-lab/src/cameraRig.ts`, `packages/ocean/src/particles.ts`, `packages/ships/src/cloth.ts` |
| Quality presets keep motion identical (all) | [quality-determinism](journeys/quality-determinism.md) | same pose after the same stepped time under low / high→medium / medium→high; render width differs | `apps/ocean-lab/src/lab.ts` (`applyQuality`) |
| Gusts (cosmetic default, `gusts=gameplay`, `setGustOverride`), auto-tack (dwell, hazard override, unreachable), irons recovery, gale cue, current tack (sailing-model, app) | [wind-sailing](journeys/wind-sailing.md) | `journeys journeys-wind -g 'tacks\|recovers\|gusts'`: "Port tack · Auto-tacking", upwind arrival with ≥ 1 tack and no grounding, helm key cancels, "Waypoint unreachable", no way in irons then "Close-hauled" past 37°, cosmetic gusts change no speed and gameplay gusts do; gale cue reads the mean in cosmetic mode and the gusted wind (11.5–12.5 m/s hysteresis) in gameplay; `unit.sh tackPlanner windCues gusts model.test` for dwell, hazard override, escape, cue and tack hysteresis | `apps/ocean-lab/src/autopilot.ts` (`TackPlanner`), `windCues.ts`, `lab.ts`, `packages/sailing-model/src/gusts.ts`, docs/wind-physics.md |
| Wind on the water per preset, wind-lines assist (wind trails), reduced motion (ocean, app) | [wind-visuals](journeys/wind-visuals.md) | `inspect().effects` per preset (low: no rain or spray); `journeys -g 'wind lines'` (first voyage, dismissal survives reload, static under reduced motion); `webgl-probe.sh windAssist` (one trail draw after the water, perspective width, sail occlusion, gust advection, still under reduced motion); `capture -g 'far-zoom wind lines'` (trails visible at far, medium and close zoom); `unit.sh windVisuals` (budgets, windrows only on High, Beaufort-6 spume, frozen drift under reduced motion) | `packages/ocean/src/windVisuals.ts`, `windAssist.ts`, `particles.ts`, `apps/ocean-lab/src/state.ts` |
| Weather and time of day controls (ocean) | [weather-time](journeys/weather-time.md) | diagnostics controls change state; night darker than noon; storm image differs from calm | `packages/ocean/src/sky.ts` |
| Weather transitions, rain, storm (ocean) | [weather-transition](journeys/weather-transition.md) | `inspect().weather` blends over 14 s of lab time; interrupted blend starts from the mix; storm: preset Hs and visibility, rain on; paused change is immediate | `packages/ocean/src/weather.ts` (`MarineClimate`), `shared/data/ocean/weather.json` |
| Shader/CPU wave agreement, waves pass (crossing seas, foam, crest light, storm haze), sampler cost, context restore (ocean) | [wave-agreement](journeys/wave-agreement.md), [context-loss](journeys/context-loss.md) | `$S/webgl-probe.sh`: 216 samples agree in deep and shoaling water (< 4 mm), multi-day clock folded, grid follows the hull; lose/restore context gives byte-identical pixels; `webgl-probe.sh benchmarkSampler` µs per `heightAt` call (relative only); storm clip by `media.sh` | `packages/ocean/src/waves.ts`, `dispersion.ts`, `packages/ocean/tests/webgl.js` |
| Wakes persist and fade (ocean) | [wakes](journeys/wakes.md) | `inspect().wake`: samples grow under way, oldest ≤ 24.5 s, bounded; stay after the ship stops; 0 after 25 s more | `packages/ocean/src/wake.ts` |
| Shore foam and shallow colour (ocean, world) | [shore-shallows](journeys/shore-shallows.md) | by eye: `wild-shore` and `close-coastal-approach` comparison sheets | `packages/ocean/src/waterShader.ts`, `shore.ts`, `packages/world` |
| Ship LOD switching (ships) | [ship-lod](journeys/ship-lod.md) | `inspect().ship.lod` 0 → 1 → 2 with zoom at medium; low never 0; high 0 and 2 | `packages/ships/src/index.ts` (`updateRig`) |
| Sound: recordings, gesture start, buses, mute, credits (audio, app) | [sound](journeys/sound.md) | every manifest file decodes; no `AudioContext` before a gesture, one after, output RMS audible; mute (Help dialog) and both buses at 0 silence the output; credits list every file; fallback on garbage files | `packages/audio/src/sounds.ts`, `seaAudio.ts`, `apps/ocean-lab/src/LabHud.vue` |
| Concept-art comparison (ocean, ships, world, ui) | [concept-captures](journeys/concept-captures.md) | sheets `frontend/lab-captures/sheets/*.png`, inspected by eye against the "Compare" line | `e2e/support/scenarios.ts` |
| Soak: long sail, leaks, stutters (all) | [soak](journeys/soak.md) | 600 s simulated, no console error, retained heap growth < 16 MB, scene resource counts unchanged, frame report | `e2e/soak.spec.ts` |
| Wildlife schedule W1–W3 and motion (wildlife, wildlife-view, app) | [wildlife](journeys/wildlife.md) | `lab-eval` at `?wildlife=on&season=summer&hour=10&t=39600&x=780&z=-290&sea=breeze&paused=1`: one 4-dolphin pod event; random access equals sequential with the ship held still; a storm ends the pod after 20 s and it does not return; identical poses with wildlife off/on/fixture; two tabs and a reload give the same track (`TABS=2 RELOAD=1`); a storm cancels a pending start; the real motion layer stays within 16/48/96 samples on the live events and its bow ride follows only the own ship, never under reduced motion (`evals/`); `unit.sh wildlife motion schedule notices rates` and `unit.sh --npm test:wildlife-tools`. Renderer (animals, draw calls, live `samplesUsed`) pending | `packages/wildlife/src/schedule.ts`, `packages/wildlife-view/src/motion/`, `apps/ocean-lab/src/wildlife.ts`, `shared/data/wildlife/`, docs/wildlife.md |
| Tuna boil on the Banco: churned water, fish breaking, birds working; honest cue gating (wildlife-view, ocean, app) | [wildlife](journeys/wildlife.md#tuna-boil) | `run.sh journeys journeys-boil` (first 2 tests: before the bout no boil and no cue line; in the bout `inspect().wildlife.boils` has the Banco's boil, fish break, birds go in, draws within the preset, the HUD reads "birds working, tuna breaking"; reduced motion stops leaps, plunges and splashes; after the bout neither; scheduled tuna at an anchor with no ground are not drawn); `unit.sh boil fishingCues motion system ocean.test wildlife.test`; stills and a stepped clip by `lab-eval.sh`/`media.sh` (by eye) | `packages/wildlife-view/src/boil.ts`, `motion/index.ts` (`drawBoil`), `render/renderer.ts`, `packages/ocean/src/wake.ts` (`setChurn`), `apps/ocean-lab/src/fishingCues.ts`, docs/wildlife.md §9.8 |
| Tuna boil sound: churn by distance and strength, splashes on the falls of drawn fish, gulls; heard only while the boil is drawn (audio, wildlife-view, app) | [wildlife](journeys/wildlife.md#tuna-boil-sound) | `run.sh journeys -g 'tuna boil sound'` (`inspect().audio.boil`: silent before the bout, audible in it, fainter at 300 and 600 m, 0 at 1000 m, splashes only with the clock running and none under reduced motion, silent after); `unit.sh packages/audio boil motion` (level 0 with no boil, rises on approach, follows strength; splash gate plays each fall once and limits the rate; motion reports the falls); the mix by ear | `packages/audio/src/boil.ts`, `levels.ts`, `seaAudio.ts` (`fishSplash`, `inspect`), `packages/wildlife-view/src/motion/index.ts` (`drawBoil`), `apps/ocean-lab/src/lab.ts`, docs/wildlife.md §9.8 |
| Fish on the fishing grounds: tuna shadows under the Banco, reef-fish schools over the Secca, at all times and only inside the charted circles (wildlife-view, app) | [wildlife](journeys/wildlife.md#ground-fish) | `run.sh journeys journeys-boil` (third test: on the Banco outside a bout `inspect().wildlife.groundFish` has the tuna, by day and fainter by night, with no boil and no cue line; a kilometre off both grounds it is empty; over the Secca reef-fish schools with glints and ripples; reduced motion stops the ripples; draws within the preset); `unit.sh groundFish system wildlife.test`; stills and a stepped clip by `lab-eval.sh`/`media.sh` (by eye) | `packages/wildlife-view/src/groundFish.ts`, `groundFishView.ts`, `render/groundFishLayer.ts`, `apps/ocean-lab/src/wildlife.ts` (`groundFishFor`), docs/wildlife.md §9.9 |
| The ship's own gulls and shearwaters, and flying fish: each flies where it faces, wheels over a world spot when she is slow, works the wake under way, drops astern when outrun (wildlife-view) | [wildlife](journeys/wildlife.md#ships-company) | `unit.sh company motion` (sweep of ship speeds 0 to 12 kn × the voyage scale and turn rates: every bird's heading within 5° of its finite-difference path and its speed under the airspeed cap; wheel, follow, leave and rejoin; flying-fish glides); stepped clips by `media.sh` (by eye) | `packages/wildlife-view/src/motion/company.ts`, `motion/index.ts` (`drawCompany`, `drawFlyingFish`), `shared/data/wildlife/flight.json`, `render/fixtures.ts`, docs/wildlife.md §9.10 |
| Lab trading and fishing: docking, fixed-price market, purse and hold, cast and haul, save and reset (trade-lab, app) | [trade-fishing](journeys/trade-fishing.md) | `run.sh journeys journeys-trade` (5 tests: dock at Astra's Velastra berth, buy 100 oil to a 120.00 silver purse and load 0.05; sail to Torre Grigia, anchor and sell oil and wine for a 135.00 silver round-trip profit; heave to on the Banco in the tuna bout, haul 18–27 baskets and sell them at Torre Grigia; nets foul under way; reload keeps the save, Help › Reset lab save clears it); `unit.sh trade` (33 rules tests plus the app's probe and bout tests); `unit.sh --npm test:trade-tools` (settlement and ground placement on the terrain) | `packages/trade-lab/src/rules.ts`, `authority.ts`, `save.ts`, `apps/ocean-lab/src/trade.ts`, `TradePanel.vue`, `shared/data/economy/` |
| Real-hardware profile (maintainer) | [profile-real-hardware](journeys/profile-real-hardware.md) | downloaded `aos-lab-profile-*.json` per browser/GPU/preset; export journey in `journeys -g profile` | `apps/ocean-lab/src/profile.ts` |

**Pending merge** (stubs with expected results; turn each into real steps in the merge that brings
the code): the wildlife renderer W4+: animals, draw calls, live sample counts, bounds, reduced
motion ([wildlife](journeys/wildlife.md#pending-merge-renderer-w4)).
Merged since the stubs were written, now real journeys: grounding hysteresis (24a95d7), the
wildlife schedule and motion (2de9231, finished by 5558233), chart place names (20b0aef),
current tack and the gale cue (f8f1716), far-zoom wind lines (22b8551), the waves pass (69458d7;
no FFT path was added) and the wind trails (4823315).

**Load-sensitive journeys** (rerun alone on a quiet host before calling a failure a regression):
`waypoints: click open water in 3D…` (`journeys.spec.ts:436`, the badge moving after a camera
orbit; one pixel read took 133 s under parallel load) and `HiDPI chart › waypoints…`
(`journeys.spec.ts:224`), as recorded in [waypoints](journeys/waypoints.md); `helm` (real time,
see [helm](journeys/helm.md)).

Every journey test also fails on any console error or uncaught exception (`e2e/support/lab.ts`).
Last verified: 2026-12-08 at 9b51920 (main 4823315 merged), SwiftShader, load average 30–60
with other agents' labs and suites. Full `journeys` on 005eba6: 30/33 in 54 min, with three
failures from load or artefact loss, not product (see [waypoints](journeys/waypoints.md) and the
test-results pitfall). On b90f010: `wind:` 4/4, HiDPI chart, quality presets passed, open water
in 3D failed (load-sensitive). `captures.sh -g 'navigation HUD|far-zoom'` 4/4. On 9b51920: doctor
OK; `webgl-probe.sh` passed (0.24 mm); `windAssist` passed; `benchmarkSampler` plain and paired
passed; trails journey and three-zoom capture passed; `npm run check` 27 files, 222 tests at load
30 (a rerun at load 60 timed out on Vitest's 5 s default). Calibration notes are in each recipe.

Not proved by any automated check (judge by eye or ear, and say so in a report): the look of
foam, shallows, cloth and lighting against the concepts; wave and lighting precision on a real
GPU (SwiftShader only); the sound mix; frame time (real-hardware recipe only).

## Test and control hooks

Client-only test/dev surface of the lab app. The lab has no backend, so nothing here is trusted by
a server; do not copy it into the game app, where the server owns position, weather and time.

**URL parameters** (invalid → ignored, out of range → clamped; both listed in the diagnostics
panel and as console warnings):

| Param | Range | Meaning |
| --- | --- | --- |
| `quality` | `low\|medium\|high` | preset |
| `zoom` | 0–1 | 0 close chase … 1 far tactical |
| `orbit` | -180–180 ° | camera around the ship; + = starboard quarter |
| `hour` | 0–24 | time of day |
| `sea` | `calm\|breeze\|rough\|storm` | sea state |
| `gusts` | `cosmetic\|gameplay` | default cosmetic, gameplay also drives the player and NPCs |
| `wildlife` | `off\|on\|fixture` | default on (2026-12-09); `off` for comparisons; `fixture` bypasses the schedule |
| `season` | `spring\|summer\|autumn\|winter` | wildlife calendar, default summer |
| `windFrom`, `windKn` | 0–360 °, 0–50 kn | wind direction (from) and speed |
| `x`, `z`, `heading` | metres, 0–360 ° | ship pose (not navigable water → spawn + warning) |
| `sails` | `furled\|reefed\|full` | sail plan |
| `load`, `trafficLoad` | 0–1 | player and NPC cargo fractions; without `load` the player's load follows the hold's cargo mass (0 when empty, since 2026-12-09); traffic defaults to 0.6 |
| `hull` | `hero-merchant\|lateen-coaster\|three-mast-trader` | player hull, default hero-merchant |
| `reducedMotion` | `1\|0` | overrides the OS preference |
| `t`, `paused` | seconds, `1\|0` | simulation clock start; `paused=1` freezes it (reproducible frames) |
| `chart`, `diag`, `hud` | `1\|0` | open chart / diagnostics; `hud=0` hides the HUD |

**`window.__aosLab`**: live state (`ready`, `error`, `quality`, `reducedMotion`, `gusts`,
`windAssist`, `windReadings`, `windCues`, `loadFraction`, `ship` (pose, `clearanceM`, `scraping`,
`waypoint`, `autopilot.tack`, `elevationAhead`), `lastContact`, `environment`, `traffic`, `audio`,
`stats`, `session`, `sim`, `ui`, `paramWarnings`; typed in `apps/ocean-lab/src/state.ts`) plus `control` (strict: wrong type → TypeError, out of range →
RangeError; units are degrees, knots, seconds):
`setGustMode("cosmetic" or "gameplay")`, `setGustOverride(0.85–1.2 or null)`, `setZoom`, `setOrbit`, `setEnvironment({sea, hour, windFromDeg, windKn})`, `setQuality`, `setBuoyancyLayout("tripod" or "waterplane")`, `setLoad(0–1, or null to follow the cargo)`,
`setReducedMotion`, the lab trade hooks `dock(settlementId?)`, `undock()`, `quote({side, commodityId, quantity})`, `trade({…})`, `cast()`, `haul()`, `wallet()`, `hold()`, `resetSave()` (a refused action returns `{ok: false, reason}` with the HUD message; a malformed argument throws like the other hooks), `setWaypoint({x,z}|null)`, `setRoute([{x,z},…]|null)`, `route()`, `setPose({x,z,headingDeg,speedKn?})` (throws on
land; clears wakes), `resetShip`, `setHelm({sails?, rudder?: -1..1|null})`, `openChart`,
`openDiagnostics`, `showHud`, `pause`, `resume`, `isPaused`, `step(seconds ≤ 600)` (whole fixed
steps, independent of rendering), `pose()`, `elevationAt(x,z)`, `region()` (bounds, draft, chart
places), `camera()` (zoom, orbit, radius, beta, `targetY`), `frameStats()`, `resetFrameStats()`,
`sceneResources()`, `nextFrames(n)`, `profile()`, and the read-only `inspect()`. Typed in
`apps/ocean-lab/src/control.ts`; Playwright helpers in `frontend/e2e/support/lab.ts`
(`openLab`, `lab(page, method, ...args)`, `labState`, `approachPose`, `meanLuminance`, ...).

**`control.inspect()`** (`apps/ocean-lab/src/inspect.ts`, added 2026-12-07 for these recipes):
a snapshot of what the renderer uses now, taking no arguments and changing nothing.
`weather` is the blended `WeatherState` plus wind (it lags `__aosLab.environment`, the target,
during a 14 s transition); `ship` has the rendered heave/pitch/roll, active `lod`, camera distance
and `cloth` morph weights plus the copied `route` snapshot; `effects` has whether the `rain` mesh and how many `spray` meshes are
enabled; `wake` counts the player's live wake samples; `traffic` lists each NPC's position, speed,
grounding, depth, visibility, LOD and cloth; `economy` is the lab trade authority's snapshot (wallet, hold, docked, dock refusal, market rows, fishing ground, bout, cast progress, cooldown, last message, save key); `wildlife` has the mode, the scheduled `events`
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
- `setEnvironment` while **paused applies at once**; while running it blends over 14 s of lab time.
  To test a blend from a paused lab, run `resume`, `setEnvironment`, `pause` inside one
  `page.evaluate` (no frame renders in between), then `step`.

Quick manual use: open `http://localhost:5174/?paused=1&zoom=0.4&hour=18.5&heading=250`, then in
the console `__aosLab.control.step(30)` and `__aosLab.control.inspect()`.

## Contracts the recipes rely on (keep them, or update the recipes in the same change)

- `WorldSystem.spawn` is open water; chart place id `wild-shore` exists near a shore.
- HUD texts: "Full sail", "Sails reefed", "Sails furled", "Shoal water ahead",
  "Aground — turn away from the shore", "Sound on"/"Sound off" (mute button, `aria-pressed`);
- Trade HUD: buttons "Dock at <settlement>", "Market", "Undock", "Cast nets", "Haul"; test ids
  `hud-wallet`, `hud-hold`, `hud-docked`, `hud-fishing`, `hud-trade-message`, `market`,
  `market-receipt`, `reset-lab-save`, `diag-load-cargo`; the fishing line contains "haul in N s",
  "fish scattered, cast again in N s" and, in a tuna bout, "birds working, tuna breaking" (the
  boil journey reads this line beside `inspect().wildlife.boils`). The
  save key is `aos.tradeLab.v1`; berths: Velastra (125, 43) heading 90°, Torre Grigia
  (2123, −1395) heading 180°.
  test ids `hud-speed`, `minimap`, `chart`, `diag-*` (including `diag-load`, `diag-ambient`,
  `diag-effects`, `diag-audio`), `profile-*`, `sound-credits(-open)`; player marker colour
  `#173E59` on chart canvases.
- `inspect()` mesh-name contracts: ship detail meshes `LOD<n>_(Hull|Rig|Glass)` (`@aos/ships`), particle
  meshes `rain` and `spray` (`@aos/ocean` `createParticles(scene, kind)`).
- Weather presets and `transitionSec` live in `shared/data/ocean/weather.json`; the journeys read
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
  iterating, and the full suites once at the end. Timeouts in `playwright.config.ts` are sized for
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
  independent; `lab-eval.sh` and `media.sh` use no test runner.
- **Vitest timeouts under heavy load.** At load average 60, `unit.sh --npm check` failed nine
  slow tests (autopilot, physics, schedule) with "Test timed out in 5000ms"; the same tree passed
  222/222 at load 30. A timeout is not an assertion failure: rerun when the load drops.
- **Screenshots under heavy load.** At load average 30–50 (several labs plus suites) one Medium or
  High SwiftShader frame can outlast Playwright's 30 s screenshot default ("page.screenshot:
  Timeout 30000ms exceeded" after "fonts loaded"); Low passes. `lab-eval.sh` waits 180 s. Rerun
  on a quieter machine before calling it a bug.
- **Main's journeys live in `journeys.spec.ts`, the sea-feature journeys in `journeys-sea.spec.ts`,
  wind sailing and wind lines in `journeys-wind.spec.ts`.**
  Before adding a test, `grep -n "^test(" e2e/journeys*.spec.ts` and the capture spec: reuse a
  journey or capture that already exists rather than writing a second one.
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
   anywhere else in the tree. `npm run check` runs `tools/repo/check-no-captures.mjs`, which fails
   on any tracked capture or on an image outside `docs/concept-art/` and the art/asset folders.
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

`$S/down.sh` stops only your project; it never removes volumes. CI runs only `smoke`
(`AOS_E2E_SUITES` defaults to it).
