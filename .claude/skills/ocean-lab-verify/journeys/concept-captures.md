# Journey: concept-art comparison

**Run:** `$S/captures.sh` (about 1–2 min; `-g 'night|sheets'` for a subset; always include
`sheets` to rebuild the comparison pages).
**Output (git-ignored), under `frontend/lab-captures/`:** `<id>.png` (1600×900), `<id>.json`
(URL, pose, preset, commit), `sheets/<id>.png` (lab left, concept right, labelled, with what to
compare), `sheets/overview.png` (all pairs), `sheets/*.html` (open in a browser).
**Calibration (2026-12-07):** with chart place `wild-shore` removed, the wild-shore capture failed
("chart place not found") and the sheet test failed listing the missing capture.

Scenarios (`frontend/e2e/support/scenarios.ts`; spawn (0, −1470) in Cala Velastra; all `paused=1&t=100&quality=high`, so reruns are
pixel-reproducible unless a package adds unseeded randomness):

| id | Concept | Framing |
| --- | --- | --- |
| close-zoom | sailing-close-zoom | zoom 0, orbit 20, 17.5 h, heading 250, under way |
| medium-zoom | sailing-medium-zoom | zoom 0.42, orbit 15, 18.5 h |
| far-zoom | sailing-far-zoom | zoom 0.72, orbit 10, 18.6 h |
| sunset | ocean-sunset | zoom 0.1, orbit 30, 18.8 h, no HUD |
| wild-shore | wild-shore-refined | 600 m off `wild-shore`, heading 8° to port of it, approach marked, zoom 0.32, orbit 15, 15.5 h |
| close-coastal-approach | harbour-close-approach | 350 m off `wild-shore`, approach marked, zoom 0.22, 16 h |
| night | night-sailing | zoom 0.05, orbit 40, 23 h, calm, no HUD |
| storm | storm-at-sea | zoom 0.05, 15 h, storm, 40 kn, reefed, no HUD |
| chart | navigation-market-ui | chart open with a waypoint route |

Gaps seen on the sheets (2026-12-07 @ 50c2258, by eye; refresh when you retune): the horizon now
sits in the upper fifth at every zoom, as in the concepts. Still short of the concepts: bow spray
and wake foam are thin at close zoom; the wild shore has turquoise shallows and foam but no rock
strata, wet rock or beach strip, and sparse vegetation; the night scene has the moon path but no
lit stern windows or lanterns; the storm sea is brighter than the concept with no visible rain
streaks at that framing; the chart is a plain parchment island. The sunset hour (contract: 19 h)
was not measured.

How to judge: open `sheets/overview.png`, then each changed scenario's sheet, with your image
reader. Compare the items in the sheet's "Compare" line, at the same framing. The concepts are
targets, not engine captures; the HUD in them is illustrative. Report what is closer and what is
still missing; do not claim a match from a smaller thumbnail. If your change moves the sun path,
camera or map, retune the scenario numbers in the same change and say so.
