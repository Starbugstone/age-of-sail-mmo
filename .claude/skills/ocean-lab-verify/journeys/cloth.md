# Journey: sail and flag cloth

**Run:** `$S/run.sh journeys -g 'cloth|reduced motion'` (six tests, including the crew at rest under reduced motion and the Kraken at the strike); `-g 'cloth:'` alone runs this journey.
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

Since 89778551 the flag and the sails read the same apparent wind, built on the lifted sailing wind
(`rig.apparentWindSpeedMs`, at least 4 m/s, see [wind sailing](wind-sailing.md)); the separate
observed `flagWind` is gone. So in a true calm the flag droops but never hangs dead, and lifts further
with the ship's own head wind (2026-12-20 @ 02f24364, `windKn=0`, two frames after each `setPose`:
apparent 4 m/s and FlagDroop 0.68 at rest, 5.05 m/s and 0.53 at 6 kn). The spec also checks that a
light breeze presses the sails less than half as hard as a full one.
Unit: `cloth.test.ts` `lets the fly hang in calm, lifts it in light air and streams it in strong wind`.
| 4 | [Reduced motion](reduced-motion.md) | no cyclic luff or flag motion on the player and on NPC traffic |

Cloth trims on rendered frames from the simulation clock (`ctx.timeSec`), so a stepped test needs a
frame after each `step()`. The look (luffing when pinching, backwinding, the flag's ripple) is judged
in a real browser at close zoom and on the close-zoom capture.
