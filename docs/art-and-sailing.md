# Art direction, ocean rendering and sailing physics

Status: approved direction (hybrid A + B). Technical choices and numerical budgets below are proposals to validate in the ocean laboratory, not implemented features or benchmarks.

## 1. Visual identity: painterly maritime realism

The ocean is the main character. A merchant should enjoy the voyage itself, not just the profit at the end. Combine the cinematic atmosphere of a living maritime painting with the legibility and charm of a detailed miniature port. Do not make a photorealistic simulator, a toy-like cartoon or a generic flat-shaded low-poly world. Simplify geometry where it does not matter; invest in shape, material response, natural light and motion. Historically believable wooden ships, rigs, coastal architecture and working ports are the baseline. Supernatural encounters can feel exceptional rather than dominate the aesthetic.

| Context | Visual direction |
| --- | --- |
| Open sea | Immersive, painterly semi-realism: deep blue/teal water, reflected skies, distant haze, changing light, readable wave silhouettes, restrained foam and spray |
| Ships | Believable proportions, plank and timber detail, weathered hulls, canvas, rigging, strong distinct silhouettes; visible difference between a small agile sloop and a heavy merchantman |
| Ports | Compact walkable miniature-like dioramas: limestone, terracotta, wood, cloth, market stalls, warehouses, cranes, shipyards, fishing boats, taverns, lighthouses; regional variation, layered silhouettes and navigable streets |
| Characters | Stylised grounded proportions, clear silhouettes and purposeful idle/walk/work animations; simpler detail than ships; distinguish humans and NPCs with names/icons, not only colour |
| Navigation/UI | Illustrated portolan-inspired nautical charts, compass, unobtrusive readable HUD, clean modern trading tables, price history and wind indicators; parchment and brass accents without ornate UI clutter |

### Starting palette (illustrative, not restrictive)

Sea: deep marine #173E59, ocean blue #327B91, turquoise #68B4B5. Canvas/sand #E3D4B5, warm timber #A66C47, muted gold #DAB075. Port accents: slate blue #294E63, limestone #C5BA98, terracotta #BD7957, olive #758563. Vary saturation and temperature with region, hour and weather; keep shadows readable. Check contrast and colour-vision accessibility. Never use red/green or colour alone for buy/sell, wind suitability, danger or player state.

### Project concept art

See the [concept art gallery](concept-art/README.md) for the project's original generated visual references and mock gameplay captures. The refined wild shoreline is preferred over the earlier iteration: match the ship's painterly realism with natural limestone strata, believable vegetation scale, wet rock and depth-aware turquoise shallows; avoid cartoon terrain. The close harbour approach sets the intended visual transition into a working port, with readable quays, fortifications, small boats and docking guidance. Close, medium and far sailing views illustrate one continuous zoomable camera. All HUD labels, names, figures, distances, route lines and keys in the mock-ups are illustrative rather than final requirements. Images are visual targets, not implemented gameplay or measured rendering capability.

### Look settled in the lab (2026-12-08)

A review of the capture sheets against the concept art fixed these points. They are tuning defaults, like every number here; the [before and after images](provenance/ocean.md#concept-art-polish-pass-2026-12-08) show each one.

- **Distant land is aerial perspective.** Far ranges are blue-violet, pale towards the waterline, and fade out with visibility. A range the weather hides is not drawn; it never shows as a fog-coloured cut-out.
- **Sunset is amber and gold, with mauve only in the cloud shadows.** The sky light warms with the sun so shaded canvas and timber stay warm.
- **A storm is dark all round:** charcoal cloud with slate breaks, a dark horizon, hull and sails in the gloom with lit lanterns. Foam, not sky, carries the highlights.
- **Deep water leans teal** (deep marine #173E59 towards ocean blue #327B91). Foam is near white by day and greys under overcast. Whitecaps gather in families; an even sprinkle to the horizon reads as a pattern.
- **Contact foam follows the sea as well as the speed.** A hull working in a seaway shows foam at the waterline when nearly stopped, widest at the bow.
- **Wind trails are thin strokes of sea mist above the waves.** Their tapered tails stream downwind and their fuller tips sometimes curl. The strokes stay still under reduced motion.
- **Canvas shows the wind strength:** nearly flat at 2 kn, about three quarters of full camber at 12 kn on a reach.
- **The close chase view keeps the stern and waterline above the helm controls.**

### Breaking seas and the storm horizon

In the December wave pass, the lab keeps long swell visible under a crossing wind sea. Look for individual spilling shoulders with clear water between them. The fresh lip catches light, then breaks into smaller bubbles and downwind streaks on the darker face behind it. In a calm, the same surface shows sky colour and small wind ripples. At strategic zoom, short bands fade at the local mesh or pixel limit. Their lost slope energy feeds scattered whitecaps in the distance. The paired stills use the same clock, ship pose, wind and three zoom settings. [Calm](provenance/captures/waves-fix-calm.webp) · [Breeze](provenance/captures/waves-fix-breeze.webp) · [Rough](provenance/captures/waves-fix-rough.webp) · [Storm](provenance/captures/waves-fix-storm.webp)

The later review compares wind headings, day and night reflections, and the same open-water sail in motion. Rough and Storm retain measurable swell 400 m from the hull. The moving clips let reviewers follow a crest through its breaking lip and the foam left behind. [Round-one capture gallery](provenance/ocean.md#neon-wave-review-round-one)

The pale silhouette in the previous storm capture came from coastal terrain. Even after fog washed out the slopes, their geometry still covered the low clouds. The very last part of the terrain's visibility now dissolves, and the sky, distant water and fog share a dark rain colour. Nearby coasts remain readable as the ship closes on them.

### Reference touchstones (inspiration only)

- Sea of Thieves: expressive ocean, sky, weather and sense of ship motion, but less exaggerated/cartoonish.
- Anno 1404/1800: compact detailed harbours, working settlements and trade atmosphere.
- Sailwind: meaningful wind, cargo, navigation and sailing characteristics, with a much more accessible control model here.
- Elite Dangerous: trading, market information, route choice and exploration.
- Voyage Century Online: social world structure and progression, not assets or branding.

Use these as high-level design references, not instructions to reproduce distinctive assets, logos, UI or proprietary code. Original art, audio and properly licensed third-party assets only. Track authorship, source URL, licence, modifications and attribution for every imported asset; public repository visibility is not an asset licence.

### Wind trails

The wind-lines assist takes the idea of animated airborne streaks from *The Legend of Zelda: The Wind Waker*. The mist and parchment palette, broken pigment, tapered brush shapes and curling curves are original procedural artwork for the lab. The renderer uses no imported textures, shapes or animation.

Ribbons follow gently winding paths about 4–25 m above mean sea level. The head traces the path downwind and the tail follows over roughly two to three seconds. About a third of the ribbons end in a rising curl. The ribbon turns towards the eye around its path, so its soft edges stay visible at low camera angles. World-space height gives the trails parallax as the camera orbits, and scene fog fades distant ribbons into the air. The still form keeps the same taper and curves. Gusts increase the speed and density, and the ribbons lengthen and spread at tactical zoom. They fade close to the ship and dim after dark.

[Breeze above the horizon](provenance/captures/wind-trails-breeze.webp) · [Storm at medium zoom](provenance/captures/wind-trails-storm.webp)

## 2. Ocean visual architecture

Start with WebGL 2-compatible Gerstner waves (a small spectrum of directional long swells plus shorter wind-driven waves), not a full fluid simulation. A custom shader or Babylon water-material experiment can bootstrap the lab. Extend the camera-aware LOD surface to the horizon and keep a fine patch at the hull. Preserve world-coordinate phase, seam-free mesh transitions and depth-aware shoreline and waterline treatment. Keep sky and sea lighting coherent: Fresnel response, roughness, sun glint, reflection/environment colour, distance fog, shallow-water colour transition, contact foam and readable silhouettes. Use normal maps/procedural small ripples to provide high-frequency detail without dense geometry. Whitecaps track steepness/sea state. Bow foam and stern wake react to speed, heading and sea state; wakes should trail the ship, persist/fade naturally and not slide with the camera. Add spray sparingly. Do not render reflections of every object at full resolution every frame.

Layered design:
1. Sky, cloud cover, sun/moon, atmosphere and reflections.
2. Whitecaps, foam, ship wakes and spray.
3. Fine wind ripples/normal detail.
4. Wind-driven medium waves.
5. Long ocean swells.

The CPU buoyancy sampler and vertex shader must share wave parameters, coordinate conventions, phase, time origin and units. Gerstner horizontal displacement means the sampler must account for the relationship between undisplaced coordinates and rendered surface coordinates (approximate inverse with bounded iteration if needed). Test CPU/GPU agreement at sampled world positions and times. High-frequency normal details need not physically displace the hull; keep all gameplay-independent wave sampling consistent across presets. Avoid discontinuities when rebasing the camera/origin, changing presets or blending between weather regimes. Use deterministic seeded parameter sets with continuous time; no requirement that tiny cosmetic spray particles match across clients.

If the simple spectrum cannot deliver the desired sea, evaluate spectral/FFT waves, optional WebGPU compute and multi-resolution cascades against the same visual and performance scenarios. Keep WebGL 2 fallback; do not make compute shaders or a new GPU mandatory. FFT is an experiment, not an alpha requirement. Use compatible CPU sampling or an inexpensive matching low-frequency analytic wave field for buoyancy if exploring FFT; measure visible mismatch and avoid synchronous GPU readback every frame. Relevant technical starting points: [Babylon.js](https://www.babylonjs.com/), [Babylon Water Material](https://doc.babylonjs.com/toolsAndResources/assetLibraries/materialsLibrary/waterMat), [GPU Gems: Effective Water Simulation from Physical Models](https://developer.nvidia.com/gpugems/gpugems/part-i-natural-effects/chapter-1-effective-water-simulation-physical-models).

## 3. Ship feel: accessible arcade-simulation

A ship is not a car. The desired sensation is mass and momentum: wind fills canvas, a hull gradually picks up speed, leeway/drag matter, the rudder needs time to turn a heavy ship, and a loaded vessel settles lower in the water. Start simple and make every effect purposeful. No full marine hydrodynamics or manual rope-by-rope simulation in alpha.

### Gameplay movement model (portable between TypeScript and PHP)

See the dedicated [wind physics specification](wind-physics.md) for precise direction conventions, current per-hull polar diagrams and formulas, apparent wind, sail state, weather modifiers, inertia, heel and the distinction between current waypoint assistance and proposed complete tacking.

- Use a logical horizontal plane, metres/seconds/radians or a consistently documented internal unit system; explicitly convert nautical miles and knots for display and distinguish logical world from visual scale.
- Define per hull: displacement/load capacity, empty/loaded draft, acceleration response, drag, max speed/polar by wind angle, wind response, turn rate/inertia, reefed/full sail behaviour and seaworthiness. Cargo mass influences these smoothly within safe bounds. More capacity should be a choice, not a strictly better hull.
- Define wind as a vector and document whether direction means coming from or going toward. Choose a simple per-rig polar with a no-go zone into the wind, useful close/broad reaches and plausible downwind speed; interpolate a data table rather than hardcode a universal sine curve. A sloop/lateen rig and square-rigged merchant need not behave alike. For the lab, true-wind polar plus a simplified acceleration/drag model is sufficient; apparent wind and richer sail controls can be evaluated later. Never claim these tuned numbers are historical measured polars.
- Treat the polar output as a target speed, adjusted for wind strength, sail setting, cargo and sea conditions. Smooth acceleration/deceleration toward target; clamp speed and yaw acceleration/rate. Small optional leeway remains bounded and included in path validation if it affects position. Simulate at a fixed timestep or analytically equivalent integration, with bounded catch-up; render interpolation avoids frame-rate dependence. Never allow a turn or wind change to teleport a ship. No infinite acceleration in storms; heavy weather may require reefing and slow sailing.
- Controls: click destination / set heading, manual steering option, simple raise/lower/reef sails and automatic sail trim/waypoint assistance. Indicate the no-go sector and suggest tacking; optionally automate simple tacking for route assistance. Avoid forcing every trader to master a hardcore sailing simulator. Provide intuitive keyboard/mouse controls and configurable sensitivity; avoid sending every input frame to server.
- Bind steering, route, speed and weather to the same authoritative model used for travel and docking; server validates full path including curves/shoreline, wind boundaries, cargo and provisions. Keep gameplay movement independent of renderer and visual wave sampling. Use versioned definitions and shared test fixtures across languages.

### Cosmetic buoyancy and rig response (client-only)

The lab uses weighted waterline points and damped heave, pitch and roll. The brig uses eight points. The other hulls can use a three-point tripod on low quality. See the [matched comparisons and measured selection](ship-physics.md#measured-layout-decision).

Sample roughly 6–8 hull points (bow, stern, port/starboard) with a documented reference waterline. Fit a target heave/pitch/roll from those samples or use bounded damped spring forces/torques. Add wind heel and cargo-dependent draft/damping; small vessels bob more responsively, heavy hulls respond with slower, weightier motion. Clamp plausible pitch/roll, handle abrupt weather changes and large frame gaps stably; avoid visible penetration or floating above crests, spring explosions and perpetual bobbing disconnected from sea state. Smooth cosmetic correction independently of horizontal motion. No need for a rigid-body library unless profiling and quality justify it. Visual buoyancy must not grant speed, alter hit detection, or permit docking by itself.

Animate sail billow/flapping based on wind angle and trim; yards/booms turn plausibly; rigging follows attachment points, with inexpensive procedural deformation or bones. Distinguish lowered/reefed sails. Wake length/width, bow foam, spray and sound track speed and hull characteristics; coast/docking should reduce wake smoothly. Start with one ship, then define reusable rig anchors and hull metadata. Avoid per-frame heap allocations and unnecessary high-cost physics on distant ships.

## 4. Weather, sky and time

| Conditions | Visual/audio language | Possible gameplay effect |
| --- | --- | --- |
| Calm | Gentle swell, clear reflections, light wind | Slow in light wind; safe and relaxing |
| Breeze | Filled sails, more visible ripples and foam | Good merchant sailing |
| Rough sea | Larger swells, wind and whitecaps | More inertia/handling challenge, route delays |
| Storm | Low visibility, rain, stronger spray and waves, thunder | Reef or divert; bounded risk/damage, slower or riskier shipping |
| Day / sunset / night | Warm horizon, cool moonlight, lanterns and lighthouse beacons | Visibility/route planning; never make controls unreadable |

Use shared regional weather fields or discrete bounded weather cells with effective UTC time, revision, wind vector, wind strength, sea state, wave seed/parameters and lighting/day-cycle epoch. Blend visuals continuously across regions and transitions; do not randomly reseed on reload. Server determines weather and its effects on speed, routes, damage and world events. Visual weather may differ in particle density or wave detail per preset, not in gameplay outcomes. Define deterministic weather schedules and economic rate transitions so ports react to disruptions consistently without requiring a background simulation. Example: storm-disrupted grain routes could create shortages and profitable alternative trade routes. Avoid mechanically punishing players for graphics settings, disconnects or inaccessible visibility. Start with weather/lighting presets in the sandbox; server weather and economy interactions follow after the shared-state tests. No real-time weather API required.

## 5. Camera, navigation and accessibility

- Close chase/orbit view: look along the ship, appreciate sail shape, waves and horizon. Not an on-foot first-person simulation requirement.
- Elevated tactical view: smooth zoom/rotation to read coastlines, traffic, docking and navigation; no mandatory camera switch for routine sailing. Maintain a useful view at all zoom levels with LOD.
- Chart view: separate nautical map with compass, known ports, discovered routes, wind, travel estimates, market freshness and route planning. Keep a clean trading interface inspired by the clarity of a modern economic simulator.
- Camera follows horizontal position smoothly, with restrained vertical follow and horizon stabilisation independent of hull pitch/roll. User can adjust shake, zoom, rotation and motion; reduced motion removes aggressive camera movement, flashing, excessive spray and nonessential effects. Keep horizon and direction cues legible, support text scale/contrast and use icons/text/patterns as well as colour. Night scenes stay usable.

## 6. Sound is part of sailing feel

Layer wind, waves, hull creaks, canvas/rigging and subtle wake/bow sounds. Vary by speed, load, wind and sea state; use positional sound for nearby ships and port activity, with appropriate distance falloff and a voice/effect budget. Crossfade loops and day/weather ambience, avoid repetitive obvious loop points. Port atmosphere includes gulls, dock workers and market ambience (original/licensed assets). Storms should sound dangerous but not overwhelm warnings or accessibility. Separate master, ambient, effects and music controls; mute, respect autoplay policies, visual equivalents for important audio cues. No need for voice chat or streamed audio from the server.

## 7. Asset pipeline and performance

Use Blender to author modular ship hulls, rigging, sails, dock pieces, walls, roofs, props, terrain and character rigs. Export glTF/GLB with consistent scale, axes, pivots, collision/nav metadata, anchors, texture atlases and material naming. Establish one hero ship and one small coastal/port kit as style benchmarks before producing dozens. Reuse props with variation; build silhouettes from historically plausible shapes, use hand-authored/painterly PBR materials, avoid noisy texture overload. Define LODs, shared material instances, compressed textures (e.g. KTX2 where supported), mesh instancing, visibility culling, pooled particles/audio and lazy zone/asset loading with cacheable hashed files. Keep the graphical lab independent of large downloads or backend work. Profile alpha scene density with real nearby avatars/ships, not only an empty ocean.

| Feature | Low (WebGL 2) | Medium (WebGL 2) | High (WebGL 2 or optional WebGPU) |
| --- | --- | --- | --- |
| Ocean | Simplified Gerstner, coarse mesh/LOD | Richer Gerstner, normal detail | Enhanced spectrum; optional FFT if validated |
| Reflection | Environment map | Simplified/limited scene reflection | Higher quality dynamic reflection if affordable |
| Foam/wake | Textured and pooled | Dynamic wakes, whitecaps | Extra detail and spray |
| Shadows/clouds | Minimal shadows, sky textures | Selective dynamic shadows, procedural clouds | Higher resolution and richer clouds if affordable |
| Render scale | Adjustable, lower resolution | Native or adaptive | Adaptive/native, optional advanced effects |
| Target | 30+ FPS on defined low-tier device | 60 FPS on defined mid-tier device | 60+ FPS on defined high-tier device |

These are proposed targets. Select and record real representative devices, resolution/browser, number of ships and scene settings before judging. Use CPU/GPU frame-time percentiles (30 FPS ~33.3 ms/frame; 60 FPS ~16.7 ms/frame), draw calls, triangle/material counts, memory, loading times, and sustained thermal behaviour, not just an empty-scene average FPS. Record p95/p99 and stutters over at least a ten-minute sail, including crowded port and rough sea. Reduce reflection updates, render scale, wave detail, shadows, particle density and LOD first; maintain core water/ship motion, navigation cues and consistent authoritative gameplay on all presets. Handle unsupported devices, context loss and WebGPU fallback gracefully. Do not promise mobile support until measured.

## 8. Shared hosting integration

All 3D rendering, visual buoyancy, pitch/roll/heave, sail deformation, wakes, particles, shadows, audio and camera are client-side. PHP/MariaDB remain authoritative for horizontal route, speed limits, validated turning/acceleration, effective weather, ship/cargo/equipment, location/lease, docking, durability, money, economy and encounters. No GPU, new daemon, paid VPS or continuous tick loop required.

Example weather/movement projection (illustrative field names, units explicit):

```json
{
  "regionId": "mediterranean-west",
  "weatherRevision": 12,
  "effectiveAtMs": 1796652000000,
  "waveSeed": 182736,
  "seaState": "moderate",
  "windFromDegrees": 240,
  "windSpeedKnots": 18,
  "visualSignificantWaveHeightMetres": 1.4,
  "shipHeadingDegrees": 160,
  "shipSpeedKnots": 7.2,
  "cargoLoadFraction": 0.65
}
```

This is not a final API contract or a trusted client input. The accepted horizontal trajectory can contain timestamped path/curvature, heading and velocity, effective weather/model revision and start/end time. Existing presence polling sends approved plans, not 60 FPS transforms. Server evaluates the same movement semantics independently using time and bounded trajectories; validate complete paths and re-evaluate weather changes. The owner predicts immediately; nearby players interpolate server-approved paths and animate local water response. Keep authoritative location, lease clipping, spatial interest and proximity chat based on logical positions, not cosmetic wave displacement. Do not introduce multiplayer rigid-body physics or a permanent game server to improve appearance. See [presence](presence.md) and [architecture](architecture.md).

## 9. Development priorities and ocean laboratory

Illustrative allocation of graphics development effort: ocean and effects 30%, ships/physics/animation 25%, sky/weather/lighting 15%, ports/terrain 15%, characters/NPCs 10%, other VFX 5%. Sound design is integral to ocean/ship/atmosphere work. These are prioritisation guidelines, not time estimates or rendering budgets.

Build the standalone M0A ocean laboratory before investing in lots of content; economy and foundations may proceed in parallel. One original/licensed ship, an infinite-looking ocean, buoyancy, handling, animated sails, wake, weather controls, day/night, camera and audio. Include a diagnostic panel for wave, wind, load, speed, heading, frame time, render quality and reset. Capture comparable screenshots/videos and frame-time reports with recorded settings. Evaluate calm and rough sea, heavy/light cargo, tacking, reefing, turning, docking approach, zoom and long sessions. Verify wave phase/height agreement, stable motion regardless of FPS, no clipping/seams, intuitive heading response, visible cargo/ship weight and speed-dependent effects. Get maintainer approval of the visual style and sailing enjoyment before multiplying assets. Full integration and testing gates live in the [roadmap](roadmap.md).

Open decisions: exact period, ship roster/rigs, logical sea scale and travel duration, camera tuning, asset toolchain details, detailed palette/typography, weather balance and final graphics budgets. The approved direction is fixed for now; these details are deliberately adjustable after prototypes and playtests.
