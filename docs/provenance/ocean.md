# Ocean art and rendering

The cloud and water artwork was created for this project by the ocean implementation agent. The repository's concept illustrations served as visual references. No third-party imagery was sampled. The maintainer has not selected a reuse licence.

| Runtime asset | Source and authoring process | Use |
| --- | --- | --- |
| `frontend/packages/ocean/art/cloud-light.webp` | `bake.py` in the same directory traces a seeded 3D density field and two light paths with NumPy, SciPy and Numba. Pillow writes the lossless WebP. | The three channels store opacity and premultiplied low-sun and overhead illumination across a hemisphere. Sky and water sample the same cloud deck. |
| `frontend/packages/ocean/art/water-detail.png` | The same script filters independent periodic noise fields in frequency space using a fixed seed. | Two slope channels break up capillary highlights. The third channel varies crest and wake foam. |
| `frontend/packages/ocean/art/reflected-clouds.webp` | `bake_sea.py` resamples the project cloud deck onto an octahedral hemisphere. | Filtered reflection of the same cloud deck at water vertices on Medium and Low and at water fragments on High. |
| `frontend/packages/ocean/art/cloud-shadow.webp` | `bake_cloud_shadow.py` reads the opacity channel of `cloud-light.webp` along the ray to each point of one deck tile, blends in the copies one tile away so the tile repeats, and blurs it by 70 m. No new artwork was drawn. | The deck seen from above, 128 × 128 texels for one 4,129 m tile: the cloud shadows on the sea and the hills. Rerun after re-baking the atlas or changing `tile` in `shared/data/ocean/cloud-shadow.json`. |
| `shared/data/ocean/sky.json` (`deck`, `observed.coverCurve`) | `frontend/packages/ocean/art/measure_deck.py` measures `cloud-light.webp`: the deck height at which views shifted by one tile agree best, and the shader cover that matches each observed cloud fraction. | Numbers only, no image. Rerun after re-baking the atlas. |
| `frontend/packages/ocean/art/wind-packets.webp` | The same script superposes 39 periodic modes with curved crests and a varying group envelope. | Wind-aligned slopes and whitecap coverage over a 154 m patch, crossed by a rotated 391 m sample of the same tile. |
| `frontend/packages/ocean/art/wind-chop.webp` | `bake_sea.py` filters a seeded periodic spectrum with broad crossing angular lobes. RG stores slopes, B a multiscale foam envelope with a weak downwind bias and A short downwind foam filaments. | A 19.7 m tile supplies 2–10 m chop between capillaries and long breaking packets. |
| `frontend/packages/ocean/art/foam.webp` | `bake_foam.py` packs seeded discs on a torus and keeps the walls between them. R holds the open web of an old raft, G fine bubble walls and B a slow raft density, each equalised by rank. | Mipmapped threshold for all foam: crests, bow wave, wake, surf and residue. |
| `frontend/packages/ocean/art/seabed.webp` | `bake_bed.py` draws all three channels from seeded noise. R holds sand ripples that bend and fork, G boulders of three sizes with dark gaps, B sunlight: rays refracted by a wavy surface and counted where they land. 512 × 512, 84 KB. | The bed under clear shallows, 46 m across, and the light moving on it, 13 m across. |
| Ocean, sun, moon, stars, rain, spray and wake | Original geometry and shaders in `frontend/packages/ocean/src`. | Animated locally from lab time and region settings. |

## Crossing chop and the waterline, 13 December 2026

The [sea bake](../../frontend/packages/ocean/art/bake_sea.py) rearranges the 192 × 192 chop tile’s foam values by rank. Several lengths of downwind filaments interrupt the old groups. The decoded blue histogram, both slope channels and the streak channel are identical to the previous bake. The lossless WebP grew from 44,664 to 49,860 bytes. The allocation on the GPU and number of samples are unchanged.

We compared the foam signal at 32,768 positions against the same positions shifted by one tile along either rotated axis. The replay used 15 kn at 124 s with the shader’s coordinate warp, phase offsets and bilinear sampling. Lower correlations indicate less repetition. The last column measures how much contrast survives at distance.

| Blue channel | First direction | Second direction | Standard deviation after 16 × 16 averaging |
| --- | ---: | ---: | ---: |
| Earlier groups | 0.583 | 0.529 | 0.189 |
| Selected mix | 0.253 | 0.211 | 0.150 |
| Finer scraps | 0.166 | 0.147 | 0.129 |

We kept the middle treatment to retain more of the distant whitecaps. The [wind integrator](../../frontend/packages/ocean/src/windVisuals.ts) advances this optical layer at 2.21 m/s, using the representative wavelength of 19.7 m divided by 6.3 cycles. Previously its travel reached 7.23 m/s in Storm, nearly matching the longer packets. The change leaves the waves that support the ship alone.

The [waterline sections](../../frontend/packages/ocean/src/wakeGeometry.ts) approximate the [shipyard hull](../../assets/blender/ships/hull.py). The surface follows the live pitch, roll, heave and turn. On Medium and High the broken lip catches light where a wave strikes the hull, leaving the narrow shade visible in the gaps. The [wet timber](ships.md#geometry-and-rendering-budgets) retains recent immersion from buoyancy. [Shallow water](../../frontend/packages/ocean/src/shoreWater.ts) uses the existing depth survey and light patterns. Spray sheets, spindrift and the broken edge of the surf all reuse the existing textures.

### Reflections near the horizon

On High, a single pixel over distant water can cover several small waves. The [surface shader](../../frontend/packages/ocean/src/waterShader.ts) gives broad wave faces more weight when these ripples can no longer be resolved. This softens the darkest flecks on the horizon. Direct sun and moon highlights still use separate slopes. The adjustment adds no texture lookups.

The test used a fully loaded three-masted trader in Rough water, 22 kn wind from 268°, summer with the light fixed at 14:15, 1600 × 900. With the simulation paused at 126 s, the camera turned from −91.83° through 27 views in 0.088° increments. For four views we averaged a 4 × 4 grid of subpixel samples of the earlier shader. We then measured luminance in a 352 × 21 strip of open water astern, beginning at screen pixel (1210, 430).

| Rough water measurement | Earlier reflection | Filtered reflection |
| --- | ---: | ---: |
| RMS error against the four reference views, on a 0–255 scale | 5.34 | 4.86 |
| Mean spatial standard deviation across 27 views | 14.20 | 13.01 |
| Pixels changing by over 20 after aligning five strips of water between adjacent views | 0.46% | 0.23% |

The reference standard deviation was 12.42. The filter reduces contrast in this distant band. It leaves the nearby water and the other presets unchanged. These measurements cover a narrow patch of sea on one graphics device. Returning to the starting angle produced byte-identical water pixels in the sampled 414 × 82 region in both the Rough trader view and a second view at sunset.

### GPU cost near the ship and the coast

We compared the same views in production builds `index-DrBmF59R.js` (earlier) and `index-COkpmCv4.js` (revised). Windows Edge 159.0.4402.55 used WebGL 2 on Intel UHD Graphics 0x9BC4 via ANGLE Direct3D 11. The viewport was 1600 × 900 at DPR 1. Low rendered at 1066 × 600. Both other presets rendered at full size.

Each view ran four times in the order earlier, revised, revised, earlier. A fresh page loaded the brig at 35% cargo, summer, fixed 14:15 light, a fixed event fixture and the HUD hidden. We set the pose at 118 s, advanced 6 s, paused and let the scene render 58 warm-up frames. The [individual runs](water-ride-timings.csv) include coordinates, speeds, wind and camera settings.

We measured 120 water draws and then 120 full scene draws per run with `EXT_disjoint_timer_query_webgl2`. The two windows do not overlap. The water columns show median GPU milliseconds for the surface draw. The scene columns include all graphics work inside the render callback, including the water, and report median and 95th percentile GPU milliseconds. Each cell pools 240 samples. All 7,680 queries returned a result with no disjoint events.

| View | Earlier water | Revised water | Earlier scene p50 / p95 | Revised scene p50 / p95 |
| --- | ---: | ---: | ---: | ---: |
| Breeze, Medium | 10.16 | 11.38 | 15.13 / 15.86 | 16.28 / 19.59 |
| Breeze, High | 15.55 | 17.12 | 22.50 / 23.87 | 24.29 / 25.51 |
| Storm, Medium | 7.00 | 7.26 | 17.21 / 17.78 | 17.69 / 21.30 |
| Breeze, Low | 4.16 | 4.57 | 6.15 / 7.82 | 6.58 / 8.38 |
| 5× deck zoom, High | 4.09 | 4.46 | 21.04 / 22.55 | 21.22 / 22.06 |
| Quay, High | 16.70 | 14.75 | 29.96 / 32.59 | 28.14 / 30.38 |
| Bay, Medium | 10.28 | 8.21 | 20.00 / 20.69 | 17.83 / 18.58 |
| Wide harbour view, High | 15.84 | 14.62 | 22.79 / 25.52 | 22.16 / 23.86 |

At this resolution, Medium open water came close to the entire 16.67 ms budget for 60 FPS. High exceeded it. The revised quay and bay scenes took 1.82 and 2.17 ms less at the median. On open water the median scene cost rose by 1.14 ms on Medium and 1.79 ms on High.

The opaque land and ships now write depth before the sea. This saves the most work where the town and coast cover part of the view. The open-water pass pays for the new surface lighting and closer hull contact. These are paused GPU timings on one adapter. They exclude input, simulation costs and display scheduling. See the [real-time voyage](../quality.md#sailing-and-water-checks-on-13-december-2026) for the running game.

## Sun behind clouds

The sky shader draws the solar disc and halo into clear air before blending the main cloud bank and the lower storm layer. The direct beam uses local cloud opacity before the sunset palette softens the cloud colour. This lets a dense bank hide the disc while its edges still scatter warm light. The sunset journey holds the cloud clock at 100 s and checks the centre of the sun behind a bank at 17:48 and in a gap at 18:06. The sea’s broad sun path and directional scene light still respond to regional overcast.

## Close water, orbit and weather

The ripples, foam, sky and spray revisions use the existing original texture set. The [surface shader](../../frontend/packages/ocean/src/waterShader.ts) changes the close view with directional ripples, broken reflections, softer edges to the white water and local shading where the hull meets the sea. Medium and High reuse the existing bow spray pool for the lower spray alongside the hull. Reduced motion omits this extra spray.

The [projected surface mesh](../../frontend/packages/ocean/src/grid.ts) now uses hull-centred rings that keep the same vertices and connectivity for every camera bearing. Orbiting no longer retessellates the water between ship and eye. Sea detail still depends on distance, fog and the sampled footprint. A quality change keeps the working water surface until the requested shader is ready. Optional wind trails can be enabled in Help.

Cloud edges use the existing noise sheet, with a small warp inside each strip to keep neighbouring tiles out of the sample. The demo drives the sky and sea from an [original local forecast](../../shared/data/ocean/lab-weather.json). The future [online scheme](../architecture.md#mediterranean-weather-and-daylight) handles geographic conditions separately.

## Wave and weather coordinates

The four chart-relative swell directions, eight downwind-relative wind-sea directions and their wavelengths are in `shared/data/ocean/spectrum.json`. Both GLSL and TypeScript consume the same packed wave numbers, angular frequencies, amplitudes, horizontal displacements and phase offsets. The incident phase at the undisplaced position is `dot(k, p) - omega*t + phase` for the wind sea. For the four swells, two broader moving groups add a smooth bend to `p`. The sampler and shader both include the spatial derivatives of that bend when they compute the surface normal, the local wavelength and the fold limit. The time origin is the lab epoch. The CPU folds the grid centre and complete 1,024-second intervals into each shader phase before upload. The vertex shader evaluates local metre coordinates and the remaining clock interval. A CPU lookup in displayed coordinates inverts horizontal displacement with at most seven iterations. The incident deep-water horizontal slope budget is 0.43. A static, quadratically interpolated float atlas adds finite-depth ray phase to the four incoming swells, shared between the CPU sampler and the vertex shader. Shoreline foam includes the depth-limited breaker contribution. See [ship physics](../ship-physics.md) for phase integration, shoaling and limits.

Weather presets allocate swell and wind-sea variance from significant wave height. Wind direction steers the eight locally generated wind waves. When the prevailing wind turns, each old train fades out at its own time and its successor grows in the new direction. A running revision crosses to its target over 14 simulation seconds. A new revision starts at the currently interpolated values, including phase when the regional seed changes. A paused diagnostics edit previews the destination immediately. Teleporting clears the ship's wake history. Sailing through the fixed-step control records the intervening stern positions.

For a future region subscriber, accept ordered `RegionalWeatherSnapshot` revisions for the active region, convert server `effectiveAtMs` to seconds relative to the agreed regional epoch, and supply the accepted sea state, wind and wave seed to `MarineClimate.set` at that time. Clients replaying from the same prior revision use the same phase origin. Navigation takes its wind and passage speed multiplier from the logical conditions. Buoyancy reads height at the hull footprint and only changes the rendered pose.

## Rendering and verification

The bridge between the camera and hull omits redundant vertices whenever the remaining intervals fit inside the fine patch spacing. Counts vary with camera offset. These bounds enumerate the span buckets and bridge strides on both axes for offsets from 0 to 1,024 m.

| Quality | Water vertices, min–max | Water triangles, min–max |
| --- | ---: | ---: |
| Low | 15,289–24,273 | 30,548–48,516 |
| Medium | 15,152–25,597 | 30,274–51,164 |
| High | 18,472–33,485 | 36,914–66,940 |

Medium’s coarser 1.4 m hull spacing and 8.5 m outer spacing contribute to its frame-time saving. Its minimum and maximum vertex counts are 11.8% and 13.5% below the earlier Medium grid. Its minimum is 137 vertices below Low’s.

One opaque water draw and one sky draw share the main framebuffer. On Medium and High, wet weather adds one rain draw, each moving ship can add one draw for bow and stern spray, and breaking crests in a strong breeze can add one shared spray draw. Reduced motion suppresses airborne particles. A 384-square RGBA8 wake texture spans 1,440 m. Red records surface foam and green selects a hull whose live pose places the waterline wash. Blue records entrained bubbles and alpha the diverging pressure ridge. During steady pursuit the mask repaints at about 10 Hz. Each source retains up to 183 stern samples. On High the player ship also renders into a planar reflection and a directional shadow map. Both reuse the animated ship meshes. There are no runtime GPU readbacks. Static region elevation is sampled in the vertex shader. Until the world supplies its elevation texture, the lab samples its seabed query once onto a 256-square float grid. Both textures use increasing world Z for increasing V. [Voyage-scaled lifetimes and current preset costs](../rendering-measurements.md#water-review-9-december-2026)

The WebGL probe compares actual displaced positions and analytic normals against inverse CPU queries. It covers four sea states, both coordinate signs, atlas edges, a synthetic float shore, clock rebases and context restoration. The analytic tolerance is 4 mm of height and 0.003 of Euclidean normal error. The half-blend fixture adds a spatially sloping bed, a large world origin and actual triangle interpolation across all three presets. A separate live check reads the camera and hull patch uniforms at both zoom extremes. [Distance-specific errors](#matched-views-and-shore-agreement)

Run the probe from the repository root with the skill's lab running:

```bash
source .claude/skills/ocean-lab-verify/scripts/env.sh
"${DC[@]}" --profile lab --profile e2e run --rm --no-deps e2e node packages/ocean/tests/webgl.js
```

Profile the reference GPUs at native resolution while sailing, changing zoom, crossing a weather front and approaching a coast. Compare vertex cost at high zoom, water fragment cost at grazing angles, alpha overdraw during rain, wake upload cost and frame-time tails over a ten-minute sail.

## Wind on the water and shore

The chart-hatch captures and measurements below record the old assist. The maintainer replaced it with [wind trails](../art-and-sailing.md#wind-trails) on 2026-12-08.

The renderer reads effective true wind from `FrameContext.wind` and uses environment wind when the ocean runs on its own. Wind bearings run clockwise from north and describe where the air comes from. Cat’s-paws, chart ink, rain and spindrift travel toward the opposite bearing. The rig continues to use apparent wind.

In the earlier wind pass, the water fragment shader reused the project’s original `water-detail.png` slope and froth channels. A procedurally staggered field of tapered gust footprints modulated capillary normals, roughness and colour. Their world-space translation accumulates in simulation time, with travel proportional to the current wind speed. Gusts strengthen the contrast, heavy breaking attenuates it, and reduced motion holds the translation and fades the footprint. Wind-aligned spume starts at 10.8 m/s (Beaufort 6). Features share the water pass and its existing texture samplers.

| Preset | Surface | Maximum airborne quads | Shore foliage |
| --- | --- | --- | --- |
| Low | Cat’s-paws and spume | 0 | Still |
| Medium | Cat’s-paws and spume | 330 rain, 40 per bow (200 across all bows), 60 shared crest spray | Still |
| High | Cat’s-paws, spume and longer foam windrows | 750 rain, 70 per bow (350 across all bows), 160 shared crest spray | Up to 0.5 m of downwind crown deflection, with fixed roots |

World-space rain wraps at the boundary of its viewing volume. Bow spray mixes hull-driven ejection with downwind drag. Crest droplets share launch sites on the displaced ocean, with opacity gated by local crest compression and water depth. Shore foliage uses bounded vertex deformation in the vegetation material. Reduced motion keeps the shore still. Chimney smoke awaits a port with chimney emitters.

The optional chart assist starts off at the ocean-system boundary. It uses 144 thin instances of one ink-and-parchment arrow quad, wrapped around the focus ship in world space. Arrowheads show the direction of air travel. Static mode holds the anchors, and reduced motion also holds them if animated mode is requested. Both modes sample the water surface. On a first voyage the HUD requests animated ink, or static ink under reduced motion. Dismissal in Help persists across a reload.

The HUD-to-renderer probe uses a fresh browser profile, operates the Help buttons and inspects the actual WebGL instanced draw. It checks downwind translation after one simulated second, stationary anchors under reduced motion, and the difference in water pixels before and after dismissal. With the verification lab running and its project and port exported, run it from the repository root.

```bash
source .claude/skills/ocean-lab-verify/scripts/env.sh
"${DC[@]}" --profile lab --profile e2e run --rm --no-deps e2e node packages/ocean/tests/windAssist.js
```

See the [WebGL measurements](wind-visuals.json). The captures used the existing lab region and original project concept art. The three-second direction-reading score and sustained frame times on the reference GPUs require maintainer trials.

In the paused storm benchmark (960 × 540 viewport, camera zoom 0.42), Low, Medium and High submitted 10, 17 and 18 draws with the assist off. Enabling it added one instanced draw and 288 triangles at each preset. All three kept 37 textures and zero render-target textures. A one-second lab step at 30 kn moved both patch and animated hatch coordinates 6.482 m downwind. Reduced motion held both coordinates fixed. At the shore, the canopy shader received an eastward bend for a 13 kn westerly on High and zero bend on Medium, Low and reduced motion.

At far zoom the calm-water signature is subtle. Since 2026-12-08 reduced motion keeps 62 % of the footprint contrast (was 48 %) and prints the static hatches 1.3 times darker; whether that passes the three-second reading test is still a maintainer trial. In the storm comparison, whitecaps carry more contrast than the airborne spray and rain. The captured gust pair keeps the viewpoint and simulation time fixed so differences in the water can be inspected at full size.

## Concept-art polish pass (2026-12-08)

A final review compared every capture sheet with its concept image and tuned materials, light and foam. No asset, texture or wave parameter changed; breeze cloud cover went from 0.56 to 0.47 in `shared/data/ocean/weather.json`. Each image is the lab before (left) and after (right) at the same paused scenario from `frontend/e2e/support/scenarios.ts`, software WebGL, High preset.

| Scenario | What changed |
| --- | --- |
| Sunset, close | Amber band and warmer cloud lights, warm sky light on canvas, blue-violet range instead of grey, quieter wind hatches |
| Storm, close | Range hidden by 1.5 km visibility, charcoal deck, darker horizon and ambient light, contact foam at low speed |
| Far zoom at sunset | Hatch size and opacity, whitecap families, range colour |
| Close chase | Camera aims at 6.5 m instead of 9 m so the stern clears the helm bar; fuller canvas at 13 kn |
| Phone chart at Fit region | Place names no longer share a line |

Still short of the concept art, by eye: storm wave faces are regular and sharp-crested (the Gerstner set, shared with buoyancy, was left alone); sails have no seam or shadow detail at close range; night has no lantern or town reflections on the water; clouds are a single painted layer. Colour and foam were judged in SwiftShader only and need a look on the reference GPUs.

## Storm horizon diagnosis

The distant sierras were disabled at the storm's 1,500 m visibility. Hiding the ocean draw left the grey ridge visible. Hiding just the coastal terrain draw removed it. In a 960 × 540 capture, 21,475 pixels in the top 125 rows changed by at least 8 of 255 RGB levels on average when the coast was hidden. Across those pixels, hiding the coast changed the baseline by 33.2 levels on average, and the finished image by less than 0.01.

## Wave pass GPU measurements

The production WebGL 2 lab was measured at the same paused storm pose for each build. The scene used 40 kn wind from 315°, 15:00, clock 100 s, medium zoom (0.42) and a 1280 × 720 CSS viewport at DPR 1. Low rendered 853 × 480. Medium and High rendered 1280 × 720. The workstation ran Windows build 26300, Edge 158.0.4370.61, Intel Core i7-10750H and Intel UHD Graphics through ANGLE D3D11.

Each row adds the named feature group to the preceding build. The table gives **GPU milliseconds for one water draw**. A WebGL disjoint timer query sampled every fourth draw. Three rounds per build and preset alternated forward, reverse and forward build order. Each run warmed up for at least 220 drawn frames and measured 480 frames. The figures are medians of the three run medians.

| Cumulative production build | Low | Medium | High |
| --- | ---: | ---: | ---: |
| Baseline (`782bd5c`) | 1.92 | 3.07 | 4.24 |
| Shared dark rain haze, storm deck and coastal visibility | 1.72 | 3.12 | 4.23 |
| Crossing wind-sea bands, directional energy and bounded choppiness | 1.71 | 3.12 | 4.22 |
| Hull-centred grid, per-band distance filtering and crest Jacobian | 2.03 | 4.00 | 5.48 |
| Wind-oriented ripples, trough colour, crest transmission, sky reflection and filtered glitter | 2.06 | 4.24 | 6.59 |
| Breaking lips, one-second residue, porous foam and downwind streaks | **2.66** | **4.50** | **7.21** |

The differences between the observed medians were 0.74, 1.43 and 2.97 ms in this pose. Across the two benchmark sessions the same Low baseline moved from 1.92 to 2.76 ms (44%). Intel clock scaling and competing work prevent attributing changes of that size to individual shader stages. The three Low baseline medians ranged from 1.46 to 2.17 ms and the completed Low medians ranged from 2.10 to 2.95 ms. Differences of a few hundredths of a millisecond are below the resolution of this comparison. The water timer excludes terrain and sky draws. The lab's `frameStats()` also recorded the render-loop intervals for the complete scene.

| Preset | Baseline frame p50 / p95 (ms) | Completed frame p50 / p95 (ms) |
| --- | ---: | ---: |
| Low | 6.9 / 7.4 | 6.9 / 7.2 |
| Medium | 7.0 / 8.4 | 7.4 / 9.6 |
| High | 7.7 / 9.8 | 10.4 / 12.4 |

The 144 Hz display has a 6.94 ms refresh interval. Low and Medium p50 at or near that interval measure frame delivery cadence. The asynchronous draw queries above measure elapsed GPU work.

After merging the grounding and wildlife work and optimising the CPU sampler, a second three-round paired run rechecked the original build against the merged production build at the same camera. The baseline and merged water-draw medians were 2.76 → 3.18 ms on Low, 3.15 → 4.43 ms on Medium and 4.14 → 7.41 ms on High. The corresponding render-loop p50/p95 values were 6.9/7.3 → 6.9/7.3 ms, 7.0/7.4 → 7.2/8.4 ms and 7.2/9.1 → 10.8/12.6 ms. Low had the widest run-to-run spread, from 1.92 to 3.46 ms at baseline and 2.22 to 3.35 ms on the merged build.

These measurements cover the fixed camera and hardware above. The full-screen comparison across browsers and presets, mobile GPUs and the second reference workstation remain unmeasured. The paired stills show clock 100 s on High, at zooms 0.05, 0.42 and 0.80, with chart ink and HUD hidden.

The 1280 × 720 storm film uses 120 fixed steps of 1/30 s and H.264 encoding. A second render on the same Intel driver reproduced all 120 source frames byte for byte.

## Ten-minute moving sail

On the same Intel workstation, a scripted High production sail ran at 1920 × 1080, DPR 1 in headless Edge. It started under full sail in rough water, changed rudder and sail plan, swept from close to far zoom in a 40 kn storm, passed through night and approached the Wild Shore in daylight. Wildlife was off. The final merged run recorded 31,198 frame intervals in 600.05 s. The median was 19.5 ms, p95 22.5 ms and p99 26.0 ms. That build missed the 16.7 ms High target at 1080p. Twelve frames exceeded 50 ms, with a maximum of 144.1 ms. The earlier visual build on that route recorded 19.5 / 23.5 / 25.0 ms and three frames over 50 ms. Each build ran once with other jobs on the workstation, so these tails do not isolate the CPU sampler change.

## CPU wave sampling with hull and wildlife queries

For the preceding wave pass the compiler and GPU received twelve bands. The CPU resolves horizontal displacement by Newton iteration using the local two-dimensional Jacobian. Near a singular fold it falls back to the fixed-point correction. It stops at a 10 µm horizontal residual or seven corrections and evaluates all twelve bands at the accepted point. Only the starting prediction can omit components shorter than 18 m, with a combined worst-case horizontal displacement of 1 cm after maximum shoaling. The 32-cell cache evaluates the same quadratic B-spline and phase derivatives as the GPU's nine taps. Height-only probes leave the most recent full sample untouched, and successive full samples reuse both their result and normal objects.

The benchmark reproduces the rough-water Medium wildlife fixture at (780, −290) with eighteen shearwater flocks, 41 visible animals and 48 calls per update. It alternates sampler order in one browser process, discards ten warm-up batches and records seventy batches of twenty updates. The per-call figures are percentiles of batch means over 960 calls. The old and new sampler use identical wave amplitudes, phases, depth and probe coordinates. The Docker CPU measurements varied with competing jobs. They cover JavaScript elapsed time only.

| Browser and operation | Previous median / p95 | New median / p95 |
| --- | ---: | ---: |
| Docker Chromium, height-only call (µs) | 139.38 / 470.73 | 38.33 / 141.56 |
| Docker Chromium, full height and normal (µs) | 64.90 / 205.63 | 18.12 / 60.83 |
| Docker Chromium, entire 41-animal update (ms) | 3.135 / 19.175 | 0.905 / 4.295 |
| Windows Edge, height-only call (µs) | 22.81 / 26.04 | 6.77 / 7.71 |
| Windows Edge, full height and normal (µs) | 23.65 / 25.73 | 6.77 / 7.29 |
| Windows Edge, entire 41-animal update (ms) | 1.095 / 1.190 | 0.350 / 0.380 |

The constant-height control took 0.030 / 0.645 ms per wildlife update in Docker and 0.025 / 0.030 ms in Edge. Across 960 queries, atlas evaluations fell from 6.20 to 3.20 per call on average, with a maximum old/new height difference of 0.0069 mm. The independent WebGL probe's maximum CPU/GPU height difference was 0.39 mm on Intel and 0.25 mm on SwiftShader. The Docker p95 still exceeds the provisional 0.6 ms Medium wildlife CPU budget in this stress case. [Wildlife fixture and original control](../wildlife.md#92-budgets-per-preset-tuning-defaults-to-validate-by-profiling)

The current production-bundle fixture and command are described below.

## Directional sea and shoreline revision

The wind-sea wavelengths in descending order were 33.6, 29, 25.1, 22.8, 17.1, 13.7, 10.3 and 8.4 m. They now span 43, 32, 25.9, 20.5, 15, 11.3, 8.5 and 6.4 m. The 104, 73, 55 and 35 m swell bands retain their headings. Wind energy concentrates around the downwind heading while the swell supplies the crossing train. The wind and swell groups still normalise independently to their prescribed height variance.

The original detail bake now combines broad overlapping octaves at two orientations. The surface cross-scrolls two rotated samples. The shader accumulates the slope variance removed by the mesh filter and uses it to seed groups of distant breakers. The foam tile spans about 1.7 m, putting the two lace scales near 17 and 7 cm. The wet hull and bow share the live hull footprint with the wake mask.

### Matched views and shore agreement

Each sheet pairs the branch base and revised renderer on Edge D3D11. The hull starts at the same world pose and time in each pair. The direction and phase changes affect its visual heave and roll. The comparison includes 13 kn breeze and 40 kn storm, a sunset looking down the solar reflection, and storm at both lower presets.

The individual 848 × 477 WebPs preserve all fifteen poses per build.

The transform-feedback probe evaluates a rough-to-storm half blend at a clock of one million seconds, with a sloping bilinear seabed centred near (855678, −741094) m. Each distance has 32 direction/time samples per preset. It also draws the three corners of the actual mesh triangle containing each undisplaced point. Barycentric interpolation gives a drawn world position to compare with the CPU inverse. This quantifies the remaining faceting separately from agreement on the continuous filtered surface.

| Distance from hull (m) | Intel maximum surface error (mm) | SwiftShader maximum surface error (mm) | Intel triangle RMS (cm) | Intel triangle maximum (cm) |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 0.078 | 0.287 | 0.0034 | 0.0078 |
| 50 | 0.047 | 0.151 | 2.090 | 8.35 |
| 100 | 0.052 | 0.128 | 1.726 | 6.13 |
| 200 | 0.0064 | 0.010 | 0.440 | 2.01 |

Across all 600 continuous-surface probes, including the other sea states and depths, maximum absolute height error was 0.223 mm on Intel and 0.503 mm on SwiftShader. Maximum Euclidean normal error was 0.000108 and 0.000212 respectively. The live test waits for sixteen water draws before saving the paused frame. Both drivers restored it byte-for-byte after context loss.

Run `frontend/packages/ocean/tests/webgl.js` in the e2e container against the Vite lab. For the hardware run, use Windows Node with `PROBE_BROWSER=msedge`, `LAB_URL` set to the published lab URL and `PROBE_MODULE_BASE=/@fs/app/frontend/packages/ocean/src/` when Vite runs in Docker. The hardware probe asserts that the renderer identifies an Intel GPU.

The production Edge suite passed all 27 checks. It exercised the nine sea journeys, cross-preset horizontal motion, profile export, comparison sheets and loaded waterlines. The ten-minute sail measured wildlife off. Wildlife motion and ship buoyancy also have separate deterministic unit coverage.

### Production water-draw and frame intervals

Before uses `4823315` and after uses the renderer at `828602d`. Both static Vite production bundles ran in headless Windows Edge on Intel UHD Graphics (0x9BC4), ANGLE D3D11, at a 1920 × 1080 viewport and DPR 1. Low renders 1280 × 720, Medium and High render 1920 × 1080. The weather, clock, pose, orbital angle and sail plan match the comparison captures. Windows, Docker and other jobs shared this workstation.

Three rounds alternated build order for each preset and pose. Each navigation waited for at least 40 water draws and another 76 frames, then sampled 160 frames. A disjoint timer query sampled every fourth water draw. The water columns give the median of the three run medians and their full range in milliseconds. The frame columns give the median of the three p50 and p95 frame intervals. On this 144 Hz display, 6.9 ms is the refresh interval.

| Sea and zoom | Preset | Before water ms (range) | After water ms (range) | Before frame p50 / p95 ms | After frame p50 / p95 ms |
| --- | --- | ---: | ---: | ---: | ---: |
| Breeze 0.05 | Low | 3.95 (3.61–4.15) | 3.53 (3.33–3.69) | 9.8 / 11.8 | 9.2 / 10.9 |
| Breeze 0.05 | Medium | 9.34 (8.82–9.35) | 7.09 (7.02–7.30) | 20.5 / 23.0 | 17.8 / 20.3 |
| Breeze 0.05 | High | 13.47 (13.04–13.49) | 9.55 (9.44–9.81) | 24.9 / 28.2 | 21.0 / 24.2 |
| Breeze 0.42 | Low | 3.97 (3.82–4.16) | 3.34 (3.15–3.45) | 8.5 / 10.4 | 7.9 / 10.6 |
| Breeze 0.42 | Medium | 9.03 (8.99–9.08) | 7.44 (7.44–7.45) | 17.1 / 20.0 | 14.8 / 17.3 |
| Breeze 0.42 | High | 14.40 (13.75–14.89) | 9.96 (9.85–10.12) | 22.7 / 26.0 | 17.7 / 20.6 |
| Breeze 0.8 | Low | 3.92 (3.67–3.97) | 3.36 (3.29–3.68) | 8.2 / 10.2 | 7.6 / 9.2 |
| Breeze 0.8 | Medium | 8.80 (8.66–8.83) | 7.78 (7.54–7.85) | 16.5 / 19.5 | 14.9 / 17.3 |
| Breeze 0.8 | High | 14.50 (14.27–14.90) | 10.31 (10.25–10.38) | 22.0 / 25.4 | 17.7 / 20.5 |
| Storm 0.42 | Low | 4.33 (3.98–4.40) | 2.84 (2.79–3.29) | 8.3 / 10.1 | 6.9 / 7.8 |
| Storm 0.42 | Medium | 9.59 (8.97–9.71) | 6.74 (6.48–6.90) | 16.6 / 19.1 | 13.5 / 15.9 |
| Storm 0.42 | High | 14.75 (14.74–15.28) | 8.61 (8.45–8.68) | 21.9 / 25.2 | 15.9 / 18.6 |

At storm medium zoom High meets 16.7 ms at the median and exceeds it at p95. All three clear High poses exceed the target at the median. Low's clear-far GPU ranges overlap. The water draw improves most in storm, where directional lighting and the sky reflection both fade under overcast.

The final 600.04 s production sail on High used the same route as the earlier ten-minute measurement, at native 1080p with wildlife off. It delivered 33,619 frame intervals, 56.0 FPS, with p50 / p95 / p99 of **18.0 / 22.0 / 24.5 ms**. Five frames exceeded 50 ms and the longest was 136.3 ms. It still misses the sustained 60 FPS target. These moving-route runs were taken once per build.

Two further High runs with reversed variant order sampled 160 frames per variant. Replacing water fragment shading with a constant colour reduced the clear-close draw from 9.42 ms in both passes to 4.33–4.53 ms. Removing vertex displacement while retaining shading gave 8.15–8.35 ms. In storm at medium zoom the corresponding draws were 8.55–9.22, 3.94–4.18 and 7.72–7.73 ms. Fragment shading thus accounts for about 4–5 ms of this draw. Even the constant-colour clear-close scene reached a 16.6 ms median in one pass. Its other pass reached 14.9 ms. Changes in pixel coverage and lighting also affect these timings, so the individual differences cannot be added. The reference GPU has little headroom for full High shading when the hull fills the view.

The intermediate blocker build kept the original detail and lighting. Three paired rounds in the same 1080p storm gave baseline/candidate water-draw medians of 4.17/4.59 ms on Low, 9.63/9.78 on Medium and 14.82/15.98 on High. The two-focus grid initially offset the cheaper shaders. The final renderer spends fewer vertices in both patches, skips distant off-screen work and evaluates the broad air field and cloud lighting at mesh resolution.

To reproduce the matrix, serve each checkout's `frontend/apps/ocean-lab/dist` at its own origin after `npm run build` in `frontend`. Run Windows Node from the final `frontend` directory with `node packages/ocean/tests/benchmarkWater.js BASE_URL FINAL_URL results.json`. The timer identifies the water by the `windStrength` uniform. The crest-particle shader also has the grid centre uniform, so that uniform alone cannot identify the water draw.

### Production CPU sampler

The benchmark builds the normal Vite production entry into a temporary directory, exposing the wildlife composition arguments only in this test build. Eighteen flocks at separated positions yield 41 animals, 48 water queries and ten distinct phase-atlas cells in the measured fixture. It rotates motion, height-only and normal operations in each batch and reverses sampler order on alternate batches. Seventy measured batches follow ten warmups. Each batch contains twenty wildlife updates or 960 queries.

On Docker Chromium, the full predictor took 0.600 / 2.325 ms median / p95 per wildlife update. Restoring the old first-pass short-band skip to the same sampler gave 0.610 / 2.445 ms. Height-only medians were 11.35 and 11.15 µs, and full-sample medians were 11.25 and 11.46 µs. Maximum paired height difference was 0.0012 mm. These elapsed-time results on a busy host give no consistent benefit to retaining the extra predictor branch. The p95 exceeds the provisional 0.6 ms Medium wildlife CPU budget.

Run the current-versus-constant fixture from the repository root.

```bash
source .claude/skills/ocean-lab-verify/scripts/env.sh
"${DC[@]}" --profile lab --profile e2e run --rm --no-deps e2e node packages/ocean/tests/benchmarkSampler.js
```

An optional final argument supplies a baseline directory inside the container with its `waves.ts`, `dispersion.ts` and their local dependencies. The benchmark reports the maximum height difference as well as timings.

## Neon wave review, round one

The eight wind waves range from 6.4 to 43 m and span 76 degrees around downwind. The four swells retain their chart headings and 35–104 m wavelengths. Across wind bearings 0°, 90°, 143°, 225° and 315°, the largest wind band carries 23.1% of wind-sea energy in Rough and 26.2% in Storm. A shared, variance-normalised second harmonic steepens the leeward face. The CPU inverse, shader displacement and analytic derivatives use the same shape. High reconstructs crest compression 1.65 and 3.9 seconds in the past to leave porous foam behind the breaking lip.

The intermediate grid holds its spacing to 440 m from the camera–hull patch. At 400 m, four times the RMS of 512 sampled heights ranges from 1.21–1.33 m in Breeze, 1.76–1.91 m in Rough and 3.01–3.24 m in Storm across the five bearings and all presets. The fixture samples evenly around the hull over 27 minutes of simulated time in deep water. Unresolved crests draw from the moving wind-wave texture, whose translation follows the phase speed of a 17–37 m deep-water wave. The reflected sky uses the local facet normal. Direct crest transmission fades with daylight and sun visibility.

### Matched views and motion

The comparison uses Neon's two original sequential still sessions on Docker Chromium with SwiftShader. Each session starts at 100 seconds. Both builds use the recorded viewport, storage state, helm, orbit, camera and cumulative simulation clock. The traffic brig crosses the player's route in some late stills. The four motion clips use the separate open-water start in the recipe. Each paused image waits for the water material to draw. The calm medium compositor capture matched the in-frame canvas readback pixel-for-pixel on both builds. Low comparisons use the compositor to preserve its viewport upscaling.

| Review finding | Implementation and evidence |
| --- | --- |
| Wind energy collapses into one band | Wind wavelengths turn as a group and retain their relative spread. Across the tested headings, the largest share in Breeze is 19.0%. |
| Swells flatten and whitecaps crawl | The grid resolves intermediate waves beyond nearby traffic. Breaking packets travel with wave phase and concentrate along the wind-sea crests. |
| Rounded crests, crown foam and cyan shoulders | Asymmetric displacement, a leading breaking lip and two earlier crest samples separate active foam from residue. Solar crest transmission fades at night and under cloud. |
| Horizon glitter, weak midground and no lamp reflection | Filtered microfacet highlights receive the actual sun and moon vectors. Nearby stern lamps reflect on wave facets. |
| Calm sandpaper, vertex sky and detail scale | Small ripples weaken in light air. Facets sample the reflected sky per pixel. Pixel footprint filters the capillaries and blends lace into larger foam at distance. |
| Wake stutter, cellular foam and short trail | The bow and hull contact follow the interpolated hull every frame. Persistent churn uses an irregular bubble texture and the wake mask retains the track for up to 58 seconds. |
| Medium unused crest foam and Low pixel sparkles | Medium applies the lace texture to crests. Low broadens unresolved highlights. |
| Surf at steep rocky banks | The wet collar accounts for the projected depth gradient, including steep banks. |


A separate Edge capture followed the player for 65 seconds on a constant heading in open water. The ship reached 7.95 knots. The wake texture had at least 20% coverage 119 m astern and at least 10% at 171 m, at all three zooms. These are mask values before the shader applies lighting, foam texture and haze.

### Agreement on the sloping seabed

At one million seconds the fixture samples a turn from 2.1 to 4.2 radians halfway through the Rough-to-Storm transition. Each radius contains 96 measurements across the three presets. The triangle column compares interpolated rendered geometry to the analytic CPU inverse, including the faceting error between mesh vertices.

| Radius (m) | Intel analytic maximum (mm) | SwiftShader analytic maximum (mm) | Intel triangle RMS (cm) | Intel triangle maximum (cm) |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 0.038 | 0.200 | 0.0018 | 0.0038 |
| 50 | 0.058 | 0.160 | 3.39 | 8.84 |
| 100 | 0.038 | 0.099 | 2.75 | 10.54 |
| 200 | 0.027 | 0.064 | 2.20 | 10.04 |

Across all 600 tests, maximum analytic height error was 0.300 mm on Intel and 0.478 mm on SwiftShader. Both restored the paused storm byte-for-byte after WebGL context loss. Nine production sea journeys and the cross-preset horizontal motion test passed on Docker Chromium. After integrating the wildlife renderer and revised wind trails at `f387186`, the production build and `npm run check` passed, including 260 Vitest tests and both wildlife tooling tests. The opt-in wildlife CPU timing test was skipped.

### Production timings for this round

Edge on Windows used ANGLE D3D11 on the Intel UHD at a 1920 × 1080 viewport. Low rendered 1280 × 720, Medium and High rendered native 1080p. The baseline was `963baac` and the candidate was `f503c0f`. The water timer encloses the submitted indexed draw. Each cell reports the median of three run medians and their range. Each run warmed the scene, recorded 160 frames and timed every fourth water draw. The builds alternated in baseline/candidate, candidate/baseline, baseline/candidate order at each pose. Frame columns give the median of the three run-level p50s and p95s. The final matrix returned 2,813 completed timer queries with zero disjoint events. The host also ran other development jobs.

| Preset | Pose | Baseline water GPU ms | Round-one water GPU ms | Baseline frame p50 / p95 ms | Round-one frame p50 / p95 ms |
| --- | --- | ---: | ---: | ---: | ---: |
| Low | Breeze 0.05 | 2.66 (2.63–2.69) | 3.55 (3.50–3.84) | 7.9 / 8.8 | 8.5 / 10.0 |
| Low | Breeze 0.42 | 2.76 (2.73–2.87) | 3.87 (3.85–4.18) | 6.9 / 7.5 | 7.6 / 8.7 |
| Low | Breeze 0.8 | 2.86 (2.85–2.96) | 4.07 (4.01–4.40) | 6.9 / 8.9 | 8.0 / 9.0 |
| Low | Storm 0.42 | 2.86 (2.86–2.96) | 3.46 (2.98–3.51) | 6.9 / 7.6 | 7.0 / 7.8 |
| Medium | Breeze 0.05 | 5.72 (5.64–6.08) | 7.73 (7.29–7.75) | 16.0 / 17.2 | 17.2 / 18.6 |
| Medium | Breeze 0.42 | 6.14 (6.02–6.31) | 8.18 (7.84–8.18) | 13.5 / 17.4 | 15.3 / 18.6 |
| Medium | Breeze 0.8 | 6.29 (6.15–6.54) | 8.45 (8.04–8.45) | 13.7 / 17.5 | 14.9 / 18.5 |
| Medium | Storm 0.42 | 5.65 (5.19–5.81) | 6.28 (5.81–6.29) | 12.4 / 15.4 | 12.9 / 16.5 |
| High | Breeze 0.05 | 7.91 (7.90–7.94) | 8.70 (8.67–8.78) | 17.7 / 19.8 | 18.6 / 19.8 |
| High | Breeze 0.42 | 8.14 (7.94–8.23) | 9.10 (9.09–9.11) | 15.8 / 18.9 | 16.0 / 18.1 |
| High | Breeze 0.8 | 9.07 (8.94–9.19) | 9.41 (9.25–9.72) | 15.8 / 17.2 | 16.7 / 19.5 |
| High | Storm 0.42 | 7.32 (6.97–7.81) | 7.13 (6.79–7.60) | 14.1 / 16.1 | 14.5 / 18.3 |

Across the four measured poses, the additional water-draw cost was 0.60–1.21 ms on Low and 0.63–2.16 ms on Medium. Both resolve more distant geometry and shade the reflected sky on the water facets. On High, the three clear-day water draws cost 0.34–0.96 ms more. The storm draw fell by 0.19 ms within overlapping run ranges. The clear close whole-frame median went from 17.7 to 18.6 ms and exceeds the 16.7 ms target. Clear medium, clear far and storm reached 16.0, 16.7 and 14.5 ms respectively at the median. All four High poses exceeded the target at p95. Several Low frame medians sat at the 144 Hz refresh interval of 6.9 ms. The GPU timer reports the work attributable to the water draw.

### Ten-minute High sailing route

Edge starts paused in Rough at 17:30, wind from 315° at 24 knots, full sails, zoom 0.42, simulation time 100 seconds and wildlife off. After 90 warm-up frames, place the player at (−3000, −3200) m, heading 200° at 7 knots. Set a waypoint at (−4100, −2200) m and rudder 0.23. Resume and reset frame statistics. Apply these controls at elapsed wall-clock times. Settings carry forward between rows.

| Elapsed | Change |
| --- | --- |
| 60 s | Set rudder to −0.31. |
| 120 s | Set Storm, 40 knots, 15:00, zoom 0.05, reefed sails and rudder 0.30. |
| 240 s | Set zoom 0.8 and orbit 55°. |
| 300 s | Set Rough, 24 knots, 22:00, zoom 0.39 and orbit 0°. |
| 395 s | Set Breeze, 13 knots and 15:00. Place the player at (−12.87, −98.99) m on heading 201.87° at 5 knots. Set full sails, rudder 0.04 and zoom 0.18. |
| 480 s | Set Rough, 24 knots, 17:30, zoom 0.42, orbit −28° and rudder −0.25. |
| 600 s | Export whole-session frame statistics. |

The route and fixed-pose profiles use the reviewed renderer, before integration of the new wildlife meshes and wind trails. Both builds render at native 1920 × 1080 on High. Each route uses a fresh browser process. The final build ran twice between the two baseline runs. Our own capture and test jobs had finished before the second final run started. Other development jobs continued on the shared machine.

| Build | Run | Frames | Mean FPS | Frame p50 / p95 / p99 (ms) | Frames over 50 ms | Longest frame (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `963baac` | 1 | 37,129 | 61.9 | 16.5 / 20.0 / 22.0 | 3 | 163.8 |
| `f503c0f` | 1 | 27,120 | 45.2 | 19.5 / 43.5 / 59.0 | 635 | 223.5 |
| `f503c0f` | 2 | 31,009 | 51.7 | 17.5 / 36.0 / 54.5 | 444 | 260.4 |

Both final sessions missed the 16.7 ms median and sustained 60 FPS targets. The first averaged 45.2 FPS and the second 51.7 FPS, compared with 61.9 FPS in the completed baseline. The repeat baseline was stopped during the independent visual review. Windows reported 100% total CPU utilisation in one sample on the second final sail. The fixed-pose GPU queries isolate the water draw. The full route also includes simulation and the other scene draws, so the change in the timing tails cannot be assigned to water shading alone. An earlier intermediate renderer at `1a488ca` delivered 64.0 FPS on this route, with frame p50 / p95 / p99 of 16.0 / 19.0 / 20.0 ms.

Neon's independent review passed the crossing wind seas, close storm breaking crests, storm night, hull contact and long wake, bow spray and shore collar. The horizon line, sunset pole, missing reflections, whitecap moat and confetti also passed. The review requested another pass for glossy intermediate water, horizontal bars, distant foam breakup and lantern falloff.

## Neon wave review, round two

Neon reviewed the first round at `a3e500a`. The round-two visual reference is `863ab6d`, based on the integrated wildlife and trail changes at `f387186`. Each still uses Neon's recorded controls, viewport and cumulative simulation clock. The four open-water sequences cover sunset glitter, Rough at medium and far zoom, and breaking Storm crests at close range. The Intel reference includes 29 full-viewport stills and 84 motion frames.

Docker replayed both builds at the same poses. These sheets compare integrated main, the rejected round-one build and the round-two visual reference from left to right.

| Review finding | Change in the visual reference |
| --- | --- |
| Glossy middle distance and smooth light paths | A 3.3 m capillary tile and a rotated 19.7 m chop tile turn the reflected light. The chop contains 2–10 m waves and stays active beyond 400 m. Gusts vary the calm ripple floor. The reflected normal takes 71% of the perturbed slope. |
| Horizontal bars at 120–440 m | The fundamental fades between 0.65 and 1.55 radians per edge and the second harmonic between 0.55 and 1.35 radians at twice the frequency. An ablation in the matched far Breeze view traced the remaining rows to the grazing reflection of the chart-relative swells. Two broad moving groups bend those swells. The CPU inverse and GPU apply the same phase derivatives. The reflected face averages over larger pixel footprints at grazing angles. |
| Grey whitecap splatter and repeated foam lace | Unresolved slope energy supplies distant foam. A 6–10 m envelope breaks the fine lace across crests and wakes. Short downwind filaments scatter beside breaking groups. |
| Blended hull IDs and stern-lamp cutoff | An integer texel lookup selects the hull for analytic contact foam. Stern light follows the interpolated ship position and fades smoothly from 22 m to about 32 m. At 7.95 knots the tracked wake retained 20% coverage at 119 m astern and 10% at 171 m at all three zooms. |

At 400 m the same five-bearing, three-preset fixture measured four times RMS height of 1.24–1.34 m in Breeze, 1.78–1.90 m in Rough and 3.00–3.21 m in Storm. The largest wind band contributed 19.0%, 23.1% and 26.2% of wind-sea energy respectively.

### Agreement and restore on the round-two visual reference

Each radius includes 96 measurements on the sloping seabed halfway through a weather and heading transition. Time is one million seconds. The rendered triangle includes interpolation between its three displaced vertices.

| Radius (m) | Intel analytic maximum (mm) | SwiftShader analytic maximum (mm) | Intel triangle RMS (cm) | Intel triangle maximum (cm) |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 0.064 | 0.123 | 0.0023 | 0.0064 |
| 50 | 0.066 | 0.164 | 2.41 | 8.07 |
| 100 | 0.031 | 0.139 | 1.69 | 5.67 |
| 200 | 0.031 | 0.158 | 2.21 | 6.54 |

The largest analytic errors across all 600 samples were 0.384 mm on Intel and 0.667 mm on SwiftShader. Both restored the settled storm frame byte-for-byte after context loss. Nine sea journeys and cross-preset motion determinism passed in Docker Chromium.

### Intel High, visual reference against integrated main

Production bundles at native 1920 × 1080 ran in Windows Edge on Intel UHD through ANGLE D3D11. For each pose, the two builds ran in three alternating pairs in A/B, B/A, A/B order. Each window recorded 160 frames and timed every fourth indexed water draw after warm-up. All 936 returned queries were valid, with zero disjoints. Each triplet below gives the observations in run order. Other development jobs were active on the workstation.

| High pose | Build | Water GPU medians (ms) | Frame p50 / p95 per run (ms) |
| --- | --- | --- | --- |
| Breeze close | `f387186` | 8.57, 9.18, 8.99 | 18.8 / 21.5, 19.9 / 22.9, 19.6 / 22.0 |
| Breeze close | `863ab6d` | 12.87, 12.93, 12.60 | 23.3 / 26.7, 22.8 / 26.0, 23.2 / 25.9 |
| Breeze medium | `f387186` | 9.26, 9.31, 9.31 | 17.3 / 19.8, 17.0 / 19.5, 16.9 / 19.5 |
| Breeze medium | `863ab6d` | 14.10, 13.69, 13.56 | 21.0 / 23.5, 21.0 / 24.0, 20.6 / 23.6 |
| Breeze far | `f387186` | 9.78, 9.98, 10.28 | 17.1 / 19.4, 17.2 / 19.1, 16.7 / 19.8 |
| Breeze far | `863ab6d` | 14.45, 14.36, 14.22 | 20.8 / 23.6, 20.7 / 23.8, 21.1 / 23.5 |
| Storm medium | `f387186` | 8.35, 8.09, 7.87 | 14.5 / 16.8, 14.8 / 17.0, 14.4 / 17.0 |
| Storm medium | `863ab6d` | 10.37, 9.76, 10.48 | 16.6 / 19.0, 16.7 / 19.2, 16.9 / 20.9 |

All three clear-day poses missed the 16.7 ms target at the median. Storm reached 16.7 ms at the median and 19.2 ms at p95. Compared with integrated main, the median water-draw increases were 3.88, 4.38, 4.38 and 2.28 ms. Removing the foam path in a diagnostic copy reduced the High medium-Breeze draw from 13.72 to 9.59 ms. Flattening the chop sample reduced it to 12.34 ms. These separate substitutions change the compiled shader and their differences cannot be added. The ten-minute route above records both slower round-one sessions. This round measured the four fixed High poses.

### Native-resolution performance handoff

The visual reference at `863ab6d` cost 23.2 ms per frame in close Breeze. The optimized renderer at `9494f6f` keeps the same spectrum, 440 m grid transition, 19.7 m wind chop, 3.3 m capillaries and breakup textures. The old rectangular grid carried densely spaced rows from the hull all the way to the horizon. The new grid keeps the fine camera and hull patches, then joins successive rings with longer edges as their permitted spacing grows. The wave vertex shader computes the local spacing directly. Pixels with zero foam contribution skip the lace shading.

At a camera offset of (−85, 60) m from the hull, the High mesh fell from 50,625 vertices and 100,352 triangles to 26,381 vertices and 52,732 triangles. At the same offset, Low went from 72,200 to 42,232 triangles and Medium from 89,888 to 47,696. The topology test checks that adjacent rings share their edges on all three presets. The analytic surface and the actual triangles are checked separately below.

**Final two-build timings.** Integrated main (`f387186`) and the optimized production bundle ran three times at each pose on Intel UHD, using the native 1080p High method above. These 24 windows returned 936 water-draw queries with zero disjoints. The frame columns give the median of the three run-level p50s and p95s. The ranges show the individual run medians.

| High pose | Main frame p50 / p95 (ms) | Optimized frame p50 / p95 (ms) | Frame p50 change (ms) | Main / optimized p50 ranges (ms) | Main / optimized water GPU (ms) |
| --- | ---: | ---: | ---: | --- | ---: |
| Breeze close | 18.5 / 22.3 | 19.6 / 23.5 | +1.1 | 17.9–20.3 / 18.8–20.7 | 8.53 / 9.78 |
| Breeze medium | 16.4 / 19.6 | 16.3 / 18.3 | −0.1 | 15.9–16.7 / 16.3–16.4 | 8.96 / 9.66 |
| Breeze far | 16.2 / 19.7 | 16.4 / 18.4 | +0.2 | 16.1–16.6 / 16.2–16.5 | 9.68 / 10.20 |
| Storm medium | 14.3 / 17.5 | 13.7 / 14.8 | −0.6 | 14.0–14.5 / 13.6–13.8 | 7.88 / 7.64 |

A separate set of 36 windows alternated main, the retained mesh and an experimental 420 m transition. It returned 1,404 valid queries with zero disjoints. In pose order, main's p50s were 18.9, 16.3, 16.6 and 15.0 ms. The retained mesh measured 20.3, 17.5, 17.8 and 13.9 ms. The shorter transition measured 20.1, 17.3, 16.7 and 15.0 ms. The original 440 m transition stayed within the requested 1.5 ms of main in every pose in both comparisons. Close Breeze remains above the 16.7 ms absolute target. Only Storm met the target at p95 in the final series. The moving ten-minute route was last measured in round one, and Low and Medium have no new per-preset GPU measurements for this optimization.

The timing ledger includes all 293 recorded windows, including diagnostics and slow runs. During two earlier diagnostic series, main reached a 37.8 ms frame p50 and an experimental draw-order change reached 57.2 ms. Replacing the optical packet with an interpolated mask altered the far water in matched captures. Reducing the water render resolution would also have changed the image across the screen. The retained changes reduce mesh work at native resolution. [Per-run timings, sample counts, disjoints and long frames](wave-timings-neon-r2.csv)

**CPU and rendered surface.** The probe reconstructs the triangle containing each sample from the optimized mesh indices. Both Intel and SwiftShader passed 600 samples, including the sloping-bed crossfade at one million seconds. Each radius below contains 96 measurements.

| Radius (m) | Intel analytic maximum (mm) | SwiftShader analytic maximum (mm) | Intel triangle RMS (cm) | Intel triangle maximum (cm) |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 0.064 | 0.123 | 0.0023 | 0.0064 |
| 50 | 0.066 | 0.164 | 2.19 | 6.81 |
| 100 | 0.031 | 0.139 | 2.36 | 8.29 |
| 200 | 0.031 | 0.158 | 2.14 | 6.04 |

Across all 600 samples, the maximum analytic height errors were 0.384 mm on Intel and 0.667 mm on SwiftShader. Both restored the same paused storm image byte-for-byte after WebGL context loss.

**Matched images.** Windows Edge replayed all 29 stills at the specified viewport and simulation time. Across those pairs the median whole-image RGB RMS difference between the visual reference and the optimized build was 3.31 on a 0–255 scale. Breeze far measured 2.14, Rough far 3.23, Storm close 3.48 and Storm far 2.29. In the Breeze-far water crop at x = 142–379, y = 183–264, the standard deviation of row brightness between Gaussian scales of 1 and 8 pixels was 1.801 originally and 1.793 after optimization. This checks one location for a return of horizontal banding. All four optimized motion sequences decoded at their original frame counts and playback rates.

Nine sea journeys and the cross-preset horizontal motion test passed on the optimized production bundle in Docker Chromium. The workspace check passed with 261 Vitest tests and both wildlife tooling tests. The opt-in wildlife CPU timing test was skipped. The production build passed.

## Neon wave review, round three

Neon accepted the round-two mesh, distant swells, breakers, lighting, wakes and shoreline. The remaining defect was most visible on the near and middle water in Breeze and Rough. Reflected light traced U-shaped loops around whole wavelets. The round-three renderer is `9cac9ca`, based on integrated main `8d10b11`. Wind trails in the matched round-three views therefore include the world-anchoring change from main.

**What caused the loops.** The 19.7 m chop tile used the packet slopes to offset both of its coordinates. Finite differences on the original packet texture show that the warp alone reversed the local texture orientation in 7.9% of its texels. Reducing the coefficient from 0.54 to 0.08 brought this to zero. This diagnostic uses the unfiltered 154 m packet tile and its rotation into chop coordinates. It isolates the packet warp from the broad gust field. In a separate full-scene Intel render, the smaller warp by itself left bright, rounded folds across the foreground. In the fixed Breeze-medium foreground crop the RMS of fine luminance detail moved only from 16.74 to 16.03 levels.

The chop texture also encoded both slope axes at almost identical RMS strength. In its two slope channels, 88.6% of the variance came from wavelengths between about 2.5 and 5.2 m. The revised bake distributes the variance over three overlapping scales, with 34.6% at longer wavelengths, 41.4% in that middle interval and 24.1% at shorter wavelengths. Scaling both derivatives together preserves a crosswind slope about half the strength of the dominant slope. The stored foam-envelope and filament channels reproduce their previous bytes.

The capillary slope weight increases from 0.31 to 0.42. The chop starts at 0.52 and gains up to 0.22 as the pixel footprint grows, plus up to 0.06 in breaking seas. That retains small facets in the far view after the 3.3 m capillary tile is filtered. Reflection uses 0.58 of the perturbed normal close up and returns to 0.71 on grazing pixels with a broad footprint. The near-field GGX roughness parameter increases by up to 0.005. Comparisons with the same slope texture and the former gloss settings showed that redistributing the slopes accounted for most of the visible change. The number of texture fetches, wave-height definition and mesh topology are unchanged.

**Matched crops.** The left column in each sheet comes from the original Intel capture at `84db8ce`. The right comes from round three. Each row samples the same 386 × 143 pixels at native scale. In the Breeze-far foreground the RMS of fine luminance detail measured 2.68 levels on the rejected round-one build, 20.65 on round two and 10.27 on round three. Between the camera and the ship in Breeze medium it fell from 17.69 on round two to 6.63. On SwiftShader the same foreground measurement fell from 17.74 to 6.69 in Breeze medium and from 20.82 to 10.32 in Breeze far. These values measure contrast after subtracting a three-pixel Gaussian average. The crops show the shape of the highlights.

### Round-three Intel High timings and surface agreement

Windows Edge ran both production bundles on Intel UHD through ANGLE D3D11 at native 1920 × 1080. Each pose ran three pairs in main/candidate, candidate/main, main/candidate order on the shared workstation. After warm-up, each window recorded 160 whole frames and timed every fourth indexed water draw. All 936 returned queries were valid, with zero disjoints. The table gives the median of the three run-level p50s and p95s and the full range of frame medians. [All 24 timing windows](wave-timings-neon-r3.csv)

| High pose | Main frame p50 / p95 (ms) | Round three p50 / p95 (ms) | p50 change (ms) | Main / round-three p50 ranges (ms) | Main / round-three water GPU (ms) |
| --- | ---: | ---: | ---: | --- | ---: |
| Breeze close | 17.3 / 19.6 | 18.2 / 20.2 | +0.9 | 17.3–17.4 / 18.1–18.9 | 8.29 / 9.48 |
| Breeze medium | 15.6 / 17.1 | 16.5 / 18.1 | +0.9 | 15.4–15.8 / 16.0–16.7 | 8.81 / 9.58 |
| Breeze far | 15.0 / 17.0 | 16.0 / 17.7 | +1.0 | 14.8–15.4 / 15.9–16.3 | 9.09 / 10.18 |
| Storm medium | 13.5 / 14.7 | 13.3 / 14.5 | −0.2 | 13.2–13.7 / 13.1–13.4 | 7.56 / 7.53 |

All four poses met the 1.5 ms allowance relative to integrated main. Close Breeze remains above 16.7 ms at the median. Storm alone reached 16.7 ms at p95. This comparison covers fixed High poses. The last moving-route measurements and the Low/Medium measurements are reported in the earlier rounds.

Both Intel and Docker SwiftShader passed 600 CPU/GPU comparisons and restored the paused Storm image byte-for-byte after losing the context. At 0, 50, 100 and 200 m on the sloping bed mid-crossfade, Intel maximum analytic height errors were 0.064, 0.066, 0.031 and 0.031 mm. The corresponding RMS errors against the drawn triangles were 0.0023, 2.19, 2.36 and 2.14 cm. Across all samples the maximum analytic errors were 0.384 mm on Intel and 0.667 mm on SwiftShader.

Nine sea journeys and the cross-preset horizontal motion check passed against the production bundle in Docker Chromium. The frontend check passed with 263 Vitest tests and both wildlife tooling tests. The opt-in wildlife CPU timing test was skipped. The production build passed. A second bake reproduced all three output textures byte-for-byte.

## Breeze sea structure and the soft horizon, 16 December 2026

The [breeze look](../sea-rendering.md#breeze-sea-structure-and-the-soft-horizon-16-december-2026) changes shader arithmetic and adds one data file. No artwork was added or re-baked.

**Matched views.** The visual review rendered 33 shots on Medium and High at 1600 × 900 in Docker Chromium with software GL, before (`240cdd5`) and after (`559ce37`). All 66 pairs read back the same framing and none was refused. Differences are per-channel on a 0–255 scale.

| Shot | Preset | Pixels changed (%) | Changed by more than 8 (%) | Mean difference |
| --- | --- | ---: | ---: | ---: |
| Breeze, far zoom | Medium / High | 77.4 / 78.4 | 15.3 / 23.4 | 4.05 / 4.85 |
| Breeze, default sailing view | Medium / High | 62.2 / 62.2 | 12.1 / 15.5 | 3.63 / 4.07 |
| Breeze, chase view | Medium / High | 53.3 / 53.4 | 1.7 / 4.9 | 1.17 / 1.61 |
| Sunset, far zoom | Medium / High | 72.8 / 73.2 | 19.4 / 22.5 | 3.60 / 3.95 |
| Sunset, chase view | Medium / High | 49.6 / 50.5 | 4.4 / 7.7 | 1.37 / 1.67 |
| Venice, far zoom | Medium / High | 56.7 / 58.2 | 5.6 / 11.2 | 2.26 / 2.89 |
| Storm, reefed | Medium / High | 0 / 0 | 0 / 0 | 0 / 0 |
| Storm, hove to | Medium / High | 0 / 0 | 0 / 0 | 0 / 0 |
| Squall | Medium / High | 0 / 0 | 0 / 0 | 0 / 0 |
| Night, calm | Medium / High | 0 / 0 | 0 / 0 | 0 / 0 |

The four storm and night pairs are identical on both presets. The dusk view of Venice, where a little daylight remains, changed by a mean of 0.31 on Medium and 0.51 on High. Before the constants were chosen, a build with every new coefficient at zero reproduced the base capture of the far Breeze view on Medium byte for byte.

**Whitecap coverage.** A replay of the shader's family, crest and chop lookups over the packet and chop tiles gives the share of open water above each foam strength. It uses the top mip level and ignores the pixel footprint.

| Breaking factor | Build | Any foam signal (%) | Above 0.01 (%) | Above 0.1 (%) | Above 0.25 (%) | Above 0.5 (%) |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 0.11 | Before | 20.8 | 0.1 | 0.00 | 0.00 | 0.00 |
| 0.11 | After | 20.8 | 1.7 | 0.05 | 0.00 | 0.00 |
| 0.22 | Before | 20.8 | 10.8 | 1.20 | 0.02 | 0.00 |
| 0.22 | After | 20.8 | 11.7 | 2.75 | 1.38 | 0.84 |
| 0.32 | Before | 20.8 | 13.9 | 5.13 | 1.26 | 0.06 |
| 0.32 | After | 20.8 | 14.5 | 6.41 | 2.80 | 1.60 |

Medium returns early where the foam signal is zero, and that set is unchanged. The foam detail lookup runs above 0.01. The family field that groups the whitecaps has its median at 0.48 and its 75th and 90th percentiles at 0.60 and 0.71, so the gain between 0.62 and 0.74 reaches about a fifth of the sea.

**Counters.** Draw calls, active meshes, meshes, materials and textures matched in 65 of the 66 pairs. The dusk view of Venice on High recorded 48 draw calls before and 47 after. Rendering the new build a second time gave 48 again and moved 0.34% of that view's pixels, so this count varies between runs of one build. The same repeat reproduced the far Breeze view on High with no pixel changed.

**Not measured.** The review runs in software GL and records no frame time. The cost of this change on a real GPU has not been measured.

## Cloud shadows and sheltered whitecaps, 17 December 2026

The [cloud shadows and the sea room](../sea-rendering.md#cloud-shadows-and-sheltered-whitecaps-17-december-2026) add one baked texture, shader arithmetic and one data file. No artwork was drawn.

**The shadow tile.** `bake_cloud_shadow.py` reports how well the flat tile matches what the dome shows along the same rays, before the 70 m blur. The tile has a mean opacity of 0.51. Its mean step across the tile edge is 0.026, against 0.039 between neighbouring texels inside it, so the repeat has no seam.

| Elevation of the view ray | Correlation with the dome |
| --- | ---: |
| 60–90° | 1.00 |
| 40–60° | 0.99 |
| 25–40° | 0.92 |
| 12–25° | 0.79 |

A first version read the shadows from the water's hemisphere lookup of the same atlas. A plot of that shade over the ground showed rays fanning out from the ship, because the lookup holds a view from below. It was replaced by the tile before any commit.

**Matched views.** The visual review rendered 33 shots on Medium and High at 1600 × 900 in Docker Chromium with software GL, before (`559ce37`) and after (`4c29e1c`). All 66 pairs read back the same framing and none was refused. Differences are per-channel on a 0–255 scale.

| Shot | Preset | Pixels changed (%) | Changed by more than 8 (%) | Mean difference |
| --- | --- | ---: | ---: | ---: |
| Venice, far zoom | Medium / High | 8.87 / 7.85 | 3.08 / 3.45 | 0.89 / 0.89 |
| Dubrovnik approach | Medium / High | 11.53 / 12.64 | 7.88 / 7.97 | 1.63 / 1.69 |
| Amalfi hills from offshore | Medium / High | 27.79 / 34.72 | 22.01 / 21.83 | 4.57 / 4.66 |
| Amalfi headland | Medium / High | 10.52 / 22.15 | 9.55 / 10.25 | 2.74 / 3.13 |
| Kotor, far zoom | Medium / High | 13.47 / 13.55 | 9.60 / 9.48 | 2.04 / 2.02 |
| Breeze, far zoom | Medium / High | 13.22 / 9.87 | 4.28 / 5.04 | 0.68 / 0.64 |
| Tyrrhenian | Medium / High | 4.11 / 2.73 | 1.02 / 1.12 | 0.17 / 0.16 |
| Close chase, late afternoon | Medium / High | 2.13 / 1.81 | 0.86 / 0.88 | 0.16 / 0.16 |
| Sunlit broadside | Medium / High | 1.94 / 1.52 | 0.63 / 0.66 | 0.10 / 0.09 |
| Storm, reefed | Medium / High | 0 / 0 | 0 / 0 | 0 / 0 |
| Storm, chase view | Medium / High | 0 / 0 | 0 / 0 | 0 / 0 |
| Squall | Medium / High | 0 / 0 | 0 / 0 | 0 / 0 |
| Night, calm | Medium / High | < 0.01 / 0 | 0 / 0 | 0 / 0 |

The three storm pairs are identical on both presets, and so is the night pair on High. The night pair on Medium differs by one level in a few pixels. A review of the commit before (`dc5b786`), which shaded the water round the ship as well, changed 44–47% of the pixels of five close ship views by a mean of 1.3–8.7, because the sea beside the hull lost its sun glitter while the ship stayed sunlit. Keeping the water within 300 m of the ship in the sun brought those views back to the figures above.

**Counters.** Every pair gained one texture, the shadow tile. Active meshes, meshes and materials matched in all 66 pairs, and draw calls in 64. The dusk view of Venice on High recorded 47 draw calls before and 48 after, and the far view of Venice on High 48 before and 47 after. The same far view recorded 48 on both sides in the review of the commit before, so this count varies between runs of one build, as noted for the breeze look above.

**Not measured.** The review runs in software GL and records no frame time. The cost of this change on a real GPU has not been measured.
