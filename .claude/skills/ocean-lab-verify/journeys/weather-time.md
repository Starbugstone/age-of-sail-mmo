# Journey: weather and time of day

## Mediterranean sky

Run `$S/run.sh journeys journeys-navigation`. The offline test sets the browser clock to
11:00 UTC on 13 December 2026 before loading Venice. Move it to 20:00 UTC without a reload.
Expect Daylight then Night. Allow the renderer to present the changed sky. The routing test
also checks the N45E012 relief response, which alone cannot validate elevation accuracy.

## Island simulation

**Run:** `$S/run.sh journeys -g 'weather and time|day cycle follows'` (a bare `-g weather` also runs the [weather transition](weather-transition.md) journey).
**Calibration (2026-12-07):** with `@aos/ocean` ignoring the hour, "night is darker than noon"
failed (night luminance 228 vs noon 228). Passes on the fixed code.

With the cycle enabled and paused, set hour 23.99 and step 1.8 seconds to 0.01.
Uncheck cycle and step two seconds. The hour holds. Recheck and step nine seconds to 0.11.

| # | Action | Expected |
| --- | --- | --- |
| 1 | Open `/?paused=1&diag=1&hour=12&sea=calm&zoom=0.4`, canvas screenshot with the HUD hidden | noon image |
| 2 | Time slider `diag-hour` to 0 (real input) | state hour 0; mean luminance < 70 % of noon |
| 3 | Hour 12, `diag-sea` = storm, wind speed 20 m/s, wind from 200° | state updated; mean absolute difference vs calm noon > 2/255 |

This proves the controls reach `@aos/ocean`, not that the result looks right: use the concept
captures for that.
