# Journey: WebGL context loss and restore

**Run:** `$S/webgl-probe.sh` (step 2 of the [wave-agreement probe](wave-agreement.md)).
**Relies on:** Babylon's built-in context restore (the engine is created without
`doNotHandleContextLost`); the lab adds no handler of its own.
**Calibration:** CALIBRATION_CONTEXT

| # | Action | Expected |
| --- | --- | --- |
| 1 | `/?quality=low&paused=1&sea=storm&hud=0`, 4 frames, canvas shot | |
| 2 | `WEBGL_lose_context.loseContext()`; restore 300 ms after `webglcontextlost`; wait for `webglcontextrestored`; 12 frames | canvas byte-identical to step 1: shaders, terrain, ships, shore, phase and wake textures all rebuilt; no console error |

In a real browser the same path runs after a GPU driver reset or when the browser reclaims the
GPU; by hand, run the two `WEBGL_lose_context` calls in the devtools console.
