# Journey: approach land, shoal warning, grounding

**Run:** `$S/run.sh journeys -g 'approach land'` (about 30 s; stepped simulation).
**Relies on:** chart place `wild-shore`; `WorldQuery.elevationAt`; the ship grounds where
elevation > -draft.
**Calibration (2026-12-07):** with the world removed from the sailing conditions, the journey failed
(ship reached elevation -3.07 m with draft 3.1 m). Passes on the fixed code.

| # | Action | Expected |
| --- | --- | --- |
| 1 | `approachPose(page, 'wild-shore', 700)` finds a deep-water start whose line reaches shore near the place; `setPose` there at 5 kn, full sail, paused | ship in deep water |
| 2 | `step(2)` repeatedly | "Shoal water ahead" appears before grounding; elevation under the ship never > -draft |
| 3 | until grounded | `grounded: true`, 0 kn, "Aground — turn away from the shore"; screenshot `aground.png` |
| 4 | `setHelm({rudder: 1})`, step, then rudder 0, `step(60)` | not grounded, > 0.5 kn: the ship can leave a lee shore |

World owners: keep the place id (or update `e2e/support/scenarios.ts` and this recipe). A failure
at step 1 means no deep water within 700 m of the place.
