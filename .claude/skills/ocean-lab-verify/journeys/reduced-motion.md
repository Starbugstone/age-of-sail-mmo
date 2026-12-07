# Journey: reduced motion

**Run:** `$S/run.sh journeys -g 'reduced motion'` (about 10 s).
**Calibration (2026-12-07):** with the URL override ignored, "URL overrides the OS preference"
failed. Passes on the fixed code.

| # | Action | Expected |
| --- | --- | --- |
| 1 | Emulate `prefers-reduced-motion: reduce`, open `/` | `control.camera().reducedMotion` true, `.hud` has class `reduced` |
| 2 | Open `/?reducedMotion=0` (still emulated) | false: the URL wins |
| 3 | Diagnostics, tick "Reduced motion" (real click) | camera rig and state true |

Not covered: what each package does with the flag (spray, camera shake, flashing). Ocean and ship
owners should read `state.reducedMotion` and add an assertion here when they implement it.
