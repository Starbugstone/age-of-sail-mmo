# Journey: helm (real keyboard input)

**Run:** `$S/run.sh journeys -g helm` (about 30 s; real time, not stepped).
**Calibration (2026-12-07):** with A/D swapped in `input.ts`, the turn check failed (heading went
-87°, expected > +3°). Passes on the fixed code.

| # | Action | Expected |
| --- | --- | --- |
| 1 | Open `/?sails=reefed`, focus the canvas, press `W` | HUD shows "Full sail" |
| 2 | Wait | `control.pose().speedKn` > 1; HUD speed number > 0.5 |
| 3 | Hold `D` | heading turns clockwise (starboard) by more than 3° |
| 4 | Press `S` twice | "Sails furled"; speed falls below 90 % |

Sailing-model owners: also run `npm test` (polar, fixed step, apparent wind). Feel and tuning are
judged by the maintainer in a real browser, not here.
