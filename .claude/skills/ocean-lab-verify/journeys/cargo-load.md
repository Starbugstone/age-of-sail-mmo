# Journey: cargo load

**Run:** `$S/run.sh journeys -g 'cargo:'` (a bare `cargo` also runs the Mediterranean inventory and product-finder journeys; about 1 min; stepped).
**Relies on:** `@aos/sailing-model` (`currentDraft`, mass ratio → target speed, acceleration and
yaw response) and the mass-aware buoyancy solver (`createBuoyancy(spec, sampler, hull, world)`:
equilibrium draft from cargo mass); docs/ship-physics.md §9.
**Calibration:** (2026-12-07) with the buoyancy draft range passed as 0, the heave check failed (laden −0.0008 m, needed < −0.50 m). Passes on the real code.

| # | Action | Expected |
| --- | --- | --- |
| 1 | Paused, calm, wind 315° 13 kn; `setLoad(0)`; spawn, heading 45° (beam reach), full sail; `step(45)` then 20 × `step(1)` sampling `inspect().ship.heaveM`; rudder 1, `step(8)` | empty: draft, speed, mean heave, turn > 3° |
| 2 | Same with `setLoad(1)` | draft increase > 0.5 m; mean heave lower by more than 0.5 m; speed below 97 % of empty; turn below 95 % of empty |
| 3 | Diagnostics `diag-load` slider to 0.25 (real input) | `loadFraction` 0.25 |

Related: NPC laden draft and acceleration (`traffic uses`) and the per-hull load trials and
waterline sheet are in [hull contact](hull-contact.md). Not covered: trim or list from cargo
placement (not modelled; cargo is one load fraction), and the slower response to swell, which is
judged on the `loaded waterlines` capture and by hand.
