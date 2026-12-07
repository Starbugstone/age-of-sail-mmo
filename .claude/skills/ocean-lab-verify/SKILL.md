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
[real-hardware recipe](journeys/profile-real-hardware.md).

## Start, check, stop

| Step | Command | Notes |
| --- | --- | --- |
| Start | `$S/lab-up.sh` | Fresh worktree OK: runs `make init` (creates `.docker/.env`), runs `npm ci` in the container when `frontend/node_modules` is missing or older than `package-lock.json` (a merge added a dependency), refuses a Windows-reserved `LAB_PORT`, starts the lab detached, waits for `__aosLab.ready`. Prints the URL. |
| Doctor | `$S/doctor.sh` | Exit 0 only if `node_modules` is current, the port is not Windows-reserved, this project's lab container is healthy, mounts **this** checkout, answers HTTP and the 3D scene is ready with no console error. `--quick` skips the browser. |
| Run suites | `$S/run.sh <suite> [playwright args]` | `smoke`, `health`, `journeys`, `capture`, `soak`, `all`. Starts the lab if needed. `journeys` runs `e2e/journeys*.spec.ts`; narrow with a file (`journeys-sea`) or `-g`. |
| Captures | `$S/captures.sh` | Concept-art framings + comparison sheets. |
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
| Boot, URL start params, hook validation (app) | [journeys/boot.md](journeys/boot.md) | `smoke` + `journeys -g boot`: ready, no console error, every param applied, traffic spawned, bad params warn, control throws RangeError | `apps/ocean-lab/src/testParams.ts`, `main.ts` |
| Helm: sails, gather way, turn (sailing-model, app input) | [journeys/helm.md](journeys/helm.md) | real W/D/S keys: "Full sail", speed > 1 kn, heading turns clockwise > 3°, slows when furled | `packages/sailing-model`, `apps/ocean-lab/src/input.ts` |
| Approach land, shoal warning, grounding (world, sailing-model) | [journeys/approach-land.md](journeys/approach-land.md) | "Shoal water ahead" before grounding; never at elevation > -draft; `grounded`, 0 kn, "Aground" text; sails clear after turning | `packages/world` (`elevationAt`, Cala Velastra tiles `shared/data/world/lab-region/`), `sailing-model/src/model.ts` |
| Waypoints from minimap and chart (ui, app) | [journeys/waypoints.md](journeys/waypoints.md) | real clicks map to the right world point; player marker pixels on both maps; autopilot closes distance | `apps/ocean-lab/src/LabHud.vue`, `packages/ui/src/chart.ts` |
| Quality presets keep motion identical (all) | [journeys/quality-determinism.md](journeys/quality-determinism.md) | same pose after the same stepped time under low / high→medium / medium→high; render width differs | `apps/ocean-lab/src/lab.ts` (`applyQuality`) |
| Reduced motion: camera, particles, cloth (app, ocean, ships) | [journeys/reduced-motion.md](journeys/reduced-motion.md) | OS preference, URL override and diagnostics toggle reach the rig and HUD; rain and spray meshes off; player cloth morphs stop cycling; camera heave follow < 50 % of normal; NPC cloth = known bug (`test.fail`) | `apps/ocean-lab/src/cameraRig.ts`, `packages/ocean/src/particles.ts`, `packages/ships/src/index.ts` (`flutter`), `apps/ocean-lab/src/traffic.ts` |
| Weather and time of day controls (ocean) | [journeys/weather-time.md](journeys/weather-time.md) | diagnostics controls change state; night darker than noon; storm image differs from calm | `packages/ocean/src/sky.ts` |
| Weather transitions, rain, storm (ocean) | [journeys/weather-transition.md](journeys/weather-transition.md) | `inspect().weather` blends over 14 s of lab time; interrupted blend starts from the mix; storm: preset Hs and visibility, rain mesh on; paused change is immediate | `packages/ocean/src/weather.ts` (`MarineClimate`), `shared/data/ocean/weather.json` |
| Shader/CPU wave agreement (ocean) | [journeys/wave-agreement.md](journeys/wave-agreement.md) | lab's `waveGLSL` on WebGL 2 vs `Spectrum.heightAt` at displaced points: < 1 cm at 100 s and 3 days; unfolded clock > 5 cm (calibration) | `packages/ocean/src/waves.ts`, `shared/data/ocean/spectrum.json` |
| Wakes persist and fade (ocean) | [journeys/wakes.md](journeys/wakes.md) | `inspect().wake`: samples grow under way, oldest ≤ 24.5 s, bounded; stay after the ship stops; 0 after 25 s more | `packages/ocean/src/wake.ts` |
| Shore foam and shallow colour (ocean, world) | [journeys/shore-shallows.md](journeys/shore-shallows.md) | by eye: `shallows` and `wild-shore` comparison sheets | `packages/ocean/src/waterShader.ts`, `shore.ts`, `packages/world` (`shore`) |
| Ship LOD switching (ships) | [journeys/ship-lod.md](journeys/ship-lod.md) | `inspect().ship.lod` 0 → 1 → 2 with zoom at medium; low never 0; high 0 and 2 | `packages/ships/src/index.ts` (`updateRig`) |
| Cargo load: draft, speed, turning (sailing-model, ocean) | [journeys/cargo-load.md](journeys/cargo-load.md) | laden vs empty from the same start: deeper draft, mean heave > 0.5 m lower, < 97 % speed, < 95 % turn; `diag-load` slider | `packages/sailing-model/src/model.ts`, `packages/ocean/src/buoyancy.ts`, docs/ship-physics.md |
| NPC traffic (app, ships) | [journeys/traffic.md](journeys/traffic.md) | 2 vessels at low, 4 at medium; deep water, never grounded while sailing; drawn within 6 km only; each moves > 10 m | `apps/ocean-lab/src/traffic.ts` |
| Sound: recordings, gesture start, buses, mute, credits (audio, app) | [journeys/sound.md](journeys/sound.md) | every manifest file decodes; no `AudioContext` before a gesture, one after, `running`, output RMS audible; mute and both buses at 0 silence the output; credits list every file; fallback on garbage files | `packages/audio/src/sounds.ts`, `seaAudio.ts`, `apps/ocean-lab/src/LabHud.vue` |
| WebGL context loss and restore (app, all GPU resources) | [journeys/context-loss.md](journeys/context-loss.md) | `WEBGL_lose_context` lose → restore: same picture (mean abs diff < 3/255), no console error, simulation steps | `apps/ocean-lab/src/lab.ts` (Babylon `Engine`) |
| Concept-art comparison (ocean, ships, world, ui) | [journeys/concept-captures.md](journeys/concept-captures.md) | sheets `frontend/lab-captures/sheets/*.png`, inspected by eye against the "Compare" line | `e2e/support/scenarios.ts` |
| Soak: long sail, leaks, stutters (all) | [journeys/soak.md](journeys/soak.md) | 600 s simulated, no console error, retained heap growth < 16 MB, scene resource counts unchanged, frame report | `e2e/soak.spec.ts` |
| Real-hardware profile (maintainer) | [journeys/profile-real-hardware.md](journeys/profile-real-hardware.md) | downloaded `aos-lab-profile-*.json` per browser/GPU/preset; export journey in `journeys -g profile` | `apps/ocean-lab/src/profile.ts` |

Every journey test also fails on any console error or uncaught exception (`e2e/support/lab.ts`).
Last verified: LAST_VERIFIED. Calibration notes are in each recipe.

### Waiting for other branches (TODO: no recipe or test until the code is on `main`)

When one of these merges, its author (or the next maintenance pass) adds the recipe, the
Playwright journey and the row above, and deletes the TODO row here.

| Branch | Feature | Recipe to write | Likely proof |
| --- | --- | --- | --- |
| `t3/ocean-lab-navigation-hud-2` | Compass/HUD redesign | `journeys/hud.md` | HUD texts and test ids still in **Contracts** (or update them); compass heading matches `pose().headingDeg` |
| `t3/ocean-lab-navigation-hud-2` | Waypoints from the 3D view, minimap and chart | extend `journeys/waypoints.md` | real click on the sea in the canvas maps to the picked world point (needs a projection hook or a known camera); minimap and chart as today |
| `t3/ocean-lab-navigation-hud-2` | Chart pan and zoom | extend `journeys/waypoints.md` | after a real wheel/drag, a chart click still maps to the right world point (the test's `toCanvas` must read the new view) |
| `t3/ocean-lab-navigation-hud-2` | Help overlay and UI scale | `journeys/hud.md` | help opens from a key and a button, lists the real bindings; UI scale changes layout size without overlap at 1280×720 and 1920×1080 |
| `t3/ship-cloth-wind` | Sail and flag cloth motion | `journeys/cloth.md`, update `reduced-motion.md` | `inspect().ship.cloth` (or its successor) responds to apparent wind and sail plan; no cyclic flutter under reduced motion; captures for the look |
| `t3/buoyancy-collision-shallows` | Weighted three/eight-point buoyancy | update `cargo-load.md`, `wave-agreement.md` | bounded heave/pitch/roll in every sea state; laden ship rides lower and responds slower to swell (docs/ship-physics.md acceptance tests) |
| `t3/buoyancy-collision-shallows` | Shallow-water waves | update `shore-shallows.md`, `wave-agreement.md` | CPU and shader still agree where depth modulates the waves; capture near the shoal |
| `t3/buoyancy-collision-shallows` | Footprint grounding | update `approach-land.md` | grounds when any part of the hull footprint is shallower than the draft, not only the centre |
| `t3/buoyancy-collision-shallows` | Ship–ship collision | `journeys/collision.md` | player on a collision course with an NPC stops or deflects, never overlaps; needs traffic placement or stepping (traffic currently ignores `control.step`) |
| `t3/buoyancy-collision-shallows` | Mass-driven draft | update `cargo-load.md` | draft from displaced volume = mass; empty/laden drafts match hull data |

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
| `windFrom`, `windKn` | 0–360 °, 0–50 kn | wind direction (from) and speed |
| `x`, `z`, `heading` | metres, 0–360 ° | ship pose (not navigable water → spawn + warning) |
| `sails` | `furled\|reefed\|full` | sail plan |
| `load` | 0–1 | cargo fraction |
| `reducedMotion` | `1\|0` | overrides the OS preference |
| `t`, `paused` | seconds, `1\|0` | simulation clock start; `paused=1` freezes it (reproducible frames) |
| `chart`, `diag`, `hud` | `1\|0` | open chart / diagnostics; `hud=0` hides the HUD |

**`window.__aosLab`**: live state (`ready`, `error`, `ship`, `environment`, `stats`, `session`,
`sim`, `ui`, `paramWarnings`) plus `control` (strict: wrong type → TypeError, out of range →
RangeError; units are degrees, knots, seconds):
`setZoom`, `setOrbit`, `setEnvironment({sea, hour, windFromDeg, windKn})`, `setQuality`, `setLoad`,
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
- `step()` advances the player, waves, weather blends, wakes and the sky, **not** NPC traffic,
  the camera's heave smoothing or particle animation: those integrate rendered frames' `dtSec`.
  For them, `resume()`, wait in real time, `pause()`.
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
- Known app bugs are pinned with `test.fail(true, reason)`: the test passes while the bug exists and
  fails once it is fixed, telling the fixer to remove the marker.

## Evidence and cleanup

`frontend/test-results/` (journey screenshots, failure traces; wiped by the next run),
`frontend/playwright-report/index.html`, `frontend/lab-captures/` (captures, sheets,
`soak-report.json`). All git-ignored. `$S/down.sh` stops only your project; it never removes
volumes. CI runs only `smoke` (`AOS_E2E_SUITES` defaults to it).
