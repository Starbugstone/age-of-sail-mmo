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
| `@aos/audio` | `frontend/packages/audio` | Sailing ambience: wind, sea, bow wash, surf, canvas, creaks, driven by conditions; master volume and mute | Import Babylon or Vue; ship audio files without provenance |
| `@aos/ocean-lab` | `frontend/apps/ocean-lab` | Composition root, camera rig, input, autopilot, ambient NPC traffic, diagnostics, HUD layout | Contain package internals |

Data lives outside code: `shared/data/ships/*.json` (hull tuning), `shared/data/world/<region>/` (region definition). Blender sources live in `assets/blender/`; exported runtime assets go to `frontend/apps/ocean-lab/public/assets/`.

## Conventions

Defined in [`frontend/packages/contracts/src/model.ts`](../frontend/packages/contracts/src/model.ts):

- Metres, seconds, radians. Knots and nautical miles are display-only.
- +x east, +z north, +y up. Headings clockwise from north. Wind direction is where the wind comes from.
- Ship-local axes: +x starboard, +y up, +z bow; design waterline at y = 0.
- glTF exports: metres, +Y up, ship bow along glTF +Z, origin at the waterline amidships.
- Rendered pose = logical horizontal motion + cosmetic heave/pitch/roll. Visual quality never changes speed, grounding or position.

## Navigation display

The compass, minimap and chart all stay north-up. Camera orbit changes the view of the sea while the compass retains the same geographic reference as both maps. The pale needle is the ship's heading. The cyan arrow starts on the wind's **FROM** side and points inward along the flow. Text names the source and Beaufort force of the true wind. A gold diamond marks the waypoint bearing.

| Quantity | Convention | Regression coverage |
| --- | --- | --- |
| World heading and compass needle | North is 0°, east 90°. The rose stays at 0° rotation and the needle turns clockwise. Display degrees round and wrap to `000°` at north. | [Compass geometry](../frontend/packages/ui/src/navigation.test.ts), [compass journey](../frontend/e2e/journeys.spec.ts) |
| SVG and canvas angles | Both draw in a right/down screen plane. North is negative screen y. SVG takes clockwise degrees and Canvas takes clockwise radians. A chart marker rotates by its bearing relative to the chart's up bearing. | [Compass geometry](../frontend/packages/ui/src/navigation.test.ts), [projection and marker alignment](../frontend/packages/ui/src/chart.test.ts) |
| Wind FROM and flow TO | The flow bearing is FROM + 180°, wrapped once around the dial. Wind from 315° NW flows toward 135° SE. The striped sector stays centred on FROM. | [Compass geometry](../frontend/packages/ui/src/navigation.test.ts), [compass journey](../frontend/e2e/journeys.spec.ts) |
| Relative bearing | The shortest clockwise difference is positive to starboard. From 359° to 001° it is +2°, and the reverse is −2°. | [Compass geometry](../frontend/packages/ui/src/navigation.test.ts) |
| No-go and points of sail | The last zero-speed angle of the active hull's polar is the inclusive edge of the striped sector. The current brig's half-angle is 35°. Outside it, the geometric true-wind bands start at 75° for beam reach, 105° for broad reach and 150° for running. The band between the no-go sector and beam reach is close-hauled. | [Both tacks at the boundaries](../frontend/packages/ui/src/navigation.test.ts), [hull sector and steering](../frontend/apps/ocean-lab/src/autopilot.test.ts) |

Click the scene to intersect mean sea level at y = 0, or pick a point on either chart. The lab accepts points within the region that are deep enough for the current draft and beyond the 60 m arrival radius. The chart and wave-following chevrons show the direct bearing. Check the charted coast and shoals when choosing a waypoint. For a waypoint inside the no-go sector, the tracker shows courses on both tacks and the helm assist holds a close-hauled course on the current tack. The player chooses when to turn onto the other tack. The assist resumes when manual steering is released.

The HUD and chart data refresh at 10 Hz. Chart canvases repaint on a HUD tick or resize, and the world route reuses one chevron mesh and one destination ring. The label tracks its projected world point during camera motion without reactive writes. Heading indicators snap to their readings at every motion setting. The interface scale in Help applies for the current lab session. The tracker exposes `money`, `cargo` and `crew` slots for game data.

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
