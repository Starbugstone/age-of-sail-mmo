# Journey: concept-art comparison

**Run** `$S/captures.sh -g 'capture [a-z-]+:|comparison sheets'` to refresh all nine scenes
and their sheets. For a single scene use `$S/captures.sh -g 'capture night:'` and inspect the
raw image. Sheets need all nine metadata files and can silently reuse old ones. Verify the SHA
and capture time before comparing. If you run Playwright directly, set `LAB_GIT_SHA` to
the checkout revision. Without it the metadata reads `unknown`.
**Output (git-ignored), under `frontend/lab-captures/`:** `<id>.png` (1600×900), `<id>.json`
(URL, pose, preset, commit), `sheets/<id>.png` (lab left, concept right, labelled, with what to
compare), `sheets/overview.png` (all pairs), `sheets/*.html` (open in a browser).
**Calibration (2026-12-07):** with chart place `wild-shore` removed, the wild-shore capture failed
("chart place not found") and the sheet test failed listing the missing capture.

Scenarios (`frontend/e2e/support/scenarios.ts`; spawn (0, −1470) in Cala Velastra; all `paused=1&t=100&quality=high`, with a fixed starting clock. Underway
scenes advance before capture and paused rain can still vary between frames):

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

The island fixture at `fa9da70` showed lit stern windows and a moon path at night.
Both shore views showed turquoise water grading into deep blue without an obvious gap.
The close approach frames a small settlement and jetty. The harbour concept has a denser
waterfront and stronger breaking surf. The chart sheet shows the island fixture.
Use [Mediterranean navigation](waypoints.md#the-mediterranean-game) to assess the real atlas.

How to judge: open `sheets/overview.png`, then each changed scenario's sheet, with your image
reader. Compare the items in the sheet's "Compare" line, at the same framing. The concepts are
targets, not engine captures; the HUD in them is illustrative. Report what is closer and what is
still missing; do not claim a match from a smaller thumbnail. If your change moves the sun path,
camera or map, retune the scenario numbers in the same change and say so.
