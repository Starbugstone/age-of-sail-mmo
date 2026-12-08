# Journey: wildlife and points of interest (pending merge)

**Status:** pending. The design will be in `docs/wildlife.md` (not written yet); no code in `main`.
Replace this stub with real steps, the spec's test names and a calibration in the merge that
brings the feature, then add its row to the SKILL.md feature map.

What the recipe will have to prove, from the rules that already bind the lab (AGENTS.md,
docs/ocean-lab.md):

| Concern | Check |
| --- | --- |
| Cosmetic only | wildlife never changes speed, heading, grounding or contact: a stepped run with and without wildlife (or at low vs high) gives identical `control.pose()` (same method as [quality presets](quality-determinism.md)) |
| Reproducible | spawns and motion seeded from the simulation clock and region data, not `Math.random()` or wall time: two `paused=1&t=…` captures are pixel-identical, and a `$S/media.sh` clip is frame-identical on rerun |
| Bounded | per-preset instance budgets (like `windBudget`); `sceneResources()` stable over the [soak](soak.md); nothing drawn beyond its range at far zoom |
| Points of interest | data-driven in `shared/data/world/<region>/` with chart place ids; listed by `control.region().places`; labels follow the [chart label](hud.md) overlap rule at 390×844, 1280×720, 1920×1080; a waypoint on one works from the chart and the 3D view ([waypoints](waypoints.md)) |
| Reduced motion | no flocking/flapping cycles under `reducedMotion=1` (as cloth in [reduced motion](reduced-motion.md)) |
| Sound | any new calls credited in `docs/provenance/audio.md` and covered by the [sound](sound.md) journey |
| Art | original assets with provenance in `docs/provenance/`; judged by eye against the concepts, not from a thumbnail |

Needs from the feature, so a recipe can drive it: an `inspect()` field (counts by species, visible
count, nearest distance) or mesh-name contract, and a URL flag or control call to disable it for
A/B checks.
