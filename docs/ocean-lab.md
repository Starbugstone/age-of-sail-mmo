# Ocean laboratory (M0A): code layout and ownership

The ocean laboratory is a standalone browser scene: a merchant brig, ambient traffic, the Cala Velastra coast and a nautical chart. It must reach the look of the [concept art](concept-art/README.md) and the sailing feel in [art direction and sailing](art-and-sailing.md) before any other game system is built on it.

Run it with `make lab` (Docker) or `cd frontend && npm install && npm run dev:lab`, then open http://localhost:5174. `?quality=low|medium|high` selects a preset; the other start parameters (zoom, hour, sea state, wind, ship pose, paused clock...) are listed in the verification skill.

Use `?gusts=cosmetic` (default) for steady passage speed with gusted cloth, heel, audio and frame wind. Use `?gusts=gameplay` to apply the same wind to the player and traffic. The lab clock stands in for server UTC, so `?t=25&paused=1` freezes a reproducible gust. `control.setGustMode('cosmetic' | 'gameplay')` switches at runtime. `control.setGustOverride(factor)` holds a factor in [0.85, 1.2] for captures. Pass `null` to resume the schedule at the current clock time.

## Verification

The project skill [`.claude/skills/ocean-lab-verify`](../.claude/skills/ocean-lab-verify/SKILL.md) is how a change to the lab is proved in the running app: start/doctor/stop scripts that let several git worktrees run their own lab side by side, journey recipes (helm, approaching land and hull contact, waypoints and chart, compass and HUD, quality presets, reduced motion, weather and weather transitions, sail cloth, shader/CPU wave agreement, wakes, cargo load, ship LOD, NPC traffic, sound, context loss, soak, profile export) and concept-art captures with side-by-side comparison sheets. Read its feature map before changing a package, and run the recipes your change touches.

The lab exposes a client-only test surface for this: URL start parameters and `window.__aosLab.control` ([`control.ts`](../frontend/apps/ocean-lab/src/control.ts)), validated and bounded, including a pausable clock, `step(seconds)` that advances the simulation in whole fixed steps independent of rendering, and a read-only `inspect()` of render state (blended weather, ship LOD and attitude, cloth, particles, wakes, traffic). The lab has no backend, so this surface grants nothing; the game app must not reuse it, because the server will own position, weather and time there.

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
| `@aos/trade-lab` | `frontend/packages/trade-lab` | Lab-only trading and fishing rules: fixed integer prices, purse, hold by mass, docking, cast and haul, the untrusted localStorage save and the in-browser lab authority ([decision 2026-12-09](decisions.md#2026-12-09--lab-test-of-buying-selling-and-fishing)) | Import Babylon or the DOM; stand in for the backend economy (stock, price curve, ledger, idempotency) |
| `@aos/ocean-lab` | `frontend/apps/ocean-lab` | Composition root, camera rig, input, autopilot, ambient NPC traffic, diagnostics, HUD layout | Contain package internals |

Data lives outside code: `shared/data/ships/*.json` (hull tuning), `shared/data/world/<region>/` (region definition). Blender sources live in `assets/blender/`; exported runtime assets go to `frontend/apps/ocean-lab/public/assets/`.

![Package and ownership map](diagrams/package-map.svg)

*Package map: allowed import directions enforced by ESLint, the data and Blender sources, and the future PHP boundary.*

<details><summary>Mermaid source</summary>

```mermaid
flowchart TD
  app["@aos/ocean-lab (app)"]
  subgraph packages
    ui["@aos/ui"]
    audio["@aos/audio"]
    ships["@aos/ships"]
    world["@aos/world"]
    ocean["@aos/ocean"]
    sm["@aos/sailing-model"]
  end
  contracts["@aos/contracts"]
  app --> ui & audio & ships & world & ocean & sm & contracts
  ui & audio & ships & world & ocean & sm --> contracts
  data[("shared/data")] -.-> sm & ocean & world
  blender[("assets/blender")] -. "build.py: GLB, ship specs" .-> ships
  php["Future PHP backend (not scaffolded)"]
  sm -. "port and parity fixtures" .-> php
  data -.-> php
```

</details>

## Conventions

Defined in [`frontend/packages/contracts/src/model.ts`](../frontend/packages/contracts/src/model.ts):

- Metres, seconds, radians. Knots and nautical miles are display-only.
- +x east, +z north, +y up. Headings clockwise from north. Wind direction is where the wind comes from.
- Ship-local axes: +x starboard, +y up, +z bow; design waterline at y = 0.
- glTF exports: metres, +Y up, ship bow along glTF +Z, origin at the waterline amidships.
- Hull support, draft, contact and depth-dependent wave equations are documented in [ship physics](ship-physics.md).
- Rendered pose = logical horizontal motion + cosmetic heave/pitch/roll. Visual quality never changes speed, grounding or position.

## One frame and one fixed step

![One frame and one fixed step](diagrams/frame-and-step.svg)

*Whole 1/30 s physics ticks above the boundary; cosmetic work once per render frame below it; HUD and audio at 10 Hz.*

<details><summary>Mermaid source</summary>

```mermaid
flowchart TD
  F["Render frame: dt clamped to 0–0.1 s"] --> A["advanceTicks: accumulator capped at 10 ticks"]
  subgraph fixed["Fixed step, 1/30 s"]
    A --> H["Helm or TackPlanner"] --> W["Wind: effectiveWind in gameplay mode, else steady"]
    W --> S["stepShip: polar, sail fill, mass, shoal, irons floor"] --> T["terrainContact"]
    T --> N["traffic.step and resolveFleet"]
    N -- "accumulator ≥ 1/30 s" --> H
  end
  N -- "prev, curr, alpha" --> I["sim.current(alpha)"]
  subgraph frame["Per render frame"]
    I --> B["buoyancy.step"] --> P["applyPose and camera"] --> R["updateRig: cloth"]
    R --> U["traffic, environment, ocean, world update"] --> SR["scene.render"]
  end
  SR -- "every 100 ms" --> HUD["refreshHud and audio.update"]
```

</details>

## Water under the hull and at the horizon

The twelve incident bands use the directions and wavelengths in `shared/data/ocean/spectrum.json`. Wind-sea and swell each get a period envelope. The eight wind waves span 6.4–43 m and steer with the wind across a 76-degree spread. Their second harmonic steepens the forward face. Two broader moving groups curve the four crossing swells. Normalising each band's group preserves the weather preset's significant height and wind-sea variance. The maximum eigenvalue of the summed directional slope matrices bounds horizontal compression even if all deep-water crests coincide.

The grid follows the camera and focus hull continuously. Two eased half-intervals join fine patches at both ends of each axis. Intermediate cells preserve long swell through 440 m. The CPU inverse and the vertex shader fade each fundamental between 0.65 and 1.55 radians per local edge or projected pixel, whichever footprint is larger. The wind waves’ second harmonic fades independently between 0.55 and 1.35 radians at twice the fundamental frequency. Each frame folds the grid origin and the clock epoch into the spectrum before the GPU upload. Triangle interpolation and texture-only capillaries are cosmetic. The CPU caches the quadratic spline coefficients for 32 recently visited phase-atlas cells (9 KiB for four swells). It uses the horizontal Jacobian to solve for each probe's undisplaced position, then reads height and normal in that same pass. Every inverse iteration uses the filtered spectrum. Shoaling and refraction share a horizontal compression limit of 0.85 even if every local gradient aligns. The optional normal comes in a borrowed result, valid until the sampler's next full `sample()` call. A 3.3 m capillary tile and a cross-drifting 19.7 m chop tile supply the smaller optical facets. Mipmaps filter them by projected footprint.

The horizontal Jacobian marks a crest that is squeezing water into a small area. On High, two earlier crest passages leave residue behind the lip for up to 3.9 seconds. This analytic approximation also works when the lab jumps forward or pauses. A seeded foam texture breaks the coverage into bubble walls, pores and thicker patches. Unresolved slope variance feeds whitecaps. The chop tile breaks up their coverage and scatters downwind spindrift in strong wind. All presets reflect the filtered cloud deck in water facets and broaden the solar or lunar highlight with distance. High adds sunlit transmission through thin crests. Medium and High apply lace to both crest and wake foam and emit storm crest spray. Reduced motion holds the wind-driven texture drift and disables airborne spray. Sea state and visibility continue to blend on lab time. [Measured water-draw costs by preset](provenance/ocean.md#production-timings-for-this-round)

## Wind and sailing

The [wind physics specification](wind-physics.md) records the current true-wind speed model, apparent-wind and heel equations, hull polars, sail plans, weather multipliers and waypoint steering limits. It also distinguishes the lab's current heading assist from proposed complete automatic tacking. Use its numerical fixtures and the existing verification journeys when changing sailing behaviour.

## Ship physics and loading

The brig uses eight weighted waterline samples. The other hulls use a three-point tripod on low quality. Cargo mass sets equilibrium draft and the natural periods of heave, pitch and roll. The portable 30 Hz sailing step uses the same draft for shallow-water resistance, footprint grounding and hull contact. [Physics model, tuning and trials](ship-physics.md#9-implemented-lab-model)

## Navigation display

The compass, minimap and chart all stay north-up. Camera orbit changes the view of the sea while the compass retains the same geographic reference as both maps. The pale needle is the ship's heading. The cyan arrow starts on the wind's **FROM** side and points inward along the flow. Text names the source and Beaufort force of the true wind. A gold diamond marks the waypoint bearing.

| Quantity | Convention | Regression coverage |
| --- | --- | --- |
| World heading and compass needle | North is 0°, east 90°. The rose stays at 0° rotation and the needle turns clockwise. Display degrees round and wrap to `000°` at north. | [Compass journey](../frontend/e2e/journeys.spec.ts) |
| SVG and canvas angles | Both draw in a right/down screen plane. North is negative screen y. SVG takes clockwise degrees and Canvas takes clockwise radians. A chart marker rotates by its bearing relative to the chart's up bearing. | [Compass journey](../frontend/e2e/journeys.spec.ts), [projection and marker alignment](../frontend/packages/ui/src/chart.test.ts) |
| Wind FROM and flow TO | The flow bearing is FROM + 180°, wrapped once around the dial. Wind from 315° NW flows toward 135° SE. The striped sector stays centred on FROM. | [Compass journey](../frontend/e2e/journeys.spec.ts) |
| Relative bearing | The shortest clockwise difference is positive to starboard. From 359° to 001° it is +2°, and the reverse is −2°. | [Compass geometry](../frontend/packages/ui/src/navigation.test.ts) |
| No-go and points of sail | The last zero-speed angle of the active hull's polar is the inclusive edge of the striped sector. The current brig's half-angle is 36°. Outside it, the geometric true-wind bands start at 75° for beam reach, 105° for broad reach and 150° for running. The band between the no-go sector and beam reach is close-hauled. | [Both tacks at the boundaries](../frontend/packages/ui/src/navigation.test.ts), [hull sector and steering](../frontend/apps/ocean-lab/src/autopilot.test.ts) |

Click the scene to mark a waypoint on mean sea level at y = 0, or pick a point on either chart. On a scene click the lab checks the terrain height field and the active ship meshes along the ray before the water intersection. The waypoint must be inside the region, deep enough for the current draft and beyond the current arrival radius for a new single waypoint. The chart and wave-following chevrons show the direct bearing. Check the charted coast and shoals when choosing a waypoint.

The helm assist samples each hull's polar at 0.1° intervals and chooses the angle that maximises upwind velocity made good, `polarFactor(θ) × cos θ`. For the merchant brig this is 56.3° off the true wind. A waypoint closer to the wind than that course prompts the tracker to show both tack headings. The assist alternates tacks on the layline and checks the turning footprint for shoals. Manual sail, row or rudder orders cancel a single waypoint or pause a planned route at its current stop. Dropping anchor also pauses a plan. The captain can resume it after weighing anchor. An unreachable stop pauses the route with its reason and furls the sails. [Planner and recovery](wind-physics.md#9-tacking-navigation-and-waypoints)

Shift-click or Shift+Enter appends a stop. The chart has an **Add stop** toggle for touch and a 12-stop limit. Numbered stops appear on both maps. Select a stop on the chart to drag or remove it. Select a stop in the toolbar and choose **Move stop** to place it at the chart's keyboard target. The chart joins the planned coordinates with straight lines and samples the hull footprint for the current draft at intervals of at most half a beam. A dashed leg and numbered warning indicate a direct line over land or shoal water. The pilot still checks its own course against terrain, and grounding physics still apply.

Setting a single waypoint, starting a route or resuming a paused route sets reefed sail if the sails are furled and the ship is free to sail. Reefed or full sail stays set. Appending stops keeps the current sail plan. At anchor, a single waypoint requires weighing anchor first and a new route begins paused. If the crew is running out the sweeps or rowing, the pilot can steer under the existing propulsion order and leaves the sail plan as set. Ordering the crew to ship the sweeps makes the next destination activation eligible to set reefed sail, even while the sweeps are coming in.

The route lives in the lab session. The tracker shows the current stop, its bearing and the sum of the remaining straight-line legs. The compass and 3D marker follow the current stop. At an intermediate stop the pilot starts a fresh TackPlanner for the next leg and keeps the sail plan. Arrival at a single waypoint or the final stop clears the destination, furls the sails and shows “Arrived. Sails furled.” The ship coasts under its existing momentum. Any active row order continues until the captain ships the sweeps. Clearing a destination by hand keeps the current sail plan.

The tracker shows the ship's current tack alongside “Autopilot” or “Auto-tacking” when the helm assist is active. The tracker exposes `money`, `cargo` and `crew` slots for game data.

The ship and traffic readings refresh at 10 Hz. Chart canvases repaint on the next animation frame after the view, size or data changes. Picks use the current view in CSS pixels. The backing buffer scales with pixel density. The full chart draws the rhumb lines and windrose beneath the coast and relief. It measures the painted text and halo in CSS pixels, leaves six pixels between place names and eases them back to their anchors as zoom opens up space. Including names outside the viewport keeps their offsets stable while panning. A waypoint name that would collide with a place name stays in the tracker, and its diamond stays on the chart. Drag or use arrow keys to pan the full chart. On the minimap, the arrow keys move the target. Enter places a waypoint on either chart.

**Help** offers an interface scale and the wind-lines toggle. Wind lines default on until dismissed and use the static mode under reduced motion. Chart, Help, Sound credits and Market are modal. Escape closes the active dialog from its controls or the chart canvas. Outside dialogs, Escape clears the waypoint when focus is outside form controls. Waypoint notices update a mounted status region and clear after six seconds or when the chart closes.

The lab market opens with **B** while docked. It uses the public fixed-price table for the price comparison and per-unit resale margin. Mixed price comparisons read Neutral. Max quantities use the lab snapshot’s purse, hold space and units aboard. The market previews the order total and resulting hold mass, and the receipt stays visible while the commodity cards scroll. The lab authority rechecks every trade.

Fishing uses the lab’s simulation clock. The HUD shows a countdown on the disabled Haul button until 60 seconds have passed and marks the nets full at 120 seconds. The chart hatches the actual boundaries of both grounds. Their names use the nearest line that clears the geographic labels and harbour symbols by six CSS pixels.

## Sound

- Decision (2026-12-07): recorded CC0 field recordings replace the synthesised layers where recordings sound better; the synthesised voices stay as the fallback before decoding finishes or when a file fails, so the lab never goes silent or throws.
- One data file, `frontend/packages/audio/src/sounds.ts`, drives the prepare script (`tools/audio/prepare-sailing-audio.mjs`), the engine and the in-lab **Sound credits** dialog in **Help**; [`docs/provenance/audio.md`](provenance/audio.md) lists every file and is checked against it by `apps/ocean-lab/src/audioAssets.test.ts`.
- MP3 (44.1 kHz; 96 kbps stereo loops, 64 kbps mono wind and windlass loops and one-shots): every browser decodes it with `decodeAudioData`. Loops are seam-cross-faded offline; the engine also skips any MP3 priming a decoder leaves in (`loopBounds`). 32 files, 2.80 MiB in plain Git.
- Loading is lazy: `start()` runs on the first pointer or key gesture, creates the `AudioContext` and fetches the files from the URL the app passes (`${BASE_URL}assets/audio/`).
- Mix: `levels.ts` maps `SoundConditions` (apparent wind, speed, sea state, sail fill, shore proximity, camera closeness, optional storm intensity) to layer gains and one-shot rates; equal-power cross-fades calm↔rough sea and light↔strong wind. Pure and unit-tested; `writeLayerLevels` fills a preallocated object.
- One-shots: a 4 Hz Poisson scheduler (rates adapt immediately), a minimum gap per kind, never the same variant twice running, random pitch ±6–10 %, gain and stereo position; a fixed pool of voices per kind is the voice budget (an event is skipped, not cut, when the pool is busy). Gulls scale with shore proximity; distant thunder only in a storm (its visual equivalent is still to do).
- The effects bus also carries the commanded anchor sounds. The chain starts on release, the splash follows the water impact and the hand winch loops during weighing. Pausing the simulation silences these cues. Each resumes at its simulation-time offset.
- The ambient and effects buses feed the master volume and compressor. Diagnostics shows both bus sliders and the recording load status.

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
