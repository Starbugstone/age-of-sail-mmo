# Journey: quality presets never change horizontal motion

**Run:** `$S/run.sh journeys -g 'quality presets'` (about 20 s).
**Why:** `AGENTS.md` and docs/ocean-lab.md: visual quality never changes speed, grounding or
position. Any package whose `setQuality` touches the world query, hull data or load breaks this.
**Calibration (2026-12-07):** with `setQuality('high')` changing the load, the poses differed and
the journey failed. Passes on the fixed code.

Reset once and save the starting pose. Before **each** run reopen the fixture with
`paused=1&t=0`, restore that pose at zero speed and apply the helm. Reset alone does not
rewind the forecast or traffic. After each preset change wait for `inspect().waterQuality`
to match, then render two frames before stepping.

| # | Action | Expected |
| --- | --- | --- |
| 1 | Full sail, rudder 0.3; preset low; `step(40)`; render; preset low; `step(40)` | pose A, moved > 50 m |
| 2 | Same with high then medium | pose identical to A (exact equality) |
| 3 | Same with medium then high | pose identical to A |
| 4 | Compare `profile().display.renderWidth` at low and medium | low is smaller (the presets really differ) |
