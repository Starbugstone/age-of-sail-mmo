# Ocean art and rendering

The cloud and water artwork was created for this project by the ocean implementation agent. The repository's concept illustrations served as visual references. No third-party imagery was sampled. The maintainer has not selected a reuse licence.

| Runtime asset | Source and authoring process | Use |
| --- | --- | --- |
| `frontend/packages/ocean/art/cloud-light.webp` | `bake.py` in the same directory traces a seeded 3D density field and two light paths with NumPy, SciPy and Numba. Pillow writes the lossless WebP. | The three channels store opacity and premultiplied low-sun and overhead illumination across a hemisphere. Sky and water sample the same cloud deck. |
| `frontend/packages/ocean/art/water-detail.png` | The same script filters independent periodic noise fields in frequency space using a fixed seed. | Two slope channels break up capillary highlights. The third channel varies crest and wake foam. |
| `frontend/packages/ocean/art/foam.webp` | Original project texture. `bake_foam.py` uses seeded, periodic nearest-neighbour cells and filtered noise to generate two bubble scales and a sheet-coverage channel. | Mipmapped breakup of spilling whitecaps and their residue. |
| Ocean, sun, moon, stars, rain, spray and wake | Original geometry and shaders in `frontend/packages/ocean/src`. | Animated locally from lab time and region settings. |

## Wave and weather coordinates

The twelve fixed directions and wavelengths are in `shared/data/ocean/spectrum.json`. Both GLSL and TypeScript consume the same packed wave numbers, angular frequencies, amplitudes, horizontal displacements and phase offsets. In deep water the incident phase at the undisplaced position is `kx*x + kz*z - omega*t + phase`. The time origin is the lab epoch. The CPU folds complete 1,024-second intervals into each shader phase before upload, preserving float precision across multi-day clocks. A CPU lookup in displayed coordinates inverts horizontal displacement with at most seven iterations. The incident deep-water horizontal slope budget is 0.43. A static, quadratically interpolated float atlas adds the finite-depth ray phase, shared between the CPU sampler and the vertex shader. Shoreline foam includes the depth-limited breaker contribution. See [ship physics](../ship-physics.md) for phase integration, shoaling and limits.

Weather presets allocate swell and wind-sea variance from significant wave height. Wind changes redistribute energy among existing directions. A running revision crosses to its target over 14 simulation seconds. A new revision starts at the currently interpolated values, including phase when the regional seed changes. A paused diagnostics edit previews the destination immediately. Teleporting clears the ship's wake history. Sailing through the fixed-step control records the intervening stern positions.

For a future region subscriber, accept ordered `RegionalWeatherSnapshot` revisions for the active region, convert server `effectiveAtMs` to seconds relative to the agreed regional epoch, and supply the accepted sea state, wind and wave seed to `MarineClimate.set` at that time. Clients replaying from the same prior revision use the same phase origin. Navigation takes its wind and passage speed multiplier from the logical conditions. Buoyancy reads height at the hull footprint and only changes the rendered pose.

## Rendering and verification

| Quality | Water vertices | Water triangles |
| --- | ---: | ---: |
| Low | 6,161 | 12,240 |
| Medium | 14,337 | 28,544 |
| High | 30,337 | 60,480 |

One opaque water draw and one sky draw share the main framebuffer. On Medium and High, wet weather adds one rain draw, each moving ship can add a bow spray draw, and breaking crests in a strong breeze can add one shared spray draw. Reduced motion suppresses airborne particles. The wake is a 256-square single-channel texture, updated at most ten times per simulated second during steady pursuit. Each source retains at most 76 stern samples. There are no auxiliary render targets, planar reflection passes or runtime GPU readbacks. Static region elevation is sampled in the vertex shader. Until the world supplies its elevation texture, the lab samples its seabed query once onto a 256-square float grid. Both textures use increasing world Z for increasing V.

The package's WebGL probe compares actual displaced vertex positions and analytic normals from the production wave function against inverse CPU queries. It covers four sea states, 216 phased samples up to 1,000,000 seconds including a clock-rebase boundary, both coordinate signs, points on either side of the atlas edge, a synthetic float shore and a context-loss/restore cycle. The tolerance is 4 mm of height and 0.003 Euclidean normal error. Across those samples, maximum height error was 0.39 mm on Intel UHD/D3D11 and 0.25 mm on SwiftShader. The probe also checks the actual hull-centred water draw at close and far zoom on each quality preset. Triangle interpolation, far-field geometric attenuation and cosmetic ripple normals are outside that analytic tolerance.

Run the probe from the repository root with the skill's lab running:

```bash
source .claude/skills/ocean-lab-verify/scripts/env.sh
"${DC[@]}" --profile lab --profile e2e run --rm --no-deps e2e node packages/ocean/tests/webgl.js
```

Profile the reference GPUs at native resolution while sailing, changing zoom, crossing a weather front and approaching a coast. Compare vertex cost at high zoom, water fragment cost at grazing angles, alpha overdraw during rain, wake upload cost and frame-time tails over a ten-minute sail.

## Wind on the water and shore

The chart-hatch captures and measurements below record the old assist. The maintainer replaced it with [wind trails](../art-and-sailing.md#wind-trails) on 2026-12-08.

The renderer reads effective true wind from `FrameContext.wind` and uses environment wind when the ocean runs on its own. Wind bearings run clockwise from north and describe where the air comes from. Cat’s-paws, chart ink, rain and spindrift travel toward the opposite bearing. The rig continues to use apparent wind.

The water fragment shader reuses the project’s original `water-detail.png` slope and froth channels. A procedurally staggered field of tapered gust footprints modulates capillary normals, roughness and colour. Their world-space translation accumulates in simulation time, with travel proportional to the current wind speed. Gusts strengthen the contrast, heavy breaking attenuates it, and reduced motion holds the translation and fades the footprint. Wind-aligned spume starts at 10.8 m/s (Beaufort 6). Features share the water pass and its existing texture samplers.

| Preset | Surface | Maximum airborne quads | Shore foliage |
| --- | --- | --- | --- |
| Low | Cat’s-paws and spume | 0 | Still |
| Medium | Cat’s-paws and spume | 470 rain, 40 per bow (200 across all bows), 90 shared crest spray | Still |
| High | Cat’s-paws, spume and longer foam windrows | 750 rain, 70 per bow (350 across all bows), 160 shared crest spray | Up to 0.5 m of downwind crown deflection, with fixed roots |

World-space rain wraps at the boundary of its viewing volume. Bow spray mixes hull-driven ejection with downwind drag. Crest droplets share launch sites on the displaced ocean, with opacity gated by local crest compression and water depth. Shore foliage uses bounded vertex deformation in the vegetation material. Reduced motion keeps the shore still. Chimney smoke awaits a port with chimney emitters.

The optional chart assist starts off at the ocean-system boundary. It uses 144 thin instances of one ink-and-parchment arrow quad, wrapped around the focus ship in world space. Arrowheads show the direction of air travel. Static mode holds the anchors, and reduced motion also holds them if animated mode is requested. Both modes sample the water surface. On a first voyage the HUD requests animated ink, or static ink under reduced motion. Dismissal in Help persists across a reload.

The HUD-to-renderer probe uses a fresh browser profile, operates the Help buttons and inspects the actual WebGL instanced draw. It checks downwind translation after one simulated second, stationary anchors under reduced motion, and the difference in water pixels before and after dismissal. With the verification lab running and its project and port exported, run it from the repository root.

```bash
source .claude/skills/ocean-lab-verify/scripts/env.sh
"${DC[@]}" --profile lab --profile e2e run --rm --no-deps e2e node packages/ocean/tests/windAssist.js
```

See the [zoom and sea-state comparison](captures/wind-water.webp), [storm, shore, assist and gust comparison](captures/wind-effects.webp) and [WebGL measurements](wind-visuals.json). The captures use the existing lab region and original project concept art. The three-second direction-reading score and sustained frame times on the reference GPUs require maintainer trials.

In the paused storm benchmark (960 × 540 viewport, camera zoom 0.42), Low, Medium and High submitted 10, 17 and 18 draws with the assist off. Enabling it added one instanced draw and 288 triangles at each preset. All three kept 37 textures and zero render-target textures. A one-second lab step at 30 kn moved both patch and animated hatch coordinates 6.482 m downwind. Reduced motion held both coordinates fixed. At the shore, the canopy shader received an eastward bend for a 13 kn westerly on High and zero bend on Medium, Low and reduced motion.

At far zoom the calm-water signature is subtle. Since 2026-12-08 reduced motion keeps 62 % of the footprint contrast (was 48 %) and prints the static hatches 1.3 times darker; whether that passes the three-second reading test is still a maintainer trial. In the storm comparison, whitecaps carry more contrast than the airborne spray and rain. The captured gust pair keeps the viewpoint and simulation time fixed so differences in the water can be inspected at full size.

## Concept-art polish pass (2026-12-08)

A final review compared every capture sheet with its concept image and tuned materials, light and foam. No asset, texture or wave parameter changed; breeze cloud cover went from 0.56 to 0.47 in `shared/data/ocean/weather.json`. Each image is the lab before (left) and after (right) at the same paused scenario from `frontend/e2e/support/scenarios.ts`, software WebGL, High preset.

| Scenario | What changed | Image |
| --- | --- | --- |
| Sunset, close | Amber band and warmer cloud lights, warm sky light on canvas, blue-violet range instead of grey, quieter wind hatches | [sunset](captures/polish-sunset.webp) |
| Storm, close | Range hidden by 1.5 km visibility, charcoal deck, darker horizon and ambient light, contact foam at low speed | [storm](captures/polish-storm.webp) |
| Far zoom at sunset | Hatch size and opacity, whitecap families, range colour | [far zoom](captures/polish-far-zoom.webp) |
| Close chase | Camera aims at 6.5 m instead of 9 m so the stern clears the helm bar; fuller canvas at 13 kn | [close zoom](captures/polish-close-zoom.webp) |
| Phone chart at Fit region | Place names no longer share a line | [chart](captures/polish-chart-phone.webp) |

Still short of the concept art, by eye: storm wave faces are regular and sharp-crested (the Gerstner set, shared with buoyancy, was left alone); sails have no seam or shadow detail at close range; night has no lantern or town reflections on the water; clouds are a single painted layer. Colour and foam were judged in SwiftShader only and need a look on the reference GPUs.

## Storm horizon diagnosis

The distant sierras were disabled at the storm's 1,500 m visibility. Hiding the ocean draw left the grey ridge visible. Hiding just the coastal terrain draw removed it. In a 960 × 540 capture, 21,475 pixels in the top 125 rows changed by at least 8 of 255 RGB levels on average when the coast was hidden. Across those pixels, hiding the coast changed the baseline by 33.2 levels on average, and the finished image by less than 0.01. [Matched horizon isolation](captures/waves-horizon.webp)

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

The completed water draw added 0.74, 1.43 and 2.97 ms respectively in this pose. The three Low baseline medians ranged from 1.46 to 2.17 ms and the completed Low medians ranged from 2.10 to 2.95 ms. Differences of a few hundredths of a millisecond are below the resolution of this comparison. The water timer excludes terrain and sky draws. The lab's `frameStats()` also recorded the render-loop intervals for the complete scene.

| Preset | Baseline frame p50 / p95 (ms) | Completed frame p50 / p95 (ms) |
| --- | ---: | ---: |
| Low | 6.9 / 7.4 | 6.9 / 7.2 |
| Medium | 7.0 / 8.4 | 7.4 / 9.6 |
| High | 7.7 / 9.8 | 10.4 / 12.4 |

After merging the grounding and wildlife work and optimising the CPU sampler, a second three-round paired run rechecked the original build against the merged production build at the same camera. The baseline and merged water-draw medians were 2.76 → 3.18 ms on Low, 3.15 → 4.43 ms on Medium and 4.14 → 7.41 ms on High. The corresponding render-loop p50/p95 values were 6.9/7.3 → 6.9/7.3 ms, 7.0/7.4 → 7.2/8.4 ms and 7.2/9.1 → 10.8/12.6 ms. Low had the widest run-to-run spread, from 1.92 to 3.46 ms at baseline and 2.22 to 3.35 ms on the merged build.

These measurements cover the fixed camera and hardware above. The full-screen comparison across browsers and presets, mobile GPUs and the second reference workstation remain unmeasured. The paired stills show clock 100 s on High, at zooms 0.05, 0.42 and 0.80, with chart ink and HUD hidden. [Calm](captures/waves-calm.webp) · [Breeze](captures/waves-breeze.webp) · [Rough](captures/waves-rough.webp) · [Storm](captures/waves-storm.webp)

The 1280 × 720 storm film uses 120 fixed steps of 1/30 s and H.264 encoding. A second render on the same Intel driver reproduced all 120 source frames byte for byte.

## Ten-minute moving sail

On the same Intel workstation, a scripted High production sail ran at 1920 × 1080, DPR 1 in headless Edge. It started under full sail in rough water, changed rudder and sail plan, swept from close to far zoom in a 40 kn storm, passed through night and approached the Wild Shore in daylight. Wildlife was off. The final merged run recorded 31,198 frame intervals in 600.05 s. The median was 19.5 ms, p95 22.5 ms and p99 26.0 ms. Twelve frames exceeded 50 ms, with a maximum of 144.1 ms. The earlier visual build on that route recorded 19.5 / 23.5 / 25.0 ms and three frames over 50 ms. Each build ran once with other jobs on the workstation, so these tails do not isolate the CPU sampler change.

## CPU wave sampling with hull and wildlife queries

The compiler and GPU still receive twelve bands. The CPU resolves horizontal displacement by Newton iteration using the local two-dimensional Jacobian. Near a singular fold it falls back to the fixed-point correction. It stops at a 10 µm horizontal residual or seven corrections and evaluates all twelve bands at the accepted point. Only the starting prediction can omit components shorter than 18 m, with a combined worst-case horizontal displacement of 1 cm after maximum shoaling. The 32-cell cache evaluates the same quadratic B-spline and phase derivatives as the GPU's nine taps. Height-only probes leave the most recent full sample untouched, and successive full samples reuse both their result and normal objects.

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

To repeat the paired CPU benchmark, start the verification skill's development lab, then run these commands from the repository root. Omit the final module path for a current-versus-constant run.

```bash
source .claude/skills/ocean-lab-verify/scripts/env.sh
base=frontend/lab-captures/sampler-baseline
mkdir -p "$base"
for module in waves dispersion; do
  git show "e94174a:frontend/packages/ocean/src/$module.ts" > "$base/$module.ts"
done
"${DC[@]}" --profile lab --profile e2e run --rm --no-deps e2e \
  node packages/ocean/tests/benchmarkSampler.js /@fs/app/frontend/lab-captures/sampler-baseline
```

## Directional sea and shoreline revision

The wind-sea wavelengths in descending order were 33.6, 29, 25.1, 22.8, 17.1, 13.7, 10.3 and 8.4 m. They now span 43, 32, 25.9, 20.5, 15, 11.3, 8.5 and 6.4 m. The 104, 73, 55 and 35 m swell bands retain their headings. Wind energy concentrates around the downwind heading while the swell supplies the crossing train. The wind and swell groups still normalise independently to their prescribed height variance.

The original detail bake now combines broad overlapping octaves at two orientations. The surface cross-scrolls two rotated samples. The shader accumulates the slope variance removed by the mesh filter and uses it to seed groups of distant breakers. The foam tile spans about 1.7 m, putting the two lace scales near 17 and 7 cm. The wet hull and bow share the live hull footprint with the wake mask.
