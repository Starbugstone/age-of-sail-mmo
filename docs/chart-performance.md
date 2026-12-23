# Mediterranean chart drawing

The Mediterranean chart is an engraving made from our own data, and it must also slide like glass. Three layers make that possible, all on one canvas.

1. **The sheet.** A worker ([chartSheet.worker.ts](../frontend/apps/ocean-lab/src/atlas/chartSheet.worker.ts)) engraves the paper, coast, sea lines, hills, soundings, rhumb lines, rose, sea names and cartouche ([chartEngraving.ts](../frontend/apps/ocean-lab/src/atlas/chartEngraving.ts), over the washes of [chartPaint.ts](../frontend/apps/ocean-lab/src/atlas/chartPaint.ts)). A margin of 20% of the longer side, at most 240 CSS pixels, lets it slide during a pan.
2. **The basin.** The whole sea on one 1,760 × 1,180 sheet lies under it. A fast pan or a far zoom shows that, a little soft, and never bare paper.
3. **The marks.** Towns, prices, the course and the ship are drawn every frame from the current view ([chartDraw.ts](../frontend/apps/ocean-lab/src/atlas/chartDraw.ts), with the marks it shares with the inset in [chart.ts](../frontend/apps/ocean-lab/src/atlas/chart.ts)). The buttons over the canvas take their places from the same frame.

The page asks for the next sheet when less than half the margin is left, and when a zoom starts it asks for the sheet the zoom will land on. One sheet is engraved at a time, and a new one fades in over 140 ms. The last sheet survives closing the chart. After the helm is ready the worker prepares the basin, then the sheet round the ship, so the chart opens on a finished picture. The basin comes first because it needs no surveyed shore: on a busy machine it is there seconds earlier. At 1600 × 900 the sheet takes 9 MB and the basin 8 MB, with a second sheet during a fade. A desktop at twice the density needs 35 MB for each sheet, a phone 9 MB. These sizes are worked out from the pixel counts. Without the worker (its file dropped by a release, or a browser without `OffscreenCanvas` 2D) the page draws the sheet itself, without relief.

`WorldAtlas.vue` keeps two views. `view` is where the captain asked to be and changes at once; `seen` is what the last frame drew. The drawing eases from one to the other in 190 ms. A finger's drag and pinch are followed exactly, and a flick runs on with a 240 ms decay ([chartMotion.ts](../frontend/apps/ocean-lab/src/atlas/chartMotion.ts)). Reduced motion turns off the easing, the glide and the fade.

## How the engraving is made

- **Shore distance.** [shoreDistance.ts](../frontend/apps/ocean-lab/src/atlas/shoreDistance.ts) sweeps the land mask twice for the distance of every pixel from the shore. The coast line, the hand tint, the coloured wash and the eight sea lines are all looked up from it, so their cost does not grow with the number of bends. Wide strokes round every channel used to be the slowest part of the chart.
- **Hills.** [chartRelief.ts](../frontend/apps/ocean-lab/src/atlas/chartRelief.ts) smooths the ETOPO1 grid and hangs tapering strokes from each contour, downhill, heavier away from a light in the north-west. The lattice is tied to the ground, so a pan never moves a stroke. Strokes are filled 200 to a path: one path of 20,000 strokes took ten times as long.
- **Soundings** are the grid's depths in fathoms, 17 pixels or more from the shore.
- **Tint.** The edge of each coast takes one of five pigments by the country of its nearest port. The colours carry no meaning.

The inset uses the same washes and sea lines, on the page's thread because it is small. It is drawn only when the ship, course, ships in sight or the minute has changed what it shows.

## In the game, 23 December 2026

One run on a shared machine under heavy load, in Edge on Windows, demo builds, 1600 × 900 on Low. "Before" is `develop` at `0318937c`, measured in the same minutes. Opening is from the key to the first painted frame. The first opening also mounts the component. The new chart ran twice on RTX, so that column has two figures.

|                                            | Intel before | Intel now | RTX before | RTX now            |
| ------------------------------------------ | ------------ | --------- | ---------- | ------------------ |
| First opening, ms                          | 915          | 372       | 448        | 605, 330           |
| Later openings, ms                         | 109–115      | 107–122   | 38–52      | 35–44              |
| Panning a region, p95 / longest frame, ms  | 7.1 / 18     | 7.1 / 14  | 7.1 / 90   | 7.1 / 90, 7.1 / 14 |
| Wheel zoom, p95 / longest frame, ms        | 7.1 / 21     | 7.1 / 14  | 7.1 / 10   | 7.1 / 11, 7.1 / 14 |
| Panning the basin, p95 / longest frame, ms | 7.0 / 9      | 7.1 / 10  | 7.1 / 14   | 7.1 / 11, 7.1 / 14 |
| Page heap over the test, MB                | +11          | +59       | +62        | +28, +42           |

The first opening misses the 100 ms goal on both chips, and later ones on Intel miss it by 7 to 22 ms under this load. On a quieter machine the same day they took 98 to 101 ms. The frame of 90 ms on RTX comes and goes with both charts. The heap figures leave out the sheets themselves.

With the chart closed, an earlier run found the median processor time per frame changed by −0.4 to +0.1 ms in five of six scenes. In the sixth, Venice on RTX High, it rose from 7.0 to 8.1 ms, with 59 draws against 54. One run cannot say whether that is the chart or a different scene.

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

These are the page-thread timings from before the worker and the engraving. To repeat, load the real shore and shading first with `loadCoast()` and `prepareChart()`. Centre the basin at chart origin and other views at the review position. Time `draw()` through a one-pixel `getImageData(80, 80, 1, 1)` to flush deferred raster work. For each action, warm up three times at the initial position, then record 20 draws numbered 0–19. Start at heading 2.9 radians and advance by 0.04 per draw. During pans, move east by 0.5% and north by 0.2% of the initial span per draw, or 0.04% and 0.02% for the inset. During zooms, multiply span by 0.987 per draw and set the interaction flag. No town is selected and optional overlays are off.

These measurements exclude the 3D game, input latency and the final zoom settle. Cache misses still cost time. In the same run the first lagoon draw took 606 ms before and 281 ms after, the first basin draw took 335 ms and 185 ms, and the first approach draw took 64 ms and 199 ms. The latter is a trade-off of rendering beyond the viewport. The figures describe individual runs on a shared development machine. Physical GPU performance needs a separate in-game profile.
