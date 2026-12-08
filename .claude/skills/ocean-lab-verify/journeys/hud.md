# Journey: compass, helm controls, help, interface scale and keyboard

**Run:** `$S/run.sh journeys -g 'compass|helm controls|layout|keyboard|wind: autopilot|wind: cosmetic'`, then
`$S/captures.sh -g 'navigation HUD'` for the 1280×720, 1920×1080 and 390×844 screenshots.
**Source:** `apps/ocean-lab/src/LabHud.vue`, `HelmControls.vue`, `ChartPanel.vue`,
`navigationPresentation.ts`, `packages/ui/src/CompassRose.vue`, `navigation.ts`; conventions in
docs/ocean-lab.md ("Navigation display"). Journeys live in `frontend/e2e/journeys.spec.ts`
and `frontend/e2e/journeys-wind.spec.ts`.

| Test (`-g`) | Proves |
| --- | --- |
| `compass` | heading wraps to `000° N`, arrow points along the flow from the wind's FROM side, and the rose stays north-up when orbiting. Port and starboard tack appear in text. The previous tack holds in irons and near dead downwind. With a waypoint, the rose shows its bearing and the upwind notice names both tack headings. |
| `wind: autopilot` | “Port tack · Auto-tacking” when starting the upwind leg. Manual input clears the pilot status. |
| `wind: cosmetic` | Both modes show gust and lull readings. Gameplay gusts change passage speed and the gale cue. The cue holds in the 11.5–12.5 m/s band and clears below it. A gale in the mean wind still shows through a cosmetic lull. |
| `helm controls and help work on a phone` | on-screen Raise/Lower sails and steering at enlarged UI scale on a phone viewport; Help opens and Escape closes it (first Escape leaves a focused control) |
| `layout: long wind text` | at 130 % interface scale, desktop and phone: no HUD panel outside the viewport, overlapping or overflowing; Force 9 wind text fits |
| `keyboard: visible modals` | with the chart open, F3 and \` do not open diagnostics underneath and Escape closes the chart; Escape in a diagnostics control does not clear the waypoint; with the HUD hidden, M and ? open nothing but W still raises sail |
| capture `navigation HUD at <size>` | Current tack, waypoint tracker and world marker are visible, with panels inside the viewport. The capture directory contains `navigation-<size>.png`, `chart-<size>.png` and `chart-zoomed-<size>.png`. |

Waypoints from the 3D view, the minimap and the chart, including chart pan/zoom, keyboard picks and
the ray rejecting ships and islands, are in [waypoints](waypoints.md).

## Pending merge: chart labels never overlap

Expected when it merges: at 390×844, 1280×720 and 1920×1080 no two chart place labels (and no
label and the player marker) overlap, on the minimap and in the full chart, including after Fit
region. Today `capture navigation HUD at <size>` saves `navigation-<size>.png` at all three sizes
but the open chart only at 390×844 (`chart-390x844.png`); the merging branch should add an
automated check (label boxes from the layout function, or a DOM/canvas readout) and chart captures
at the two desktop sizes. Until then, by eye: `$S/captures.sh -g 'navigation HUD|sheets'` and
`VIEWPORT=1920x1080 SHOT=chart-1920 $S/lab-eval.sh 'paused=1&chart=1' 'await c.nextFrames(3); return c.region().places.map((p) => p.id)'`
(repeat at 1280x720), then open `frontend/lab-captures/eval/chart-*.png`. Calibrate the automated
check by forcing two labels to the same anchor.

By eye in a real browser: legibility of the compass at night and in rain, the interface-scale
options at 1366×768 and on a phone, and focus outlines when tabbing through Help.
