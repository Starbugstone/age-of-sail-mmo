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

By eye in a real browser: legibility of the compass at night and in rain, the interface-scale
options at 1366×768 and on a phone, and focus outlines when tabbing through Help.
