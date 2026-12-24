# Journeys that fail on a slow machine

The lab's browser draws in software, so a busy machine makes a page stand still for seconds or minutes. These
journeys failed while no fault in the game was found. Rerun one alone on a quiet host (`uptime` shows the
load) before calling its failure a regression. A failure that is not described here is not excused by this list.

- `journeys.spec.ts`: `waypoints: click open water in 3D…` (the badge moving after a camera orbit;
  one pixel read took 133 s under parallel load) and `HiDPI chart › waypoints…`, see
  [waypoints](waypoints.md); `helm: raise sail` (real time, see [helm](helm.md)).
- `journeys-log.spec.ts`: at load 28–43 (2026-12-23) it missed the 5 s waits for the log to open or
  close, though the failure page showed the step done.
- `journeys-kraken.spec.ts` (`the Kraken breaks the surface…`) and `journeys-battle.spec.ts` (`phone
  captain turns, fires…`): the same night both ran out of their whole-test limits (180 s and 300 s)
  twice, in a screenshot or a stepped frame. At load 18–30 all seven of their tests passed first time.
- `journeys-atlas.spec.ts` (`visit the visible town…`): twice out of its 300 s on 2026-12-23 and 24, the second
  time at load 8 while plotting the last course. The walk ashore in Venice took most of it (one picture
  56 s). The other seven tests passed each time.
- `journeys-products.spec.ts`: failed five of five attempts on 2026-12-23 and 24, at load 7–20. Twice its
  reload outlasted the test's limit. Three times the chart missed a 5 s wait after **M**: its files are
  fetched when it first opens, here 13 s after the key.
- **Reloads** are the slow step in several of these. `journeys-products`, `journeys-pins` (90 s limit missed at
  "Preparing the Mediterranean…") and the online Kraken `journey` all lost to one, 25 to 107 s where the
  first load took 11 s. CPU profiles of a reload show little of the page's own script; nearly all the time is native
  code and shader checks (`getProgramParameter`), so suspect the software renderer. Not measured on a real GPU.
- `journeys-districts.spec.ts`: each town takes 2 to 9 minutes of its 9. On 2026-12-24, at load 8–10, Genoa,
  Dubrovnik and Haifa passed; Venice and Palermo missed the 5 s wait after **Back to town**. The town's texts
  return with the market dialog's `close` event, which probably waits for a frame.
- `journeys-famine.spec.ts`: expects the tavern's report to read "just now" after the walk back aboard. A
  slow walk makes it "2 min ago".
- `online.spec.ts`: `one account sails two captains in two tabs at once`. At load 15–16 both tabs'
  timers stalled for 25–40 s, one tab's 50 s movement lease ran out and its sync answered 409
  `lease_expired`, which the journey counts as a console error.

Online journeys on the unbundled dev server also meet the game's 6 s loading limits: see
[backend movement](backend-movement.md#online-build-journeys).
