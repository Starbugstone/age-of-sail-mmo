# Journey: helm (real keyboard input)

**Run:** `$S/run.sh journeys -g 'helm: raise sail'` (about 30 s; real time, not stepped). A bare
`-g helm` matches 14 tests in 10 files on 2026-12-20 (also the anchor journey, the phone helm
controls, the upwind autopilot, the instruments, camera, factions, mobile, navigation, offline and
trolling journeys and the three Mediterranean wildlife sightings): add `journeys.spec.ts` to keep it
to this file.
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
start passes 1 kn by 10 s of simulation (8.4 kn after 5 s and 11.2 kn after 10 s on 0d66b20, with the light-air sailing wind of
07c9a12; 6.6 kn after 5 s on 6d6e34b) (`$S/lab-eval.sh 'sails=reefed&quality=low' 'c.pause();
c.resetShip(); c.setHelm({sails: "full"}); return [c.step(5).speedKn, c.step(5).speedKn]'`).
Rerun on a quieter machine before calling it a regression.

Sailing-model owners: also run `npm test` (polar, fixed step, apparent wind). Feel and tuning are
judged by the maintainer in a real browser, not here.

## Coastal anchor

Run `$S/run.sh journeys -g 'drop anchor at Cala'`. At the default 80 m spawn, click **Anchor**. Expect “Too deep to anchor (80 m)” with full sail still set. Move the brig to (0, −180), heading 090° at 8 kn in a 25 kn northerly. Set a waypoint, then press **X**. The pilot pauses, sails furl and the tracker shows “Dropping anchor”.

Step 120 seconds. Check zero sailing speed, a heading into the wind, a clear keel and a maximum distance of 60 m from the drop point. The button is pressed, the tracker (`hud-anchor`) reads “Anchored” and the point-of-sail line (`hud-point-of-sail`) reads “At anchor”, not “In irons”. Click the button to weigh. Raising sail during “Weighing anchor” has no effect (Raise sails is disabled while any anchor phase is set). After four seconds, set a westerly wind and raise sail to verify that the ship departs. Single waypoints and routes both pause with “Anchor dropped” ([waypoints](waypoints.md#plan-and-sail-a-route)). For scripted checks, `control.setAnchor(true|false)` gives the same order. `control.inspect().ship.anchor` and `__aosLab.ship.anchor` report `setting`, `holding`, `weighing` or `null`; the drawn bower, `inspect().ship.anchorVisual`, goes `stowed` → `falling` → `underwater` → `rising` → `stowed`, and the journey checks each. Unit side: `$S/unit.sh anchor.test`.

## Sweeps and port departures

Run `$S/run.sh journeys journeys-harbours`. The two-port journey checks the refusal to drop anchor beside the pier, a two-minute ride at the chart mark through a wind shift, docking alongside and casting off. Click **Row** or press **O**. The compass reads “Running out sweeps…” and then “Under oars” after five simulated seconds; the button's visible text follows the phase (“Row”, “Running out…”, “Ship oars”, “Shipping…”) while its accessible name stays “Row”. The brig pulls ahead with furled sails and answers starboard helm. Press **O** again to ship the sweeps; raising sail is a separate order (the journey calls `setHelm({sails: 'full'})`). Row is refused, and the button disabled, while anchored or docked; dropping anchor or docking with the sweeps out starts `shipping`. The rowing crew shows in `inspect().ship.crew.activities`. The level order is `control.row(true|false)` and `control.inspect().ship.rowing` reports `{phase, deployment}` with phase `stowed`, `running-out`, `rowing` or `shipping`. The HUD snapshot exposes `__aosLab.ship.rowingPhase` and keeps `__aosLab.ship.rowing` as the boolean order. Reverse the order while paused to keep that fraction. A full shipping order reads “Shipping sweeps…” for 4.5 simulated seconds.

Run `$S/unit.sh sweeps harbourLayout model.test` for the working blade heights, the berth and full swing envelope of each hull, and sweep speed and steering. Run `node ../tools/sailing/check-parity.mjs` from `frontend/` for the PHP replay (needs Node and PHP on the host; CI runs it too).
