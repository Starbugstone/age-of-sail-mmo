# Journey: WebGL context loss and restore

**Run:** `$S/run.sh journeys -g 'context loss'` (about 20 s).
**Relies on:** Babylon's built-in context restore (the engine is created without
`doNotHandleContextLost`); the lab adds no handler of its own.
**Calibration:** (2026-12-07) with the engine created with `doNotHandleContextLost: true`, the context never came back and step 2 failed. Passes on the real code.

| # | Action | Expected |
| --- | --- | --- |
| 1 | Paused, low; canvas shot | |
| 2 | `WEBGL_lose_context.loseContext()`, 0.5 s, `restoreContext()` | context no longer lost |
| 3 | 10 frames; canvas shot | same picture as before (mean abs diff < 3/255): shaders, terrain, ships, shore texture and wake texture all rebuilt; no console error; `step` still works; screenshot `after-context-restore.png` |

In a real browser the same path runs after a GPU driver reset or when the browser reclaims the
GPU; by hand, run the two `WEBGL_lose_context` calls in the devtools console.
