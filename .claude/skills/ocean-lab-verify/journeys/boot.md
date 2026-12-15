# Journey: boot and URL start parameters

**Run:** `$S/run.sh smoke` (CI smoke) and `$S/run.sh journeys -g boot`.
**Preconditions:** `$S/doctor.sh` passes.
**Calibration (2026-12-07):** with `reducedMotion` ignored from the URL, the boot journey failed
(`reducedMotion` expected true); with a `console.error` at start-up, `smoke` failed on the console
error. Both pass on the fixed code.

**Mediterranean smoke.** Open `/?quality=low` on desktop. Check the Campanile asset loads,
**Dock at Venice** and the minimap appear, W sets reefed sail and speed rises above zero.
M opens the atlas with **Find ship**. The steps below use the island fixture
(`apps/ocean-lab/src/laboratory.ts` parses them with `testParams.ts`; `main.ts` boots only the game).

| # | Action | Expected |
| --- | --- | --- |
| 1 | Open `/?quality=low&zoom=0.6&orbit=20&hour=6.5&sea=rough&windFrom=270&windKn=18&x=-300&z=-1800&heading=90&sails=full&load=0.8&reducedMotion=1&t=123&paused=1&diag=1&hud=1&zoomz=3&windKnots=x` | `__aosLab.ready`; check quality, sea, hour, wind direction, load, motion preference, clock, pose and camera; `__aosLab.traffic` is not empty (NPC traffic spawned) |
| 2 | Read diagnostics | "URL: unknown parameter "zoomz"" shown; console warning, no console error |
| 3 | `control.nextFrames(10)` | `simTimeSec` still 123 (paused clock) |
| 4 | `control.setZoom(2)` | throws `RangeError` |

**Fails when:** the 3D scene does not start, any console error, a parameter is not applied or bad
input is accepted. Evidence: `frontend/test-results/` on failure.
