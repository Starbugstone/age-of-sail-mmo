# Journey: helm (real keyboard input)

**Run:** `$S/run.sh journeys -g helm` (about 30 s; real time, not stepped).
**Calibration (2026-12-07):** with A/D swapped in `input.ts`, the turn check failed (heading went
-87°, expected > +3°). Passes on the fixed code.

| # | Action | Expected |
| --- | --- | --- |
| 1 | Open `/?sails=reefed&quality=low`, focus the canvas, press `W` | HUD shows "Full sail" |
| 2 | Wait | `control.pose().speedKn` > 1; HUD speed number > 0.5 |
| 3 | Hold `D` | heading turns clockwise (starboard) by more than 3° |
| 4 | Press `S` twice | "Sails furled"; speed falls below 90 % |

**Load:** this journey runs in real time, and the lab clamps each frame to 0.1 s of simulation.
On 2026-12-08 at load average 50 the lab simulated 0.14 s per wall-clock second, so the 120 s
poll covered about 17 s of sailing and failed "ship gathers way" at 0.87 kn; stepped, the same
start passes 1 kn by 10 s of simulation (`$S/lab-eval.sh 'sails=reefed&quality=low' 'c.pause();
c.resetShip(); c.setHelm({sails: "full"}); return [c.step(5).speedKn, c.step(5).speedKn]'`).
Rerun on a quieter machine before calling it a regression.

Sailing-model owners: also run `npm test` (polar, fixed step, apparent wind). Feel and tuning are
judged by the maintainer in a real browser, not here.
