# Journey: compass, helm controls, help, interface scale and keyboard

## Mediterranean instruments

Run `$S/run.sh journeys journeys-instruments` (3 tests; `-g 'just the helm, dial and menu'` for
the first alone). In portrait and landscape, check the six helm
buttons have unobstructed targets at least 44 px square. Only the helm, small compass, the
`quick-dock` button ("Dock at Venice") and Sailing menu remain over the water; Minimize and "Show
command panel" fold and restore the command panel, and a dock, board and undock pass keeps it. Tap Compass and wind for readings. Escape restores focus to
the menu. Open Settings for graphics quality, then Done. Plot on the inset and check the compass
mark remains visible after the menu closes. Reopen for the estimate, then cancel.
The second test surfaces fishing on the phone without the menu (`quick-fish`, "Cast nets" →
"Nets soaking"); the third opens the market ashore as a full-height ledger with a tap-to-open order
sheet (Order slip, Buy and Sell Grain, the Entrepôt tab).
This is touch emulation. Check physical safe areas separately.

**Landscape reproduction at `02f24364`.** The Edge trace passed 375 × 690 and 320 × 568,
then failed at 640 × 320. Minimize the command panel, restore it, then tap **Compass and wind**.
The readings element (`hud-wind`) is present but entirely outside the viewport. The same
assertion at `journeys-instruments.spec.ts:108` failed under SwiftShader, including when
the test ran alone. The 854 × 392 case comes after the failing step and was not reached.

## Island controls

**Run:** `$S/run.sh journeys -g 'compass|helm controls|drop anchor at Cala|layout|keyboard|wind: autopilot|wind: cosmetic'`, then
`$S/captures.sh -g 'navigation HUD'` for the 1280×720, 1920×1080 and 390×844 screenshots.
The word `keyboard` also matches `helm: raise sail` (real time, load-sensitive) and `chart: pan`,
so this filter runs 9 tests.
**Source:** `apps/ocean-lab/src/LabHud.vue`, `HelmControls.vue`, `ChartPanel.vue`,
`navigationPresentation.ts`, `packages/ui/src/CompassRose.vue`, `packages/ui/src/navigation.ts`; conventions in
docs/navigation-and-hud.md. Journeys live in `frontend/e2e/journeys.spec.ts`
and `frontend/e2e/journeys-wind.spec.ts`.

| Test (`-g`) | Proves |
| --- | --- |
| `compass` | heading wraps to `000° N`, arrow points along the flow from the wind's FROM side, and the rose stays north-up when orbiting. Port and starboard tack appear in text. The previous tack holds in irons and near dead downwind. With a waypoint, the rose shows its bearing and the upwind notice names both tack headings. (The point-of-sail line, `hud-point-of-sail`, reads "Moored", "At anchor" or a sweeps phase instead, and `hud-tack` is blank, while moored, anchored or rowing: see [helm](helm.md).) |
| `wind: autopilot` | “Port tack · Auto-tacking” when starting the upwind leg. Manual input clears the pilot status. |
| `wind: cosmetic` | Both modes show gust and lull readings. Gameplay gusts change passage speed and the gale cue. The cue holds in the 11.5–12.5 m/s band and clears below it. A gale in the mean wind still shows through a cosmetic lull. |
| `drop anchor at Cala` | The Anchor button and X key drop and weigh. The tracker reports depth refusal, setting, holding and weighing in text. The button exposes its pressed state and Raise sails is disabled while tethered. |
| `helm controls and help work on a phone` | on-screen Raise/Lower sails and steering at enlarged UI scale on a phone viewport; Help opens and Escape closes it (first Escape leaves a focused control) |
| Manual route check | At 1280×720 and 390×844 the tracker fits the current stop and total remaining distance. The compass bearing moves to the next stop and clears on arrival. Manual helm, anchor and unreachable pauses show their reason and the Resume route button. |
| `layout: long wind text` | at 130 % interface scale, desktop and phone: no HUD panel outside the viewport, overlapping or overflowing; Force 9 wind text fits |
| `keyboard: visible modals` | with the chart open, F3 and \` do not open diagnostics underneath and Escape closes the chart; Escape in a diagnostics control does not clear the waypoint; with the HUD hidden, M and ? open nothing but W still raises sail |
| capture `navigation HUD at <size>` | Current tack, waypoint tracker and world marker are visible, with panels inside the viewport. The capture directory contains `navigation-<size>.png`, `chart-<size>.png` and `chart-zoomed-<size>.png`. |

Waypoints from the 3D view, the minimap and the chart, including chart pan/zoom, keyboard picks and
the ray rejecting ships and islands, are in [waypoints](waypoints.md).

## Chart place names never overlap (merged 2026-12-08, 20b0aef)

`$S/captures.sh -g 'navigation HUD'` runs at 390×844, 1280×720 and 1920×1080. Before the page
loads it wraps `strokeText` on the chart canvas and records each painted name's ink box plus its halo
in CSS pixels. It expects every region place name to be painted, with at least 6 px between every
pair: in Fit region, one step zoomed in (positions must change), then back in Fit region (positions
identical). It saves `chart-<size>.png` and `chart-zoomed-<size>.png`. Unit
`$S/unit.sh chart.test` (`chart place names`): names that are apart stay on their anchors, a
cluster of more than five lines still finds space, and the real region stays apart at all three sizes
across the zoom range, with panning only translating the labels.

The minimap draws no place names (`labels` false in `LabHud.vue`). Not covered: names against
the player marker or the waypoint diamond (docs/navigation-and-hud.md keeps a colliding waypoint name in the
tracker instead); check by eye on the captures.

By eye in a real browser: legibility of the compass at night and in rain, the interface-scale
options at 1366×768 and on a phone, and focus outlines when tabbing through Help.
