# Journey: wakes persist and fade

**Run:** `$S/run.sh journeys -g wakes` (about 30 s; stepped).
**Relies on:** `WakeField` (`packages/ocean/src/wake.ts`): each wake source records a stern
sample every 0.32 s of lab time while faster than 0.12 m/s; a sample lives 24 s, fading with age;
the history is a ring of 76 samples. `inspect().wake` counts the player's live samples.
`setPose` and `resetShip` clear wakes (teleport).
**Calibration:** (2026-12-07) with the wake lifetime raised from 24 to 240 s, step 3 failed (oldest sample 52 s). Passes on the real code.

| # | Action | Expected |
| --- | --- | --- |
| 1 | Paused, calm; `setPose` at spawn, heading 45°, 6 kn | 0 samples |
| 2 | `step(12)` | > 20 samples, oldest > 10 s; screenshot `wake-under-way.png` |
| 3 | `step(40)` | oldest ≤ 24.5 s, ≤ 80 samples (bounded) |
| 4 | Furl; `step(5)` until ≤ 0.2 kn | still > 0 samples (the wake stays behind the stopped ship) |
| 5 | `step(25)` | 0 samples: faded |

The look (foam width, churn, fade on the crests) is judged on the close-zoom capture and in a real
browser with the camera orbited astern (drag, or `?orbit=160`). Traffic wakes use the same field.
