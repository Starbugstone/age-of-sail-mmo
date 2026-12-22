# Journey: ship detail levels (LOD)

**Run:** `$S/run.sh journeys -g 'ship LOD'` (about 20 s).
**Relies on:** `@aos/ships` `createShipDetail` (`shipDetail.ts`): a dithered crossfade between
`LOD0/1/2_*` by camera distance (the player's medium level-0 fade spans 82–123 m; 68/175 m is the
High traffic band; traffic still switches hard), never level 0 at low. `inspect().ship.lod` is the
level with the most `lodCoverage`.
**Calibration:** (2026-12-07) with the medium preset's level-0 distance set to 0, step 1 failed (LOD 1 at zoom 0). Passes on the real code.

| # | Action | Expected |
| --- | --- | --- |
| 1 | Paused, medium; `setZoom(0)`, `0.5`, `1`, 3 frames each | LOD 0, 1, 2; camera distance grows |
| 2 | Preset low, zoom 0 | LOD 1 (low never uses level 0) |
| 3 | Preset high, zoom 0 then 1 | LOD 0 then 2 |

On Medium at zoom 0.63 expect only levels 1 and 2, both visible with coverage adding to one.
Go to 0.75 and back to 0.63 and compare coverage exactly. Wait for water quality to settle
after switches. High → Medium releases at least two texture targets. High again must restore
the resource counts.

Judge popping by eye in a real browser with a slow zoom sweep (mouse wheel) at each preset; the
headless run proves the switch, not that it is invisible. Traffic switches its levels
hard on its own bands (`shipDetail.ts`): at High the 68/175 m traffic band, at Low and Medium the
player's Low band (0/100 m).

## Deck crew

Merged 2026-12-09 (Astra): sailors and a captain on all three hulls, drawn in camera bands like the
hull detail. **Run:** `$S/run.sh journeys -g 'crew:'` (`journeys-sea.spec.ts`, 2 tests) and
`$S/unit.sh crew.test crewView wardrobe` (`packages/ships/src/`: haul orders, planted feet, culling;
hands on their grips, whole limbs, smooth joints and the still reduced-motion stance on every hull;
the exported garments).

| # | Action | Expected |
| --- | --- | --- |
| 1 | Paused, medium, zoom 0, calm, furled at (0, −180) | `inspect().ship.crew` `{lod: 'full', count: 8}` |
| 2 | Full sail, rudder 0.6, `step(1)`, one frame | `activities` contains `hauling`. After `step(5)` and two frames expect `patrol` and no `hauling` |
| 3 | `setAnchor(true)`, `step(18)`, `setAnchor(false)`, `step(1)`, one frame | two `capstan` |
| 4 | `setReducedMotion(true)`, one frame | every activity `idle` |
| 5 | `setZoom(1)`, three frames | `{lod: 'hidden', count: 0, activities: []}` |
| 6 | Pose on a `lateen-coaster` NPC, zoom 0, then zoom 0.35 | that NPC's `traffic[].crew` is `full` with 4, then hidden; the player's own crew `simple` with 8 |

Rowing adds the `rowing` activity ([helm](helm.md#sweeps-and-port-departures)). The look of the
figures is judged by eye on a still (`SHOT=` with `zoom=0`).
