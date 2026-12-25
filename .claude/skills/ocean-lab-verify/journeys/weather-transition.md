# Journey: weather transitions, rain and storm

**Run:** `$S/run.sh journeys -g 'weather transition'` (about 30 s; stepped).
**Relies on:** `MarineClimate` (`packages/ocean/src/weather.ts`): a change blends every preset
value, wave amplitude and the wind over `transitionSec` (14 s, `shared/data/ocean/weather.json`)
of **lab time** with a smoothstep; a second change starts from the current blend. The lab applies a
change at once while the clock is paused (`setEnvironment(next, state.sim.paused)` in `lab.ts`).
`inspect().weather` is what the renderer uses now; `__aosLab.environment` is the target.
**Calibration:** (2026-12-07) with every change applied immediately, step 2 failed (rendered Hs already 5.9 m). Passes on the real code.

| # | Action | Expected |
| --- | --- | --- |
| 1 | Open paused at noon with `quality=medium&sea=calm&windKn=4&windFrom=315&zoom=0.4&hud=0`; canvas shot | Hs 1.26 m. The wind sets the height (`seaAtWind` in `weather.ts`), the preset the sky, rain and visibility |
| 2 | In one page task: `resume()`, `setEnvironment({sea:'storm', windKn:35, windFromDeg:225})`, `pause()` | target is storm at once; rendered Hs has not jumped |
| 3 | `step(7)` (half the transition) | Hs within 0.6 m of the calm/storm mid-point; precipitation 0.2–0.7; wind direction within 15° of the mid-point |
| 4 | Interrupt: back to calm the same way | no jump (< 0.3 m); `step(7)`: between the interrupted value and calm; `step(14)`: calm |
| 5 | Storm (35 kn), `step(15)`, 3 frames | Hs 6.54 m (35 kn), visibility = storm preset; rain mesh enabled; canvas differs from calm (mean abs diff > 4/255); screenshot `storm.png` |
| 6 | Paused `setEnvironment({sea:'calm', windKn:4})` | applies at once: Hs 1.26 m, rain off after two frames. With `sea` alone the rain stops but the 35 kn wind keeps the sea at 6.54 m |

The older [weather-time](weather-time.md) journey covers the diagnostics controls and day/night.
Judge the look (sky, clouds, rain streaks, whitecaps) on the storm and sunset sheets of the
[concept captures](concept-captures.md) and in a real browser: switch sea state in the diagnostics
panel with the clock running and watch the 14 s blend. For the shared Mediterranean, inspect the [admin weather map](backend-movement.md#admin-weather-map)
and the `plan.wind` returned on join. With an empty weather store expect `source` to be
`fallback` and `stale` true. With cached observations check the source and wind at the
captain's position. A point on the map alone does not establish that MET data arrived.

The full journeys suite runs the indexed-draw probe on Medium across the weather blend, dusk, night and the return to daylight. To run it independently, use the same probe:

```sh
VIEWPORT=640x360 $S/lab-eval.sh 'paused=1&quality=medium&sea=calm&hour=12&hud=0&wildlife=off' "$(cat "$S/evals/water-transitions.js")"
```

All 455 frames must draw the water once, using one water program and zero new water program links.
Allow ten minutes on SwiftShader (601 s on 2026-12-24); the result is printed only at the end.

## Weather cycle

**Run:** `$S/run.sh journeys journeys-weather` (2 tests) and `$S/unit.sh weatherCycle`.
Without `sea`, `windFrom` or `windKn` in the URL, `apps/ocean-lab/src/weatherCycle.ts` plays
`shared/data/ocean/lab-weather.json` (period 1080 s) on simulation time; legs blend over their own
lengths, not the 14 s `transitionSec`. The `diag-weather-cycle` checkbox is on by default, survives a
`diag-hour` change, and a wind control or `setEnvironment({sea})` unchecks it. `control` has no
hook to re-enable it: tick the checkbox. The cycle belongs to the island fixture. Shared Mediterranean movement uses regional wind at each plan start.
