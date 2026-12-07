# Journey: reduced motion

**Run:** `$S/run.sh journeys -g 'reduced motion'` (about 2 min; three tests in two specs).
**Calibration (2026-12-07):** with the URL override ignored, "URL overrides the OS preference"
failed. Passes on the fixed code.

| # | Action | Expected |
| --- | --- | --- |
| 1 | Emulate `prefers-reduced-motion: reduce`, open `/` | `control.camera().reducedMotion` true, `.hud` has class `reduced` |
| 2 | Open `/?reducedMotion=0` (still emulated) | false: the URL wins |
| 3 | Diagnostics, tick "Reduced motion" (real click) | camera rig and state true |

**Across ocean, ships and camera** (`journeys-sea.spec.ts`; calibration: with the particles ignoring the flag, step 5 failed ("no rain particles"), 2026-12-07):

| # | Action | Expected |
| --- | --- | --- |
| 4 | Paused storm, 30 kn, reefed, 6 kn under way, reduced motion off | `inspect().effects`: rain on, ≥ 1 spray mesh; player cloth morph weights swing > 0.05 across 8 × (`step(0.25)` + frame) |
| 5 | `setReducedMotion(true)` | rain off, 0 spray; cloth swing < 0.02 (no luff or flag cycle) |
| 6 | Clock running 6.4 s each way, sampling `camera().targetY` | range with reduced motion < 50 % of the normal range |
| 7 | NPC traffic under reduced motion: a visible vessel's cloth across the same steps | swing < 0.02. Regression for a bug found 2026-12-07 (traffic passed no `reducedMotion` to `updateRig`); main fixed it when `@aos/ships` began reading `ctx.reducedMotion` |

Not covered: camera shake and flashing (none implemented), and whether the reduced scene still
reads well; judge that in a real browser with the OS setting on.
