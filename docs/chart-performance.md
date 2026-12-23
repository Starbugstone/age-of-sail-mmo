# Mediterranean chart drawing

A chart redraw used to stroke every visible channel three times, even for a change in heading alone. Most of the time went into rasterising those wide outlines. Timing only the JavaScript call hid that cost.

The atlas and the inset now each keep one canvas for the coast and relief. A margin of 20% of the longer side, capped at 240 CSS pixels on each edge, lets that layer slide during a pan. The renderer still uses the original coastline polygons. On sheets with at least 4,096 vertices it shades the silhouette to avoid building wide joins around every bend. The main canvas draws the markers, labels, course and ship from the current view, so waypoint picking uses the same projection throughout a gesture.

During a wheel or pinch gesture the chart can scale the layer while it covers the viewport and stays within 45% of its native scale. After 120 ms without another zoom event the chart requests a native-scale draw. A large pan, a change between detailed coast and overview, or a zoom beyond the tolerance also needs a fresh layer. The map stops scheduling draws while the town or market covers it. The inset's cache uses weak keys so closing the helm does not retain its canvas.

Since 23 December 2026 a worker ([chartSheet.worker.ts](../frontend/apps/ocean-lab/src/atlas/chartSheet.worker.ts)) draws the atlas layer. On the page's own thread each fresh layer stopped the game for 0.3 to 0.45 s, twice per opening. The page now shows the last layer, stretched to its true place, until the worker sends the new one. One layer is drawn at a time; the repaint that follows asks for the next if the view has moved on. The last layer survives closing the chart, and the coast around the ship is drawn once after the helm is ready, so the chart opens on land instead of empty sea. The inset is small and stays on the page's thread. Without the worker (its file dropped by a release, or a browser without `OffscreenCanvas` 2D) the page draws the layer itself, without relief.

## Isolated Canvas 2D measurements, 13 December 2026

The review case is the lagoon at 45.430° N, 12.417° E with a 110 km horizontal span. The tests used the production chart functions from `1e3a2c8` and from the revised renderer in headless Chromium 159.0.8154.6 on an Intel Core i7-10750H, with `--disable-accelerated-2d-canvas` for both runs. The chart measured 981 × 644 CSS pixels at device pixel ratio 1. The inset measured 140 × 98. Times are milliseconds per warm redraw, reported as median / 95th percentile.

| View            | Action         | Before        | Revised     |
| --------------- | -------------- | ------------- | ----------- |
| Lagoon, 110 km  | Heading update | 334.3 / 372.9 | 5.7 / 8.7   |
| Lagoon, 110 km  | Pan            | 341.9 / 373.2 | 7.3 / 10.2  |
| Lagoon, 110 km  | Gradual zoom   | 354.9 / 420.1 | 9.1 / 10.3  |
| Basin, 4,000 km | Heading update | 296.0 / 517.9 | 14.9 / 20.2 |
| Basin, 4,000 km | Pan            | 241.9 / 314.3 | 20.5 / 22.7 |
| Basin, 4,000 km | Gradual zoom   | 349.7 / 498.7 | 31.9 / 50.8 |
| Approach, 12 km | Heading update | 50.8 / 64.3   | 7.1 / 9.6   |
| Approach, 12 km | Pan            | 41.0 / 46.3   | 13.2 / 19.8 |
| Approach, 12 km | Gradual zoom   | 40.5 / 48.8   | 12.4 / 28.0 |
| Inset, 3.4 km   | Pan            | 2.7 / 3.8     | 1.2 / 7.2   |

These are the page-thread timings from before the worker. To repeat, load the real shore and shading first with `loadCoast()` and `prepareChart()`. Centre the basin at chart origin and other views at the review position. Time `draw()` through a one-pixel `getImageData(80, 80, 1, 1)` to flush deferred raster work. For each action, warm up three times at the initial position, then record 20 draws numbered 0–19. Start at heading 2.9 radians and advance by 0.04 per draw. During pans, move east by 0.5% and north by 0.2% of the initial span per draw, or 0.04% and 0.02% for the inset. During zooms, multiply span by 0.987 per draw and set the interaction flag. No town is selected and optional overlays are off.

These measurements exclude the 3D game, input latency and the final zoom settle. Cache misses still cost time. In the same run the first lagoon draw took 606 ms before and 281 ms after, the first basin draw took 335 ms and 185 ms, and the first approach draw took 64 ms and 199 ms. The latter is a trade-off of rendering beyond the viewport. The figures describe individual runs on a shared development machine. Physical GPU performance needs a separate in-game profile.
