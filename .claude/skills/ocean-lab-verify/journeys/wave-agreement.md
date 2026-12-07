# Journey: shader and CPU wave agreement

**Run:** `$S/run.sh journeys -g 'wave agreement'` (about 15 s). Needs the Vite dev server
(`run.sh`/`lab-up.sh`); against `make lab-preview` it fails with "needs the Vite dev server".
**Relies on:** one Gerstner definition (`packages/ocean/src/waves.ts`): `waveGLSL` for the water
shader and `Spectrum.heightAt` for buoyancy, spray and anything else on the CPU; both evaluate
`dot(k, undisplaced XZ) − ω·t + phase`. For long regional clocks the ocean uploads
`shaderTime(t)` and `shaderK` (whole 1024 s intervals folded into the phases in double precision).
**Calibration:** (2026-12-07) with 0.05 s added to the shader clock inside `waveGLSL`, the breeze case failed (max error 0.098 m). The unfolded-clock control runs on every pass.

| # | Action | Expected |
| --- | --- | --- |
| 1 | In the page, import the lab's own `waves.ts` (the module URL the app loaded), configure a `Spectrum` with the breeze and storm presets and the data seed | |
| 2 | Compile `waveGLSL` in a separate WebGL 2 context; transform feedback returns the displacement at 64 undisplaced points | |
| 3 | CPU `heightAt` at each displaced point, t = 100 s and t = 3 days + 123.4 s | max \|GPU − CPU\| < 1 cm for every case |
| 4 | Calibration in the same test: unfolded `k` and raw `t` at 3 days | error > 5 cm (proves the check sees phase drift) |

Unit side: `npm test` runs `packages/ocean/src/ocean.test.ts` (CPU heights and normals, phase across
clock rebases, interrupted blends, bounded buoyancy). What this journey does not prove: that the
water material binds these uniforms (read `ocean.ts`: `waveK` = `shaderK`, `waveSeconds` =
`shaderTime`), or the distance fade of displacement in `waterShader.ts` (beyond 220 m the rendered
surface is deliberately flatter than the CPU sea). SwiftShader computes in float32 like a GPU, but
a real GPU's precision is not covered.
