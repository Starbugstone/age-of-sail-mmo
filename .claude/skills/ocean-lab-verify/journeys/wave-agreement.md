# Journey: shader and CPU wave agreement (WebGL probe)

**Run:** `$S/webgl-probe.sh` (about 30 s). Needs the Vite dev server (`lab-up.sh`); it imports the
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
| 1 | Compiles `shoreDepthGLSL` + `waveGLSL` in its own WebGL 2 context; transform feedback returns displaced position, normal and depth for four sea states × nine times up to 1 000 000 s × six points, over a synthetic float shore and phase atlas | shore depth matches; max height error < 4 mm, normal < 0.003; prints "216 GPU samples vs inverse CPU surface" |
| 2 | Opens `/?quality=low&paused=1&sea=storm&hud=0`, loses and restores the context | the captured canvas pixels are byte-identical; no console error; prints "Synthetic float shore and live context restoration passed." |
| 3 | Reads the submitted ocean draw's grid centre at close and far zoom on Low, Medium and High | the centre stays within the 2 m grid snap of the ship at all six settings |

The unit tests also check that the inner 24 m of every grid has zero band filtering and that the filter spacing grows towards the outer rings. The transform-feedback comparison measures the analytic surface; distant triangle interpolation and shading detail are assessed in the matched stills.
