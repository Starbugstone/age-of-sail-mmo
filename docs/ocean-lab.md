# Ocean laboratory (M0A): code layout and ownership

The ocean laboratory is a standalone browser scene: one ship, a stretch of sea and coast, a chart, and nothing from the backend. It must reach the look of the [concept art](concept-art/README.md) and the sailing feel in [art direction and sailing](art-and-sailing.md) before any other game system is built on it.

Run it with `make lab` (Docker) or `cd frontend && npm install && npm run dev:lab`, then open http://localhost:5174. `?quality=low|medium|high` selects a preset; the other start parameters (zoom, hour, sea state, wind, ship pose, paused clock...) are listed in the verification skill.

## Verification

The project skill [`.claude/skills/ocean-lab-verify`](../.claude/skills/ocean-lab-verify/SKILL.md) is how a change to the lab is proved in the running app: start/doctor/stop scripts that let several git worktrees run their own lab side by side, journey recipes (helm, approaching land, waypoints, quality presets, reduced motion, weather, soak, profile export) and concept-art captures with side-by-side comparison sheets. Read its feature map before changing a package, and run the recipes your change touches.

The lab exposes a client-only test surface for this: URL start parameters and `window.__aosLab.control` ([`control.ts`](../frontend/apps/ocean-lab/src/control.ts)), validated and bounded, including a pausable clock and `step(seconds)` that advances the simulation in whole fixed steps independent of rendering. The lab has no backend, so this surface grants nothing; the game app must not reuse it, because the server will own position, weather and time there.

## Scope of the first lab region

- A small piece of the Mediterranean: open water, a stretch of wild limestone coast with a beach and pines (preferred reference: `concept-art/wild-shore-refined.webp`), a few islets and rocks, distant mountains on the horizon.
- Sail freely, approach the shore without sailing onto land, and see your ship on a minimap and a full chart.
- Small compared with the final world, but built so the world can grow: data-driven regions, chunked terrain and streamed assets. Adding regions must not change per-frame cost near the player.

## Packages

All frontend code lives in `frontend/`, an npm workspace. The app composes packages only through the interfaces in `@aos/contracts`.

| Package | Path | Owns | Must not |
| --- | --- | --- | --- |
| `@aos/contracts` | `frontend/packages/contracts` | Shared types, unit and angle conventions, small pure helpers | Contain runtime Babylon code |
| `@aos/sailing-model` | `frontend/packages/sailing-model` | Portable horizontal sailing model, fixed-step simulator, apparent wind. Future PHP parity. | Import Babylon, the DOM or wave visuals |
| `@aos/ocean` | `frontend/packages/ocean` | Sky, sun/moon, fog, lighting, post-processing look, ocean surface shader, CPU wave sampler, foam, wakes, cosmetic buoyancy | Change horizontal speed, position or grounding |
| `@aos/ships` | `frontend/packages/ships` | Ship loading (GLB), materials, LOD, sail/rig animation, lanterns, flag | Simulate movement |
| `@aos/world` | `frontend/packages/world` | Region data loading, chunked terrain, coastline, rocks, vegetation, landmarks, `WorldQuery`, chart data, shore elevation texture | Read the camera every frame for anything heavier than chunk selection |
| `@aos/ui` | `frontend/packages/ui` | Vue HUD components shared with the future game: compass, chart canvas | Know about Babylon |
| `@aos/audio` | `frontend/packages/audio` | Sailing ambience: recorded CC0 loops (sea, wind, bow wash, surf) and one-shots (creaks, canvas, gulls, thunder) driven by conditions, synthesised fallback, master/ambient/effects volumes and mute; the sound manifest (`sounds.ts`) | Import Babylon or Vue; hardcode asset URLs (the app passes them); ship audio files without provenance |
| `@aos/ocean-lab` | `frontend/apps/ocean-lab` | Composition root, camera rig, input, autopilot, ambient NPC traffic, diagnostics, HUD layout | Contain package internals |

Data lives outside code: `shared/data/ships/*.json` (hull tuning), `shared/data/world/<region>/` (region definition). Blender sources live in `assets/blender/`; exported runtime assets go to `frontend/apps/ocean-lab/public/assets/`.

## Conventions

Defined in [`frontend/packages/contracts/src/model.ts`](../frontend/packages/contracts/src/model.ts):

- Metres, seconds, radians. Knots and nautical miles are display-only.
- +x east, +z north, +y up. Headings clockwise from north. Wind direction is where the wind comes from.
- Ship-local axes: +x starboard, +y up, +z bow; design waterline at y = 0.
- glTF exports: metres, +Y up, ship bow along glTF +Z, origin at the waterline amidships.
- Rendered pose = logical horizontal motion + cosmetic heave/pitch/roll. Visual quality never changes speed, grounding or position.

## Wind and sailing

The [wind physics specification](wind-physics.md) records the current true-wind speed model, apparent-wind and heel equations, hull polars, sail plans, weather multipliers and waypoint steering limits. It also distinguishes the lab's current heading assist from proposed complete automatic tacking. Use its numerical fixtures and the existing verification journeys when changing sailing behaviour.

## Ship physics and loading

The existing lab uses eight waterline samples per exported hull and a fitted wave plane with damped heave, pitch and roll. The portable sailing model uses hull-specific empty mass, cargo capacity, interpolated draft and a load fraction. See [ship physics](ship-physics.md) for the existing behaviour, its limits, the proposed three-point solver and cargo mass/balance acceptance tests. No change to the running lab is implied by that design document.

## Sound

- Decision (2026-12-07): recorded CC0 field recordings replace the synthesised layers where recordings sound better; the synthesised voices stay as the fallback before decoding finishes or when a file fails, so the lab never goes silent or throws.
- One data file, `frontend/packages/audio/src/sounds.ts`, drives the prepare script (`tools/audio/prepare-sailing-audio.mjs`), the engine and the in-lab **Sound credits** dialog; [`docs/provenance/audio.md`](provenance/audio.md) lists every file and is checked against it by `apps/ocean-lab/src/audioAssets.test.ts`.
- MP3 (44.1 kHz; 96 kbps stereo loops, 64 kbps mono wind loops and one-shots): every browser decodes it with `decodeAudioData`. Loops are seam-cross-faded offline; the engine also skips any MP3 priming a decoder leaves in (`loopBounds`). 28 files, 2.74 MiB in plain git.
- Loading is lazy: `start()` runs on the first pointer or key gesture, creates the `AudioContext` and fetches the files from the URL the app passes (`${BASE_URL}assets/audio/`).
- Mix: `levels.ts` maps `SoundConditions` (apparent wind, speed, sea state, sail fill, shore proximity, camera closeness, optional storm intensity) to layer gains and one-shot rates; equal-power cross-fades calm↔rough sea and light↔strong wind. Pure and unit-tested; `writeLayerLevels` fills a preallocated object.
- One-shots: a 4 Hz Poisson scheduler (rates adapt immediately), a minimum gap per kind, never the same variant twice running, random pitch ±6–10 %, gain and stereo position; a fixed pool of voices per kind is the voice budget (an event is skipped, not cut, when the pool is busy). Gulls scale with shore proximity; distant thunder only in a storm (its visual equivalent is still to do).
- Graph: voices → ambient bus (loops) | effects bus (one-shots) → master (volume, mute) → compressor. Diagnostics shows the bus sliders and the recording load status.

## Seams for the rest of the game

- `ShipMotionSource`: the lab drives the ship from `LocalShipSimulator`; the game will follow server-approved path segments instead.
- `WorldQuery`: pure terrain access that the server can mirror for path validation.
- `@aos/ui` components and `ChartData` are reused by the game's HUD and chart screen.
- Regions are loaded by id (`createWorld({ regionId })`), so more regions are data, not code.

## Quality bar

- Visuals are judged against the concept art at the same camera distances (close, medium, far zoom are one continuous camera).
- Use deep Babylon imports (`@babylonjs/core/Meshes/Builders/groundBuilder`), never the `@babylonjs/core` root, to keep the bundle small. Lint enforces this in the packages and the app.
- `make check` (lint, format check, typecheck, unit tests) must pass before every push. `make e2e` runs the browser smoke test (software WebGL: not performance evidence). `make journeys`, `make captures` and `make soak` run the slower recipes of the [verification skill](../.claude/skills/ocean-lab-verify/SKILL.md).
- The package boundaries in the table above are lint rules. Commands, rules and CI are described in [code quality gates](quality.md).
- Profile on the reference Windows machines listed in [decisions](decisions.md); record browser, GPU, resolution and preset with every frame-time figure. The diagnostics panel (F3) exports a profile JSON with whole-session p50/p95/p99 and long frames ([recipe](../.claude/skills/ocean-lab-verify/journeys/profile-real-hardware.md)).
- Every imported or generated asset is listed in `docs/provenance/` with author, tool, source and licence.
