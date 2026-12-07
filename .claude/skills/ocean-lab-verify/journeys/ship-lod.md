# Journey: ship detail levels (LOD)

**Run:** `$S/run.sh journeys -g 'ship LOD'` (about 20 s).
**Relies on:** `@aos/ships` `updateRig` choosing `LOD0/1/2_*` meshes by camera distance:
level 0 below 68 m (medium) or 95 m (high), never at low; level 1 below 175 / 240 / 100 m;
level 2 beyond. `inspect().ship.lod` reads which `LOD<n>_` meshes are enabled.
**Calibration:** (2026-12-07) with the medium preset's level-0 distance set to 0, step 1 failed (LOD 1 at zoom 0). Passes on the real code.

| # | Action | Expected |
| --- | --- | --- |
| 1 | Paused, medium; `setZoom(0)`, `0.5`, `1`, 3 frames each | LOD 0, 1, 2; camera distance grows |
| 2 | Preset low, zoom 0 | LOD 1 (low never uses level 0) |
| 3 | Preset high, zoom 0 then 1 | LOD 0 then 2 |

Judge popping by eye in a real browser with a slow zoom sweep (mouse wheel) at each preset; the
headless run proves the switch, not that it is invisible. Traffic uses one preset lower than the
player (high → medium, otherwise low).
