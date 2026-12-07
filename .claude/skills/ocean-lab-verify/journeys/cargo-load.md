# Journey: cargo load

**Run:** `$S/run.sh journeys -g cargo` (about 1 min; stepped).
**Relies on:** `@aos/sailing-model` (`currentDraft`, mass ratio → target speed, acceleration and
yaw response; see docs/ship-physics.md §2) and the cosmetic buoyancy draft offset
(`createBuoyancy(spec, sampler, draftLoaded − draftEmpty)`).
**Calibration:** (2026-12-07) with the buoyancy draft range passed as 0, the heave check failed (laden −0.0008 m, needed < −0.50 m). Passes on the real code.

| # | Action | Expected |
| --- | --- | --- |
| 1 | Paused, calm, wind 315° 13 kn; `setLoad(0)`; spawn, heading 45° (beam reach), full sail; `step(45)` then 20 × `step(1)` sampling `inspect().ship.heaveM`; rudder 1, `step(8)` | empty: draft, speed, mean heave, turn |
| 2 | Same with `setLoad(1)` | draft +0.5 m or more; mean heave lower by more than 0.5 m; speed below 97 % of empty; turn below 95 % of empty |
| 3 | Diagnostics `diag-load` slider to 0.25 (real input) | `loadFraction` 0.25 |

What this does not prove: mass-driven draft, trim or list from cargo placement, and slower
response to swells. Those are the proposal in docs/ship-physics.md and the
`t3/buoyancy-collision-shallows` branch (TODO rows in SKILL.md).
