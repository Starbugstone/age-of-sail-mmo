# Journey: compass, helm controls, help, interface scale and keyboard

**Run:** `$S/run.sh journeys -g 'compass|helm controls|layout|keyboard'` (about 2–3 min), then
`$S/captures.sh -g 'navigation HUD|sheets'` for the 1280×720, 1920×1080 and 390×844 screenshots.
**Source:** `apps/ocean-lab/src/LabHud.vue`, `HelmControls.vue`, `ChartPanel.vue`,
`navigationPresentation.ts`, `packages/ui/src/CompassRose.vue`, `navigation.ts`; conventions in
docs/ocean-lab.md ("Navigation display"). Journeys live in `frontend/e2e/journeys.spec.ts`.

| Test (`-g`) | Proves |
| --- | --- |
| `compass` | heading text wraps to `000° N`; the wind arrow starts on the FROM side and points along the flow; points of sail (in irons … running) at five headings; the rose stays north-up when the camera orbits; waypoint diamond and bearing text; the upwind notice names both tack headings |
| `helm controls and help work on a phone` | on-screen Raise/Lower sails and steering at enlarged UI scale on a phone viewport; Help opens and Escape closes it (first Escape leaves a focused control) |
| `layout: long wind text` | at 130 % interface scale, desktop and phone: no HUD panel outside the viewport, overlapping or overflowing; Force 9 wind text fits |
| `keyboard: visible modals` | with the chart open, F3 and \` do not open diagnostics underneath and Escape closes the chart; Escape in a diagnostics control does not clear the waypoint; with the HUD hidden, M and ? open nothing but W still raises sail |
| capture `navigation HUD at <size>` | waypoint tracker and world marker visible; panels inside the viewport; `frontend/lab-captures/navigation-<size>.png` (+ `chart-390x844.png`) |

Waypoints from the 3D view, the minimap and the chart, including chart pan/zoom, keyboard picks and
the ray rejecting ships and islands, are in [waypoints](waypoints.md).

By eye in a real browser: legibility of the compass at night and in rain, the interface-scale
options at 1366×768 and on a phone, and focus outlines when tabbing through Help.
