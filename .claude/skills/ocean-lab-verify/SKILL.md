---
name: ocean-lab-verify
description: Prove changes to the Age of Sail ocean laboratory in the running lab, without asking anyone. Use when changing or reviewing ocean, sky, weather, sailing physics, ships, terrain/coast/world, camera, HUD, chart or minimap (frontend/apps/ocean-lab, frontend/packages/*), when comparing the lab with the concept art, or when running several lab worktrees side by side.
---

# Verify the ocean laboratory

Everything runs in Docker from the checkout you are in; no host Node needed. Scripts live in
`.claude/skills/ocean-lab-verify/scripts/` (below: `S=.claude/skills/ocean-lab-verify/scripts`).
Rules from `AGENTS.md` still apply: headless frame times are never performance evidence.

## Start, check, stop

| Step | Command | Notes |
| --- | --- | --- |
| Start | `$S/lab-up.sh` | Fresh worktree OK: runs `make init` (creates `.docker/.env`) and `npm ci` in the container when `frontend/node_modules` is missing, starts the lab detached, waits for `__aosLab.ready`. Prints the URL. |
| Doctor | `$S/doctor.sh` | Exit 0 only if this project's lab container is healthy, mounts **this** checkout, answers HTTP and the 3D scene is ready with no console error. `--quick` skips the browser. |
| Run suites | `$S/run.sh <suite> [playwright args]` | `smoke`, `health`, `journeys`, `capture`, `soak`, `all`. Starts the lab if needed. |
| Captures | `$S/captures.sh` | Concept-art framings + comparison sheets. |
| Stop | `$S/down.sh [--dry-run]` | Removes only this project's containers and network. |

**Parallel worktrees.** `env.sh` gives each checkout its own Compose project and port: the main
checkout is `aos` on 5174; a worktree is `aos-<dir name>` on the first free port in 5181–5199.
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
`netsh.exe int ipv4 show excludedportrange protocol=tcp`). If you also start the backend in a
worktree (`make up`), override `GAME_PORT`, `API_PORT` and `DB_PORT` too.

**Viewing from Windows.** Docker Desktop forwards `127.0.0.1` ports to Windows: open
`http://localhost:<port>/` (from `doctor.sh` or `make lab-url`) in any Windows browser on this
machine. For the other Windows PC on the LAN (ordi-nat) the lab would need a non-loopback bind
(the compose file binds `127.0.0.1` only), an inbound Windows Firewall rule for that port, and the
workstation's LAN IP in the URL. That exposes a dev server on the LAN: the maintainer's decision,
not an agent's. Prefer `make lab-preview` (production build) for anything you measure.

## Feature map

| Feature (owner) | Recipe | Proven by | Source anchor |
| --- | --- | --- | --- |
| Boot, URL start params, hook validation (app) | [journeys/boot.md](journeys/boot.md) | `smoke` + `journeys -g boot`: ready, no console error, every param applied, bad params warn, control throws RangeError | `apps/ocean-lab/src/testParams.ts`, `main.ts` |
| Helm: sails, gather way, turn (sailing-model, app input) | [journeys/helm.md](journeys/helm.md) | real W/D/S keys: "Full sail", speed > 1 kn, heading turns clockwise > 3°, slows when furled | `packages/sailing-model`, `apps/ocean-lab/src/input.ts` |
| Approach land, shoal warning, grounding (world, sailing-model) | [journeys/approach-land.md](journeys/approach-land.md) | "Shoal water ahead" before grounding; never at elevation > -draft; `grounded`, 0 kn, "Aground" text; sails clear after turning | `packages/world` (`elevationAt`), `sailing-model/src/model.ts` |
| Hull contact, traffic and cargo | [approach-land](journeys/approach-land.md), [ship physics](../../../docs/ship-physics.md) | `journeys -g 'shallow water\|traffic contact\|traffic uses'` checks slowdown, moving NPC contact and NPC waterlines; `capture -g 'loaded waterlines\|ship physics comparison'` saves labelled sheets and load trials | `packages/sailing-model/src/contact.ts`, `packages/ocean/src/buoyancy.ts` |
| Waypoints from minimap and chart (ui, app) | [journeys/waypoints.md](journeys/waypoints.md) | real clicks map to the right world point; player marker pixels on both maps; autopilot closes distance | `apps/ocean-lab/src/LabHud.vue`, `packages/ui/src/chart.ts` |
| Quality presets keep motion identical (all) | [journeys/quality-determinism.md](journeys/quality-determinism.md) | same pose after the same stepped time under low / high→medium / medium→high; render width differs | `apps/ocean-lab/src/lab.ts` (`applyQuality`) |
| Reduced motion (app, ocean, ships) | [journeys/reduced-motion.md](journeys/reduced-motion.md) | OS preference, URL override and diagnostics toggle reach the camera rig and HUD | `apps/ocean-lab/src/cameraRig.ts` |
| Weather and time of day (ocean) | [journeys/weather-time.md](journeys/weather-time.md) | diagnostics controls change state; night darker than noon; storm image differs from calm | `packages/ocean` |
| Sound: recordings, fallback, credits (audio, app) | [journeys/sound.md](journeys/sound.md) | every manifest file served and decoded (OfflineAudioContext), loop lengths, not silent; first key gesture loads all recordings (`audio.recordings` = ready); credits dialog lists every file and source; `audioAssets.test.ts` checks disk ↔ manifest ↔ provenance | `packages/audio/src/sounds.ts`, `seaAudio.ts`, `apps/ocean-lab/src/LabHud.vue` |
| Concept-art comparison (ocean, ships, world, ui) | [journeys/concept-captures.md](journeys/concept-captures.md) | sheets `frontend/lab-captures/sheets/*.png`, inspected by eye against the "Compare" line | `frontend/e2e/support/scenarios.ts` |
| Soak: long sail, leaks, stutters (all) | [journeys/soak.md](journeys/soak.md) | 600 s simulated, no console error, retained heap growth < 16 MB, frame report | `frontend/e2e/soak.spec.ts` |
| Real-hardware profile (maintainer) | [journeys/profile-real-hardware.md](journeys/profile-real-hardware.md) | downloaded `aos-lab-profile-*.json` per browser/GPU/preset; export journey in `journeys -g profile` | `apps/ocean-lab/src/profile.ts` |

Every journey test also fails on any console error or uncaught exception (`e2e/support/lab.ts`).
Last verified: 2026-12-07, every recipe, on the commit that added this skill (base ab0f70c), including two worktree labs in parallel. Calibration notes are in each recipe.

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
| `load`, `trafficLoad` | 0–1 | player and NPC cargo fractions; traffic defaults to 0.6 |
| `hull` | `hero-merchant\|lateen-coaster\|three-mast-trader` | player hull, default hero-merchant |
| `reducedMotion` | `1\|0` | overrides the OS preference |
| `t`, `paused` | seconds, `1\|0` | simulation clock start; `paused=1` freezes it (reproducible frames) |
| `chart`, `diag`, `hud` | `1\|0` | open chart / diagnostics; `hud=0` hides the HUD |

**`window.__aosLab`**: live state (`ready`, `error`, `ship`, `environment`, `stats`, `session`,
`sim`, `ui`, `paramWarnings`) plus `control` (strict: wrong type → TypeError, out of range →
RangeError; units are degrees, knots, seconds):
`setZoom`, `setOrbit`, `setEnvironment({sea, hour, windFromDeg, windKn})`, `setQuality`, `setBuoyancyLayout("tripod" or "waterplane")`, `setLoad`,
`setReducedMotion`, `setWaypoint({x,z}|null)`, `setPose({x,z,headingDeg,speedKn?})` (throws on
land), `resetShip`, `setHelm({sails?, rudder?: -1..1|null})`, `openChart`, `openDiagnostics`,
`showHud`, `pause`, `resume`, `isPaused`, `step(seconds ≤ 600)` (whole fixed steps, independent of
rendering), `pose()`, `elevationAt(x,z)`, `region()` (bounds, draft, chart places), `camera()`,
`frameStats()`, `resetFrameStats()`, `nextFrames(n)`, `profile()`. Typed in
`apps/ocean-lab/src/control.ts`; Playwright helpers in `frontend/e2e/support/lab.ts`
(`openLab`, `lab(page, method, ...args)`, `labState`, `approachPose`, `meanLuminance`, ...).

Quick manual use: open `http://localhost:5174/?paused=1&zoom=0.4&hour=18.5&heading=250`, then in
the console `__aosLab.control.step(30)`.

## Contracts the recipes rely on (keep them, or update the recipes in the same change)

- `WorldSystem.spawn` is open water; chart place id `wild-shore` exists near a shore.
- HUD texts: "Full sail", "Sails reefed", "Sails furled", "Shoal water ahead",
  "Aground — turn away from the shore"; test ids `hud-speed`, `minimap`, `chart`, `diag-*`,
  `profile-*`; player marker colour `#173E59` on chart canvases.
- Visual randomness (spray, clouds) must be seeded from simulation time, or captures stop being
  reproducible.
- Long-running visual state must survive `control.step()` (it advances simulation without frames).

## Evidence and cleanup

`frontend/test-results/` (journey screenshots, failure traces; wiped by the next run),
`frontend/playwright-report/index.html`, `frontend/lab-captures/` (captures, sheets,
`soak-report.json`). All git-ignored. `$S/down.sh` stops only your project; it never removes
volumes. CI runs only `smoke` (`AOS_E2E_SUITES` defaults to it).
