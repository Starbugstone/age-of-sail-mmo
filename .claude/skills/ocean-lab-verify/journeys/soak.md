# Journey: soak (long sail)

**Run:** `$S/run.sh soak` (defaults `SOAK_SIM_SEC=600`, `SOAK_WALL_SEC=120`; about 2.5 min on a quiet
host, 23 min of wall time at load average 40–50 on 2026-12-09: keep the caller
alive until exit and verify that the report is fresh).
Longer: `SOAK_WALL_SEC=600 $S/run.sh soak`.
Do not shorten `SOAK_WALL_SEC`: SwiftShader draws about one frame a second here, and step 4 needs
over 100 frames (`SOAK_WALL_SEC=60` rendered exactly 100 in 102 s on 2026-12-20 and failed on that alone).
**Caveat:** headless software WebGL. Frame times and long-frame counts here are a stutter/leak
smoke signal only, never performance evidence.
**Calibration (2026-12-07):** an on-heap leak of 160 kB per frame failed the heap check
(+39 MB); a material created on every `setEnvironment` failed the scene-resource check
(materials 17 → 20).

| # | Action | Expected |
| --- | --- | --- |
| 1 | Open, full sail, rudder 0.35 (circles in open water near spawn) | |
| 2 | Warm-up: every sea state × preset once; back to breeze/17.5 h/medium | baseline heap (after GC) and scene counts |
| 3 | Render for `SOAK_WALL_SEC`, stepping so simulated time reaches `SOAK_SIM_SEC`; every 5th cycle change sea and hour, every 20th the preset | no console error |
| 4 | Back to the start settings | over 100 frames, final pose afloat, retained heap growth < 16 MiB; meshes/materials/textures/lights equal to baseline |

Report: `frontend/lab-captures/soak-report.json` (heap series, frame session stats, profile).
