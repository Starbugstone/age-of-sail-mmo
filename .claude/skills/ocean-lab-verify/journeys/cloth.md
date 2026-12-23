# Journey: sail and flag cloth

**Run:** `$S/run.sh journeys -g 'cloth|reduced motion'` (six tests, including the crew at rest and the tuna boil under reduced motion).
**Source:** `packages/ships/src/cloth.ts` (`trimCloth`: per-hull trim history on the simulation
clock; `clothWeights`: Gather, Pressure, Backwind, LuffSin/Cos, FlagDroop, FlagWave/Return) and
`packages/ships/src/index.ts` (`updateRig`). Unit side: `packages/ships/src/cloth.test.ts`.
**Calibration (2026-12-07, after the merge):** with furled sails given a gather target of 0 in
`trimCloth`, step 2 failed ("furled sails gather", Gather 3.7e-7). Passes on the real code.

| # | Action | Expected |
| --- | --- | --- |
| 1 | Paused, medium, zoom 0, breeze, wind 315° 16 kn; spawn heading 45° (beam reach), 5 kn; full sail; 6 × (`step(1)` + 1 frame) | `inspect().ship.cloth`: Gather < 0.05, Pressure > 0.2 |
| 2 | Furled, same | Gather > 0.9, Pressure < 0.1 |
| 3 | Full sail, wind 2 kn | FlagDroop at 16 kn more than 0.3 below FlagDroop at 2 kn (the flag streams in a breeze) |
| 4 | [Reduced motion](reduced-motion.md) | no cyclic luff or flag motion on the player and on NPC traffic |

Since 387c077 the flag follows the **observed** apparent wind (`flagWind`), while the sails draw on
the lifted sailing wind (07c9a12, see [wind sailing](wind-sailing.md)). So in a true calm a ship at
rest hangs its flag and a ship under way lifts it with her own head wind (2026-12-15 @ 0d66b20,
`windKn=0`, two frames after each `setPose`: FlagDroop 1 at rest, 0.60 at 6 kn).
Unit: `cloth.test.ts` `hangs the flag in the observed calm while the sails draw on the lifted sailing wind`.

Cloth trims on rendered frames from the simulation clock (`ctx.timeSec`), so a stepped test needs a
frame after each `step()`. The look (luffing when pinching, backwinding, the flag's ripple) is judged
in a real browser at close zoom and on the close-zoom capture.
