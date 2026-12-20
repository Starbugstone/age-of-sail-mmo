# Journey: shader and CPU wave agreement (WebGL probe)

**Run:** `$S/webgl-probe.sh` (allow several minutes under load). Needs the Vite dev server (`lab-up.sh`); it imports the
package modules by `/@fs/` URL, so it does not run against `make lab-preview`.
**Owner and source:** `@aos/ocean`'s probe, `frontend/packages/ocean/tests/webgl.js` (described in
docs/provenance/ocean.md). The skill only wraps it; change the probe, not a copy of it.
**Relies on:** one Gerstner definition (`packages/ocean/src/waves.ts`): `waveGLSL` for the water
shader and `Spectrum.sample` on the CPU, both evaluating `dot(k, undisplaced XZ) − ω·t + phase`, with
finite-depth phase from the `PhaseAtlas` (`dispersion.ts`) and the same shoaling/breaker scale. Long
clocks upload `shaderTime(t)` and `shaderK` (whole 1024 s intervals folded in double precision).
**Calibration (2026-12-07):** with 0.05 s added to `waveSeconds` in the GLSL phase only, the probe
failed (max height error 0.229 m, normal 0.075). Clean run: 0.0004 m and 0.0002, about 9 s.

| # | What the probe does | Expected |
| --- | --- | --- |
| 1 | Compiles `shoreDepthGLSL` + `waveGLSL` in its own WebGL 2 context; transform feedback returns displaced position, normal and depth for four sea states × nine times up to 1 000 000 s × six points, over a synthetic float shore and phase atlas | shore depth matches; max height error < 4 mm, normal < 0.003; plus 384 samples around a hull at a large world origin (3 presets × radii 0/50/100/200 m × 32) whose triangle interpolation error must stay under 0.08 m RMS and 0.28 m max; prints "600 GPU samples vs inverse CPU surface" |
| 2 | Opens `/?quality=low&paused=1&sea=storm&hud=0`, loses and restores the context | The captured canvas pixels are byte-identical. The probe proceeds to the grid checks. |
| 3 | Reads the submitted ocean draw's grid centre at close and far zoom on Low, Medium and High | the full-band grid centre stays within 0.001 m of the hull at each of 12 draws (six preset selections × two zooms), and at zoom 1 the camera patch is at least 80 m out |

On High the probe also switches to rough weather, checks that light rain perturbs the
surface, then enables reduced motion. Ripples must drop to zero and swash must freeze.
Swash resumes when reduced motion is disabled. The probe prints "Synthetic float shore and
live context restoration passed." only after **all** checks finish.

## Storm ripple check

At `02f24364` the 600 samples agreed within 0.27 mm and the restored frame matched. The
grid loop then stopped at `packages/ocean/tests/webgl.js:464` with "Unexpected storm ripple
uniform at high,0,0.91". The remaining grid, light rain and reduced-motion checks did not run.

`sea=storm` sets the sky and rain. Without `windKn` the lab keeps the opening wind from
`shared/data/ocean/lab-weather.json`. Check the actual wind and breaking strength with
`$S/lab-eval.sh 'quality=high&paused=1&sea=storm&hud=0' 'return c.inspect().weather'`.
On 2026-12-20, both the default and explicit `windKn=13` gave 13 kn, `breaking` 0.335
and a High shader `rainAmount` of 0.91. With `windKn=35` the values were 35 kn,
0.743 and 0. The water renderer fades ripples out as breaking reaches 0.72
(`packages/ocean/src/ocean.ts`). The probe expects zero at the lower wind speed.

In an isolated run with the original assertions, setting `windKn=35` on the storm URL and
`windKn: 13` on the subsequent switch to rough weather let the entire probe pass, including
the grid, light rain, reduced motion and swash checks. The checked-in probe still omits
both wind settings.

The unit test `covers the horizon with joined rings of consistently wound triangles` (`ocean.test.ts`, replaced the dense-patch test in 32f0827) checks a border of at least 24 km with no open edges. The transform-feedback comparison measures the analytic surface; distant triangle interpolation and shading detail are assessed in the matched stills.

Measured 2026-12-08 at 9b51920 (main 4823315 merged), SwiftShader: max height error 0.24 mm, normal
0.00007, all six grid-centre settings passed, about 75 s at load average 30. The ocean pass
recorded 0.39 mm on Intel UHD/D3D11 and 0.25 mm on SwiftShader (docs/provenance/ocean.md).

## Waves pass: crossing seas, breaking foam, crest light, storm haze (merged 2026-12-08, 69458d7)

**What changed** (docs/sea-rendering.md, "Water under the hull and at the horizon"): twelve bands with
two crossing wind waves (25.1 and 33.6 m), a hull-centred grid with the full spectrum in the inner
24 m and per-ring band filtering further out, a crest Jacobian for breaking lips and one second of
residue, the seeded `foam.webp` breakup, crest transmission and widened glints, cloud light and
fine foam on High, storm haze that blends headlands into the rain-darkened sky. The CPU sampler
solves the hull inverse with Newton steps on the local Jacobian and caches 32 phase-atlas cells.

| # | Check | Command | Expected (measured 2026-12-08 @ 9b51920) |
| --- | --- | --- | --- |
| 1 | CPU and GPU agree on the new spectrum | `$S/webgl-probe.sh` | rows 1–3 above; height error < 4 mm (0.24 mm) |
| 2 | CPU sampler cost on the rough-water fixture | `$S/webgl-probe.sh benchmarkSampler` | 34 animals, 40 motion samples, at least four cells, per-operation median and p95 for the production sampler and a flat control |
| 3 | Paired against the sampler before the change (e94174a) | see below | `maxHeightDifferenceM` is reported, not asserted since 3ee5351 (old renderers may filter by distance differently; measured 0.0069 mm, as recorded in provenance). At load 30: `heightAt` 8.4 µs against 27.2 µs; `sample` 14.1 against 45.9 µs; update 0.41 against 1.31 ms |
| 4 | Water follows the hull through the zoom range | `$S/webgl-probe.sh` row 3; unit `npm test` (`ocean.test.ts`, `physics.test.ts`) | the grid centre stays within 0.001 m of the hull; one grid joins the hull and camera patches |
| 5 | Sea journeys still pass | `$S/run.sh journeys journeys-sea`, then `-g 'quality presets'` | as in [weather-transition](weather-transition.md), [wakes](wakes.md) and [quality-determinism](quality-determinism.md) |
| 6 | Look: storm, rough, breeze, calm and the horizon | by eye | matched before/after sheets made locally with the [full comparison set](concept-captures.md) against `storm-at-sea` |
| 7 | Storm motion | `VIEWPORT=1280x720 $S/media.sh storm-sea 120 'sea=storm&windKn=40&quality=high&zoom=0.05&windFrom=315&t=100&paused=1&hud=0&heading=28&orbit=12&hour=15&sails=reefed&reducedMotion=0'` | the ocean pass's storm-film framing (four seconds, 120 fixed steps of 1/30 s, H.264); by eye: breaking lips, residue fading behind the crest, porous foam. Not completed here: on 2026-12-08 at load average 50–60 the first High screenshot exceeded the 180 s limit; run it on a quiet host |

## Motion sample budget

The standalone sampler builds the game entry by default and expects 48 samples from
motion alone. The skill wrapper selects the fixture build and adapts that precondition in
memory. Medium reserves eight of its 48 samples for rendering
(`packages/contracts/src/wildlifeBudgets.ts`). The motion-only benchmark must use exactly
40, match the reported motion budget, pose 34 shearwaters and visit at least four cells.
The wrapper fails if the old precondition changes. Review and remove the adapter once
the standalone probe supports the fixture and current reservation directly.

Older 41-animal timings below predate this reservation. Do not compare them to the new
workload. Use the paired run for a like-for-like comparison.

Paired benchmark (row 3). The baseline modules go under the git-ignored `lab-captures/` and are bundled by Vite into the private fixture build:

```sh
base=frontend/lab-captures/sampler-baseline; mkdir -p "$base"
for m in waves dispersion; do git show "e94174a:frontend/packages/ocean/src/$m.ts" > "$base/$m.ts"; done
PROBE_TIMEOUT=900 $S/webgl-probe.sh benchmarkSampler /@fs/app/frontend/lab-captures/sampler-baseline
```

**Benchmark caveats.** Docker and SwiftShader CPU timings vary with competing jobs: the same build
gave 12.3 µs and then 8.4 µs `heightAt` medians 30 s apart. Compare only the paired run's
columns, which alternate order within one browser process. Report them as relative, not as hardware
cost. The Windows Edge figures (6.77 µs height-only, 0.35 ms per 41-animal update) and the GPU
water-draw timer queries (Low/Medium/High 2.66/4.50/7.21 ms on Intel UHD) are in
docs/provenance/ocean.md. They were produced on the Windows host by the ocean pass's own scripts
(see [profile-real-hardware](profile-real-hardware.md#recorded-runs)), not by this skill. The Docker
p95 of the whole update still exceeds the provisional 0.6 ms Medium wildlife CPU budget in this
stress case (docs/wildlife.md §9.2).

Not proved here: an FFT path on High (none was added; the Gerstner sum still feeds both the shader
and buoyancy), frame-time cost on SwiftShader (never evidence), and the look on the second
reference GPU.

