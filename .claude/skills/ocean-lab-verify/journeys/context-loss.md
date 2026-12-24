# Journey: WebGL context loss and restore

**Run:** `$S/webgl-probe.sh` (step 2 of the [wave-agreement probe](wave-agreement.md)).
**Relies on:** Babylon's built-in context restore (the engine is created without
`doNotHandleContextLost`); what Babylon cannot restore listens to
`onContextRestoredObservable`: the painted clouds (`skyBake.ts`), partly updated instance buffers (`batches.ts`), the
cloth and timber maps (`surfaceMaps.ts`).
**Calibration (2026-12-07):** with `doNotHandleContextLost: true` on the lab engine, the context
is never restored. Since 2026-12-08 `webgl.js` rejects after `PROBE_RESTORE_TIMEOUT_MS` (default
30 000) with "WebGL context not restored within … ms"; `webgl-probe.sh` keeps `PROBE_TIMEOUT`
(default 240 s, exit 124) as the outer guard for any other hang. Passes on the real code.
On 2026-12-24 it caught land and clouds that stayed away after a restore (in the game, clouds only, for half a minute).

| # | Action | Expected |
| --- | --- | --- |
| 1 | `/?quality=low&paused=1&sea=storm&windKn=35&hud=0`; wait for at least 16 water draws, wait for scene materials, then four identical frames (three consecutive matches); canvas shot | |
| 2 | `WEBGL_lose_context.loseContext()`; restore 300 ms after `webglcontextlost`; wait for `webglcontextrestored`; 12 frames, then 4 more at a time until the image matches or `PROBE_RESTORE_TIMEOUT_MS` runs out | canvas byte-identical to step 1: shaders, terrain, ships, shore, phase and wake textures all rebuilt; no console error |

In a real browser the same path runs after a GPU driver reset or when the browser reclaims the
GPU; by hand, run the two `WEBGL_lose_context` calls in the devtools console.
