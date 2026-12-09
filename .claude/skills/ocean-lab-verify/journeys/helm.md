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

## Coastal anchor

Run `$S/run.sh journeys -g 'drop anchor at Cala'`. At the default 80 m spawn, click **Anchor**. Expect “Too deep to anchor (80 m)” with full sail still set. Move the brig to (0, −180), heading 090° at 8 kn in a 25 kn northerly. Set a waypoint, then press **X**. The pilot clears, sails furl and the tracker shows “Dropping anchor”.

Step 120 seconds. Check zero sailing speed, a heading into the wind, a clear keel and a maximum distance of 60 m from the drop point. The button is pressed and the tracker reads “Anchored”. Click the button to weigh. Raising sail during “Weighing anchor” has no effect. After four seconds, set a westerly wind and raise sail to verify that the ship departs. For scripted checks, `control.setAnchor(true|false)` gives the same order. `control.inspect().ship.anchor` and `__aosLab.ship.anchor` report `setting`, `holding`, `weighing` or `null`.

## Sweeps and port departures

Run `$S/run.sh journeys journeys-harbours`. The two-port journey checks the refusal to drop anchor beside the pier, a two-minute ride at the chart mark through a wind shift, docking alongside and casting off. Click **Row** or press **O**. The compass reads “Running out sweeps…” and then “Under oars” after five simulated seconds. The brig pulls ahead with furled sails and answers starboard helm. Press **O** again to ship the sweeps and make sail. The level order is `control.row(true|false)` and `control.inspect().ship.rowing` reports the phase and deployment fraction. The HUD snapshot exposes `__aosLab.ship.rowingPhase` and keeps `__aosLab.ship.rowing` as the boolean order. Reverse the order while paused to keep that fraction. A full shipping order reads “Shipping sweeps…” for 4.5 simulated seconds.

Run `$S/unit.sh sweeps harbourLayout model.test` for the working blade heights, the berth and full swing envelope of each hull, and sweep speed and steering. Run `node ../tools/sailing/check-parity.mjs` from `frontend/` for the PHP replay.
