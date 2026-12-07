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
| 1 | Compiles `shoreDepthGLSL` + `waveGLSL` in its own WebGL 2 context; transform feedback returns displaced position, normal and depth for four sea states × nine times up to 1 000 000 s × four points, over a synthetic float shore and phase atlas | shore depth matches; max height error < 4 mm, normal < 0.003; prints "144 GPU samples vs inverse CPU surface" |
| 2 | Opens `/?quality=low&paused=1&sea=storm&hud=0`, loses and restores the context | the canvas screenshot is byte-identical; no console error; prints "Synthetic float shore and live context restoration passed." |

Unit side: `npm test` runs `packages/ocean/src/physics.test.ts` and `ocean.test.ts`. What the probe
does not prove: that the water material binds these uniforms (read `ocean.ts`), the far-field
displacement fade in `waterShader.ts`, or a real GPU's precision (SwiftShader is float32 like a GPU,
but not every GPU).
