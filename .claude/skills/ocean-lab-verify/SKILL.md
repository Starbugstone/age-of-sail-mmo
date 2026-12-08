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
| Start | `$S/lab-up.sh` | Fresh worktree OK: runs `make init` (creates `.docker/.env`), runs `npm ci` in the container when `frontend/node_modules` is missing or older than `package-lock.json` (a merge added a dependency), refuses a Windows-reserved `LAB_PORT`, starts the lab detached, waits for `__aosLab.ready`. Prints the URL. |
| Doctor | `$S/doctor.sh` | Exit 0 only if `node_modules` is current, the port is not Windows-reserved, this project's lab container is healthy, mounts **this** checkout, answers HTTP and the 3D scene is ready with no console error. `--quick` skips the browser. |
| Run suites | `$S/run.sh <suite> [playwright args]` | `smoke`, `health`, `journeys`, `capture`, `soak`, `all`. Starts the lab if needed. `journeys` runs `e2e/journeys*.spec.ts`; narrow with a file (`journeys-sea`) or `-g`. |
| Captures | `$S/captures.sh [-g …]` | Concept-art framings, navigation HUD, ship physics and loaded waterlines; comparison sheets. |
| WebGL probe | `$S/webgl-probe.sh` | `packages/ocean/tests/webgl.js` in the e2e container: shader/CPU wave agreement (deep and shoaling) and context restore. |
| Stop | `$S/down.sh [--dry-run]` | Removes only this project's containers and network. |

**Parallel worktrees.** `env.sh` gives each checkout its own Compose project and port: the main
checkout is `aos` on 5174; a worktree is `aos-<dir name>` on the first free, non-reserved port in
5181–5199. When a coordinator hands out ports (several agents on one machine), set both variables
explicitly and keep them for every command of the session.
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
Never use Windows-reserved ports (7598–7878, 7979–8478 here; list them with
`netsh.exe int ipv4 show excludedportrange protocol=tcp`; `lab-up.sh` and `doctor.sh` check the live
list when `netsh.exe` is reachable from WSL). If you also start the backend in a
worktree (`make up`), override `GAME_PORT`, `API_PORT` and `DB_PORT` too.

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
| Compass, on-screen helm, Help, interface scale, keyboard modals (ui, app) | [hud](journeys/hud.md) | `journeys -g 'compass\|helm controls\|layout\|keyboard'`; `capture -g 'navigation HUD'` at 1280×720, 1920×1080, 390×844 | `apps/ocean-lab/src/LabHud.vue`, `HelmControls.vue`, `packages/ui/src/CompassRose.vue` |
| Waypoints from the 3D view, minimap and chart; chart pan/zoom (ui, app) | [waypoints](journeys/waypoints.md) | real clicks on sea, minimap and chart map to the right world point; ships and islands reject the ray; pan/zoom keeps the mapping; autopilot closes distance | `apps/ocean-lab/src/input.ts` (`bindWaterClick`), `ChartPanel.vue`, `packages/ui/src/chart.ts` |
| Approach land, shoal warning, footprint grounding, refloat (world, sailing-model) | [approach-land](journeys/approach-land.md) | "Shoal water ahead" before grounding; centre and bow never over elevation > -draft; aground at 0 kn with "Aground" text; refloats after turning 160° | `packages/world` (`elevationAt`, tiles `shared/data/world/lab-region/`), `packages/sailing-model/src/contact.ts` |
| Hull support (tripod/waterplane), shallow-water slowdown, ship–ship contact, NPC laden handling (ocean, sailing-model) | [hull-contact](journeys/hull-contact.md) | `journeys -g 'shallow water\|traffic contact\|traffic uses'`; `capture -g 'ship physics comparison\|loaded waterlines'` sheets and `load-trials.json` | `packages/sailing-model/src/contact.ts`, `packages/ocean/src/buoyancy.ts`, `dispersion.ts`, docs/ship-physics.md §9 |
| Cargo load on the player: draft, heave, speed, turning (sailing-model, ocean) | [cargo-load](journeys/cargo-load.md) | laden vs empty from the same start: draft +0.5 m, mean heave > 0.5 m lower, < 97 % speed, < 95 % turn; `diag-load` slider | `packages/sailing-model/src/model.ts`, `packages/ocean/src/buoyancy.ts` |
| NPC traffic (app, ships) | [traffic](journeys/traffic.md) | 4 vessels, each deeper than its own draft and never grounded over 180 stepped seconds; drawn within 6 km only; each moves > 100 m | `apps/ocean-lab/src/traffic.ts` |
| Sail and flag cloth (ships) | [cloth](journeys/cloth.md) | `inspect().ship.cloth`: full sail drawn and pressed, furled gathered, flag streams in wind and droops in a calm | `packages/ships/src/cloth.ts`, `index.ts` (`updateRig`) |
| Reduced motion: camera, particles, cloth (app, ocean, ships) | [reduced-motion](journeys/reduced-motion.md) | OS preference, URL override and diagnostics toggle reach the rig and HUD; rain and spray off; player and NPC cyclic cloth morphs stop; camera heave follow < 50 % of normal (Vitest `cameraRig.test.ts`) | `apps/ocean-lab/src/cameraRig.ts`, `packages/ocean/src/particles.ts`, `packages/ships/src/cloth.ts` |
| Quality presets keep motion identical (all) | [quality-determinism](journeys/quality-determinism.md) | same pose after the same stepped time under low / high→medium / medium→high; render width differs | `apps/ocean-lab/src/lab.ts` (`applyQuality`) |
| Gusts, recovery, auto-tack and wind lines (sailing-model, app) | [wind physics](../../../docs/wind-physics.md) | `journeys journeys-wind.spec.ts` checks upwind arrival without grounding, helm override, irons recovery, cosmetic/gameplay speeds and first-visit Help persistence | `apps/ocean-lab/src/autopilot.ts`, `packages/sailing-model/src/gusts.ts` |
| Weather and time of day controls (ocean) | [weather-time](journeys/weather-time.md) | diagnostics controls change state; night darker than noon; storm image differs from calm | `packages/ocean/src/sky.ts` |
| Weather transitions, rain, storm (ocean) | [weather-transition](journeys/weather-transition.md) | `inspect().weather` blends over 14 s of lab time; interrupted blend starts from the mix; storm: preset Hs and visibility, rain on; paused change is immediate | `packages/ocean/src/weather.ts` (`MarineClimate`), `shared/data/ocean/weather.json` |
| Shader/CPU wave agreement, finite depth, context restore (ocean) | [wave-agreement](journeys/wave-agreement.md), [context-loss](journeys/context-loss.md) | `$S/webgl-probe.sh`: 144 samples agree in deep and shoaling water, multi-day clock folded; lose/restore context gives byte-identical pixels | `packages/ocean/src/waves.ts`, `dispersion.ts`, `packages/ocean/tests/webgl.js` |
| Wakes persist and fade (ocean) | [wakes](journeys/wakes.md) | `inspect().wake`: samples grow under way, oldest ≤ 24.5 s, bounded; stay after the ship stops; 0 after 25 s more | `packages/ocean/src/wake.ts` |
| Shore foam and shallow colour (ocean, world) | [shore-shallows](journeys/shore-shallows.md) | by eye: `wild-shore` and `close-coastal-approach` comparison sheets | `packages/ocean/src/waterShader.ts`, `shore.ts`, `packages/world` |
| Ship LOD switching (ships) | [ship-lod](journeys/ship-lod.md) | `inspect().ship.lod` 0 → 1 → 2 with zoom at medium; low never 0; high 0 and 2 | `packages/ships/src/index.ts` (`updateRig`) |
| Sound: recordings, gesture start, buses, mute, credits (audio, app) | [sound](journeys/sound.md) | every manifest file decodes; no `AudioContext` before a gesture, one after, output RMS audible; mute (Help dialog) and both buses at 0 silence the output; credits list every file; fallback on garbage files | `packages/audio/src/sounds.ts`, `seaAudio.ts`, `apps/ocean-lab/src/LabHud.vue` |
| Concept-art comparison (ocean, ships, world, ui) | [concept-captures](journeys/concept-captures.md) | sheets `frontend/lab-captures/sheets/*.png`, inspected by eye against the "Compare" line | `e2e/support/scenarios.ts` |
| Soak: long sail, leaks, stutters (all) | [soak](journeys/soak.md) | 600 s simulated, no console error, retained heap growth < 16 MB, scene resource counts unchanged, frame report | `e2e/soak.spec.ts` |
| Real-hardware profile (maintainer) | [profile-real-hardware](journeys/profile-real-hardware.md) | downloaded `aos-lab-profile-*.json` per browser/GPU/preset; export journey in `journeys -g profile` | `apps/ocean-lab/src/profile.ts` |

Every journey test also fails on any console error or uncaught exception (`e2e/support/lab.ts`).
Last verified: 2026-12-08 at df68bde plus the polish pass (main f26aa42 merged), SwiftShader, load
average about 5: `journeys` 33/33 in 8.9 min; `captures.sh` 15/15 in 8.4 min; `webgl-probe.sh`
passed (and fails in seconds with `PROBE_RESTORE_TIMEOUT_MS=100`); `windAssist.js` passed;
`npm run check` green (21 Vitest files, 185 tests); `npm run build` green. Calibration notes are in each recipe.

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
| `windFrom`, `windKn` | 0–360 °, 0–50 kn | wind direction (from) and speed |
| `x`, `z`, `heading` | metres, 0–360 ° | ship pose (not navigable water → spawn + warning) |
| `sails` | `furled\|reefed\|full` | sail plan |
| `load`, `trafficLoad` | 0–1 | player and NPC cargo fractions; traffic defaults to 0.6 |
| `hull` | `hero-merchant\|lateen-coaster\|three-mast-trader` | player hull, default hero-merchant |
| `reducedMotion` | `1\|0` | overrides the OS preference |
| `t`, `paused` | seconds, `1\|0` | simulation clock start; `paused=1` freezes it (reproducible frames) |
| `chart`, `diag`, `hud` | `1\|0` | open chart / diagnostics; `hud=0` hides the HUD |

**`window.__aosLab`**: live state (`ready`, `error`, `ship`, `environment`, `stats`, `session`,
`sim`, `ui`, `paramWarnings`) plus `control` (strict: wrong type → TypeError, out of range →
RangeError; units are degrees, knots, seconds):
`setGustMode("cosmetic" or "gameplay")`, `setGustOverride(0.85–1.2 or null)`, `setZoom`, `setOrbit`, `setEnvironment({sea, hour, windFromDeg, windKn})`, `setQuality`, `setBuoyancyLayout("tripod" or "waterplane")`, `setLoad`,
`setReducedMotion`, `setWaypoint({x,z}|null)`, `setPose({x,z,headingDeg,speedKn?})` (throws on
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
and `cloth` morph weights; `effects` has whether the `rain` mesh and how many `spray` meshes are
enabled; `wake` counts the player's live wake samples; `traffic` lists each NPC's position, speed,
grounding, depth, visibility, LOD and cloth. It reads `@aos/ocean`'s lab-only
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
- **Main's journeys live in `journeys.spec.ts`, the sea-feature journeys in `journeys-sea.spec.ts`.**
  Before adding a test, `grep -n "^test(" e2e/journeys*.spec.ts` and the capture spec: reuse a
  journey or capture that already exists rather than writing a second one.
- Known app bugs are pinned with `test.fail(true, reason)`: the test passes while the bug exists and
  fails once it is fixed, telling the fixer to remove the marker.

## Evidence and cleanup

Run outputs are git-ignored and stay out of commits: `frontend/test-results/` (journey
screenshots, failure traces; wiped by the next run), `frontend/playwright-report/index.html`, and
`frontend/lab-captures/` (captures, sheets, `soak-report.json`, `load-trials.json`).

**Rule: capture outputs stay in `frontend/lab-captures/`.** Evidence meant for the repository
goes to `docs/provenance/` as compressed WebP (`cwebp -q 80` or similar, a few hundred kB at most)
or JSON, e.g. `docs/provenance/captures/ship-physics.webp`, `docs/provenance/load-trials.json`.
Docs never link into `lab-captures/` (it does not exist in a fresh clone). Never `git add -f` a
PNG sheet: one branch committed 3.3 MB of them and they had to be stripped.

`$S/down.sh` stops only your project; it never removes volumes. CI runs only `smoke`
(`AOS_E2E_SUITES` defaults to it).
