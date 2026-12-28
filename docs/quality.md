# Code quality gates

Lint, formatting, type and test checks for the frontend workspace (`frontend/`) and the Symfony backend (`backend/`). The same gates run locally and in GitHub Actions ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)).

## Commands

From the repository root, with Docker only (no host Node needed):

| Command | Runs |
| --- | --- |
| `make lint` | ESLint, including the architecture rules below |
| `make format` | Prettier, rewrites files |
| `make check` | The whole frontend gate, `npm run check` below |
| `make backend-check` | The whole backend gate: Composer validation, coding style, PHPStan, Symfony lints, the migration round trip and PHPUnit. Needs `make up` |
| `make e2e` | Playwright smoke test; starts this project's lab if it is not running |
| `make journeys` | Two quick Playwright checks for game startup and rendering |
| `make journeys E2E_ARGS="journeys-wind"` | Only the named journey file. Use `E2E_ARGS="-g 'ship LOD'"` for a single behaviour |
| `make journeys-full` / `make captures` / `make soak` | All offline journeys, concept-art comparison sheets or a long-sail leak check |
| `make review BASE=<ref>` | [Before/after visual review](client.md#visual-review) of the fixed shot list against a base commit, for the maintainer to approve before a push |

From `frontend/` with Node 24:

| Script | Runs |
| --- | --- |
| `npm run lint` | `eslint . --max-warnings=0` |
| `npm run lint:fix` | ESLint autofixes |
| `npm run format` / `npm run format:check` | Prettier write / check |
| `npm run typecheck` | `vue-tsc` on the whole workspace |
| `npm run test:fast` | Vitest without the tests tagged `slow`, for use while you work. `npm run test:watch` leaves them out too |
| `npm run test:slow` | Only the tests tagged `slow` |
| `npm test` | Vitest, every test |
| `npm run check` | Tracked capture check, names in browser journeys, lint, formatting, types and the wildlife, trade and sync tools' tests, [side by side](../tools/checks/side-by-side.mjs), then every Vitest test |
| `npm run build` | production build of the ocean lab |
| `node ../tools/repo/check-download.mjs apps/ocean-lab/dist` | The [download budget](client.md#loading) of the build above. CI runs it too |

## Local verification

Run **`make check` once before pushing** (or `npm run check`). It does not build: after adding code or data that the start loads, also run the build and the download budget above. Reuse a pass on the same code. CI runs the same gate, then the sailing replay, build and browser tests. A successful push build on `develop` or `main` triggers [deployment](deployment.md#release-flow).

- While you work, run the test files you touch, or `npm run test:fast`. Tag a Vitest test `slow` (`it(name, { tags: 'slow' }, …)`) when it takes over a second on the CI runner. The full gate and CI still run it.
- For the backend, `vendor/bin/phpunit tests/Unit` in the PHP container is the fast part. `make backend-check` and CI run every test through [`backend/tests/parallel.sh`](../backend/tests/parallel.sh): four ParaTest workers, each with its own database (`aos_test1` to `aos_test4`) and lock folder. A test that passes alone and fails there shares something else between workers, such as a file with a fixed name. It turns on OPcache, and [`TestKernel`](../backend/tests/TestKernel.php) then reads the compiled game data as production does. Each run builds that data again, so a change to the PHP that builds it is always seen. Without OPcache, a plain `vendor/bin/phpunit` decodes the JSON at each request: put `php -d opcache.enable_cli=1 -d opcache.file_update_protection=0` in front for a slow functional test.
- For visual changes, `make journeys` runs the two tests tagged `@quick`. One loads Venice, raises sail and opens the chart. The other checks water, hull and rigging on Low, Medium and High, then spray and reduced motion. Playwright stops on the first failure or after five minutes, excluding setup. A timeout fails the run.
- For a specific behaviour, select the relevant test by title or file from the [feature map](../.claude/skills/ocean-lab-verify/SKILL.md#feature-map). A filter replaces the quick selection. Use `--list` to preview a selection with dependencies installed. Recheck failures and interrupted tests individually.
- For a visual review, compare a few affected views on the relevant preset. Expand coverage when a result suggests a wider issue. Reserve the full offline suite, all render comparisons and soak tests for releases, explicit requests or investigation of a broad regression. Run one software-rendered suite at a time.

`make e2e` still defaults to smoke. Direct Playwright selection with `AOS_E2E_SUITES=journeys` still includes every journey. Use `make journeys-full` locally for the machine-wide lock. CI selects its checks independently of the quick tags.

### Water guard benchmark on hardware

[`performanceWaterGuards.js`](../frontend/packages/ocean/tests/performanceWaterGuards.js) checks the three water sampling guards in the current renderer. It reverses only those guards for its baseline; both variants keep the current sky, geometry, effects and lighting. It requires the development lab, Windows Chrome or Edge, and an actual Intel Direct3D 11 renderer. It rejects software rendering and disjoint GPU timers. Run it alone after CPU checks and other browser runs finish.

From `frontend/` in Windows PowerShell, with the lab already running:

```powershell
$env:PROBE_BROWSER = 'chrome' # or msedge
$env:LAB_URL = 'http://127.0.0.1:5174'
$env:PROBE_OUTPUT = 'lab-captures/water-guards.json'
node packages/ocean/tests/performanceWaterGuards.js
```

From WSL using the Windows Node installation, the equivalent is:

```sh
'/mnt/c/Program Files/nodejs/node.exe' -e 'process.env.PROBE_BROWSER="chrome";process.env.LAB_URL="http://127.0.0.1:5174";process.env.PROBE_OUTPUT=process.argv[2];import(require("node:url").pathToFileURL(process.argv[1]).href)' \
  "$(wslpath -w frontend/packages/ocean/tests/performanceWaterGuards.js)" \
  "$(wslpath -w frontend/lab-captures/water-guards.json)"
```

The WSL command runs from the repository root. `PROBE_SHOT=night`, `day`, `storm` or `horizon` selects one view; omit it for all four. Set it in PowerShell, or inside the Windows Node `-e` argument when launching from WSL, because WSL environment variables are not automatically passed to Windows Node.

The probe holds a 1920 × 1080 High scene, freezes both voyage and wall-clock animation, and verifies unchanged-variant pixels before comparing the two shaders. It allows at most one 8-bit channel level of difference. Each variant warms for 80 frames, then receives three alternating windows of 40 complete-scene GPU samples, including reflections, shadows and the baked sky's jobs after the frame. The warm-up and measurement windows cover whole eight-frame High sky-mirror cycles. Output includes browser version, shader hashes, raw samples, draw counts and pixel results. These are static GPU elapsed times, not game frame rates or CPU timings. Keep raw output in the ignored capture directory; commit only text measurements with their limitations.

### Browser checks in CI

The `e2e` job builds the demo once and serves it with Vite preview. The [smoke test](../frontend/e2e/ocean-lab.spec.ts) checks Venice, sail controls, movement and the chart. The [shipyard test](../frontend/e2e/journeys-shipyard.spec.ts) docks, buys fittings at desktop and phone widths, boards again and checks the purse and fittings after reload. The desktop half of the [commission journey](../frontend/e2e/journeys-commissions.spec.ts), tagged `@ci`, takes a paper in Venice to its silver, with a reload on a line that loses a file. The first failure stops the run and CI uploads the Playwright report and traces. Chromium uses SwiftShader for correctness checks.

A separate workflow, [`online.yml`](../.github/workflows/online.yml), runs the online journeys tagged `@ci` against a real Symfony and MariaDB stack when a pull request touches the server, the shared data or the shared-sea client. They cover a new captain from registration to a trade, a refit and a story, two captains in two tabs, a captain and a guest in sight of each other, the guest's solo market, a captain's and a guest's tab left in the background, and a lost connection. Two jobs run half of them each, one journey at a time. Deployment waits for `ci.yml` only. Run the same set with `make journeys-online E2E_ARGS="--grep @ci"`.

To reproduce the demo checks from `frontend/` with the Playwright Chromium browser installed, run

```sh
npm run build:demo
E2E_SERVE_BUILD=1 AOS_E2E_SUITES=ci npx playwright test --max-failures=1 --output=lab-captures/ci
```

The CI selection skips the island bundle. The retired island journeys covered contracts, piracy, combat, trading, the introductory voyage, the old phone helm and route controls. Vitest still checks the underlying [trade rules](../frontend/packages/trade-lab/src/), [course planning](../frontend/apps/ocean-lab/src/contractCourse.test.ts) and [route state](../frontend/apps/ocean-lab/src/route.test.ts). For current browser coverage see [navigation](../frontend/e2e/journeys-navigation.spec.ts), [mobile controls and market](../frontend/e2e/journeys-instruments.spec.ts) and [inventory](../frontend/e2e/journeys-inventory.spec.ts).

## Gameplay demo coverage

At `32420ff`, the production build and workspace checks passed with 608 Vitest passes, one optional wildlife timing test skipped and six tooling tests passed. Twenty selected Playwright tests passed across two runs, including the docked reload, harbours, routes, trading, fishing, audio loading, tacking and consistent movement across presets. The sailing replay matched 675 PHP/TypeScript checkpoints and the wildlife parity script passed. In a separate Chromium SwiftShader check, the scene rendered again after forced WebGL context loss and restoration. There is no backend PHPUnit suite yet. That revision had [two reproduced failures](gameplay-demo.md#1-fix-departures-and-interrupted-voyages), later covered by the retired voyage suite.

**Local verification on 12 December 2026.** The working tree passed the production build and workspace checks with 618 Vitest passes, one optional test skipped and six tooling tests passed. Eleven selected Playwright tests passed on Chromium with SwiftShader, including the smoke test, five voyage journeys, the phone market layout, docking and trading, fouled nets, berth reset and the traffic contact notice. The sailing parity script matched 675 checkpoints. Wildlife parity also passed. Close views of each hull under oars showed the optional trim on the painted strake. This was a spot check at one phase of the stroke. Real hardware and human playtest results remain open.

**Local verification on 13 December 2026.** The production build `index-DrBmF59R.js` passed all 129 browser checks in Windows Edge using WebGL 2 on Intel UHD graphics. The runs covered 107 gameplay journeys, 19 capture checks, startup, readiness and a sailing endurance check. The phone journeys used emulated viewports and touch. The workspace passed `npm run check` with `VITE_WILDLIFE_TIMING=1`, including 994 Vitest cases and 11 tooling checks.

After `npm run build:demo`, run the [harbour](../frontend/e2e/journeys-port.spec.ts) and [quay](../frontend/e2e/journeys-quay.spec.ts) journeys from `frontend/` with `E2E_SERVE_BUILD=1 AOS_E2E_SUITES=journeys npx playwright test journeys-port journeys-quay --output=lab-captures/port`. These cover the narrow inventory layout, partial stacks across berths, the portrait controls, saved appearance, walking to the entrepôt, reload ashore and repeated boarding. The quay test previews a coaster, checks the model loaded at the berth and verifies that the brig still determines hold capacity. The deployment test blocks late scripts and styles, then checks the captain, all three ship models and all three external textures against their file digests.

For a cache check, open a build with the earlier models, visit the quay and save a different outfit. Serve the new build on the same origin and path. Reopen it without clearing site data or disabling the browser cache. Verify the saved coat, hat, beard and ponytail both ashore and at the helm. With cacheable responses, a further visit should reuse the files. The [wheel and pinch journeys](../frontend/e2e/journeys-pinch.spec.ts) cover entering and leaving the close deck view without changing course.

Run `php tools/economy/check-parity.php` at the repository root to compare the offline PHP draws with the same vectors used by Vitest.

**Before closing M0B**, record a ten-minute real-time sail on both reference Windows PCs with wildlife, traffic and HUD enabled. Repeat across supported browsers and presets. Include a loaded passage, tacking, storm, night, zoom, docking and repeated port transitions. Record device, resolution, renderer, p50/p95/p99, spikes, memory, draw calls, asset download and load time. Test WebGL context recovery, keyboard focus, touch, reduced motion and legibility. Use a physical phone for mobile performance claims. The [short GPU runs](client.md#gpu-acceleration) and software leak checks leave these device and endurance questions open.

Keep rendered evidence under the ignored `frontend/lab-captures/` directory. Record measurements, build and scenario as text in the repository. Keep links to local captures out of documentation.

### Sailing and water checks on 13 December 2026

The production build `index-DFmRDuds.js` ran in headless Windows Edge 159.0.4402.55 on an i7-10750H with Intel UHD Graphics 0x9BC4, WebGL 2 and ANGLE Direct3D 11. All 136 Playwright cases passed, covering 114 gameplay journeys, 19 capture cases, startup, readiness and endurance. Phone tests used viewport and touch emulation. A second production build reproduced all 245 output files byte for byte.

The workspace passed `npm run check` with `VITE_WILDLIFE_TIMING=1`, including 1,088 Vitest cases and 11 tooling checks. The [offline sailing replay](../tools/sailing/check-parity.mjs) matched PHP at 1,350 checkpoints. The [economy check](../tools/economy/check-parity.php) passed seven fishing draws, seven regional event draws, the UTC rollover and invalid-input checks.

The [sea journeys](../frontend/e2e/journeys-sea.spec.ts) compare paused and newly sampled hull poses after a long jump and a change of sea state. The [harbour journeys](../frontend/e2e/journeys-harbours.spec.ts) cover casting off alongside the Velastra jetty, the loaded turn out of Torre Grigia and the fast coaster coming to anchor. The original contract checks included a changing southerly on the way to Banco dei Tonni. The [route trials](ship-physics.md#leaving-room-for-the-first-offshore-tack) describe the remaining risk of sailing through the patrol.

The [WebGL probe](../frontend/packages/ocean/tests/webgl.js) passed in Edge and Chromium SwiftShader. Across 600 samples, the GPU and CPU wave heights agreed within 0.104 mm in Edge and 0.268 mm in SwiftShader. The Euclidean distance between the surface normals stayed below 0.000034 and 0.000075 respectively. Interpolating the actual mesh adds a separate error, up to 0.1193 m in Edge at 200 m. Both runs also checked two overlapping hulls, a stale hull slot, floating-point shore data and recovery after context loss. The [wind checks](../frontend/packages/ocean/tests/windAssist.js) passed for opt-in, dismissal, gusts, all three presets and reduced motion.

#### Ten minutes of changing conditions

The [endurance check](../frontend/e2e/soak.spec.ts) ran with `SOAK_WALL_SEC=600` and `SOAK_SIM_SEC=600` at 1600 × 900. After warming every sea state and preset, the brig sailed a circle under full sail. The test switched weather, daylight and quality, topped up simulation time and explicitly collected garbage for heap samples. It finished 606 simulated seconds in 601 wall seconds. At the same Medium starting and ending settings, the scene retained 159 meshes, 80 materials, 58 textures and 14 lights. Used JavaScript heap after collection went from 61.94 to 66.36 MiB. Median usage was 66.34 MiB from minute six to minute eight and 66.42 MiB over the final two minutes.

The lab recorded 29,989 frame intervals with p50, p95 and p99 of 10.5, 55.0 and 63.5 ms. The longest interval was 187.3 ms and 2,784 exceeded 50 ms. This includes the automated setting changes and heap checks. See the continuous voyage below for a separate measure of play.

#### Sailing to Banco dei Tonni in real time

We ran one continuous passage at 1600 × 900, DPR 1, Medium, with traffic, wildlife, audio and HUD enabled. We used a fresh profile and `?t=900&paused=1&quality=medium&x=125&z=-52&zoom=0.22&orbit=0&load=0&hull=lateen-coaster&events=20800-258205328&hud=1`. Dock at Velastra, open **Contracts** with J, accept **Fishing**, mark Banco dei Tonni and cast off. After 45 frames, resume and let the pilot sail. Leave time of day and weather on their normal cycles. Cast on arrival, haul as soon as the button enables and watch for another 11 seconds.

The empty coaster made the passage in 185.24 wall seconds. It moved from reefed to full sail at 13.8 seconds, reefed at 164.4 seconds and furled at 173.9 seconds. It passed 505.5 m from the patrol centre and came to rest 0.16 m from the mark with no contact. Nine baskets came aboard after 60.2 seconds in the water. Mean wind ranged from 13 to 18 kn across the full trial, with both Rough and Breeze conditions.

| Phase | Frame intervals | FPS | p50 ms | p95 ms | p99 ms | Maximum ms | Over 50 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Cast-off to arrival | 9,276 | 50.08 | 20.8 | 34.8 | 41.7 | 97.2 | 5 |
| Arrival through haul | 3,508 | 49.22 | 20.8 | 34.7 | 35.0 | 55.6 | 1 |

These are consecutive foreground `requestAnimationFrame` intervals, with nearest-rank percentiles. The simulation ran continuously with no manual stepping. Samples taken once per second ranged from 17 to 40 draw calls. Both phases fell short of 60 FPS on this device. The [paused GPU measurements](provenance/ocean.md#gpu-cost-near-the-ship-and-the-coast) separate the water pass from the rest of the scene.

### Live UTC rollover on 13 December 2026

A fresh Edge profile opened the local production build `index-DrBmF59R.js` with the sailing clock paused and the browser clock running normally. At 23:58 UTC the captain accepted the Cicala rescue. At midnight the regional draw changed from `20799-789514418` to `20800-258205328`. Both fishing marks matched the offline PHP calculation on each side of midnight. The accepted rescue kept its signal, premium, two stops and 300 silver through a reload. Releasing it revealed La Perla and left the plotted course intact. The featured notice happened to be the rescue on both dates. The original controlled clock test also covered a change of featured notice.

### Character and voyage checks on 12 December 2026

The local build ran on Windows Edge with WebGL 2 and Intel UHD graphics. The browser loaded a copy of the demo under `/age-of-sail-mmo/`. The cache contained the captain, three hulls and crew texture from `09a74ba`. The unversioned build reused all five and showed the older skipper in blue despite a saved Bordeaux coat. With [asset revisions](client.md#entering-port-after-an-update) the same profile fetched the five replacements, showed the saved outfit ashore and aboard and reused all five files on a third visit. This exercised the cache in a local browser. It did not publish a release or measure the Pages CDN.

The three ships and their textures total 8,804,995 bytes on disk, up from 6,592,194. Entering port also loads the 1,918,600-byte captain, up from 1,026,112. These file sizes precede HTTP compression. Each port visit creates new scene objects and reuses the same immutable geometry for the residents.

In one browser tab, 48 cycles alternated the rescue side, transferred three people onto the brig, released the empty boat, started a Red Kestrel encounter and cut the lines. A reset after each cycle returned the scene to 161 meshes, 79 materials, 58 textures and 14 lights. The page held 908 DOM nodes throughout the reset samples. After forced garbage collection, JavaScript heap use rose from 58.28 to 62.56 MiB. Array backing storage rose from 110.93 to 111.09 MiB. The test stepped game time. It checks cleanup across repeated encounters and leaves longer sessions open for testing.

A separate [sailing test](../frontend/e2e/soak.spec.ts) rendered 16,840 frames over 601 seconds. It cycled sea conditions, time of day and quality, topping up simulation time to reach 606 seconds at sea. After restoring the starting settings, the scene still had 159 meshes, 80 materials, 58 textures and 14 lights. JavaScript heap use after garbage collection rose from 62.23 to 66.05 MiB. The test also logged 3,284 frames over 50 ms. It ran alongside build and static checks and forced garbage collection 150 times during the voyage. Use this run to assess resource retention. The fixed-scene comparison below better represents gameplay timing.

The production builds `index-ByDwFK7E.js` and `index-CB7J_Nhq.js` both include contracts, a working rescue and the pirate rush. The latter adds the new figures and camera work. Edge 159.0.4402.55 used an i7-10750H and Intel UHD 0x9BC4 through ANGLE D3D11. The viewport and render target were 1440 × 900 at DPR 1, Medium, with the HUD visible. Each build had a warmup and five fresh browser runs in alternating order. Each scene used 30 warm frames and 120 consecutive animation frame intervals per run.

| Scene | Earlier p50 | Revised p50 | Earlier p95 | Revised p95 |
| --- | ---: | ---: | ---: | ---: |
| Brig at 8 kn | 31.8 | 31.8 | 46.0 | 49.4 |
| La Perla rescue | 32.2 | 34.0 | 51.0 | 51.3 |
| Opening pursuit | 36.1 | 38.6 | 52.4 | 50.7 |

Values are the medians of the five per-run percentiles in milliseconds. These intervals include browser scheduling. The PC was busy, with overall CPU use ranging from about 68% to 91.5% during the measured runs. All ranges overlapped. For example, the pursuit p50 ranged from 26.2 to 39.1 ms with the earlier figures and 28.8 to 40.9 ms with the revised ones. The comparison cannot isolate a change in whole-frame performance. The rescue samples cover the transfer and the pursuit samples end before the rush.

A separate WebGL 2 timer test isolated the two instanced crew draws. At the same preset and resolution, the brig was paused at a −99° orbit with all eight crew visible. Each build had two passes, in earlier, revised, revised, earlier order. Each pass warmed 48 frames and recorded 120 pairs of `EXT_disjoint_timer_query_webgl2` results. Each pair covered seven deckhands in one draw and the helmsman in another. No disjoint events occurred.

| Brig deck | Median per frame, pass 1 | Median per frame, pass 2 |
| --- | ---: | ---: |
| Earlier figures at chase distance | 0.83 ms | 0.80 ms |
| Revised figures at chase distance | 1.37 ms | 1.49 ms |
| Revised figures at 5× magnification | 2.23 ms | 2.24 ms |

These are GPU intervals for the crew alone. Each value is the median of the per-frame sums. The draws cost more with the new geometry, and the magnified figures cover more pixels. Low retains the ordinary chase limit.

### Returning to port

The next comparison kept the revised figures in both builds. It tested the [waterfront](provenance/velastra.md#streets-and-shops), resident and fabric changes in `index-BDB0fYQL.js` against `index-CB7J_Nhq.js`. Each fresh Edge profile visited Velastra three times and opened the portrait on the first visit. The test used the same Intel UHD PC at 1440 × 900 on Medium, with a paused summer afternoon and locally served assets. A warmup pair preceded five pairs of runs in alternating order.

| Go ashore to second animation frame callback | Earlier median (range) | Revised median (range) |
| --- | ---: | ---: |
| First visit | 927 ms (845–1,135) | 958 ms (785–1,012) |
| Return visit | 773 ms (710–851) | 461 ms (367–480) |

Each return sample averages visits two and three within one run. This measures the delay after the button click. The captain and moored ship can finish loading later. First-visit results overlap. Return visits were faster in all five pairs. After the third visit and forced garbage collection, median array backing storage rose from 118.3 to 132.7 MiB. The cache keeps only the last waterfront and quality setting.

For a separate visual check, the two builds replayed the same camera paths with a fixed clock on High at 1600 × 900. All 40 sampled canvas JPEGs matched byte for byte across the market approach, tavern greeting and rotating portrait.

One 1366 × 768 browser session alternated both ports and all three quality presets over 12 visits. The same saved outfit appeared on each visit. Each return aboard removed the port canvas. Browser array backing storage measured 132.69 MiB after the first visit to Velastra on Medium and 132.70 MiB on the final return to those settings. JavaScript heap use after garbage collection rose from 53.91 to 64.79 MiB over the same sequence, which included first use of other quality presets. These figures exclude GPU memory.

A second session repeated a seven-visit circuit four times. Each circuit ended at Velastra on Medium with 1,468 DOM nodes, 159 meshes, 80 materials, 58 textures, 14 lights and 132.70 MiB of backing storage. The four heap readings after garbage collection were 63.94, 64.97, 65.48 and 65.68 MiB.

## Tools and versions

| Tool | Version | Notes |
| --- | --- | --- |
| ESLint | 10 | Flat config in `frontend/eslint.config.js` |
| typescript-eslint | 8.75 | Supports TypeScript `>=4.8.4 <6.1.0`, so TypeScript 6.0 is covered. Type-aware `recommendedTypeChecked` rules through the project service; a full lint takes 90 s alone on the CI runner and up to 140 s beside the other checks, most of `npm run check`. Leave `--concurrency` off: with two workers, one run of two reported 50 false `any` errors in `atlas/sailing.ts`. |
| eslint-plugin-vue | 10 | `flat/recommended` for `.vue` files, with type-aware script linting |
| Prettier | 3.10.2 (pinned) | `frontend/.prettierrc.json`: 2 spaces, single quotes, semicolons, trailing commas, width 120. `eslint-config-prettier` turns off formatting rules that would conflict. |

Upgrading TypeScript past the range typescript-eslint supports breaks lint: check `npm view typescript-eslint peerDependencies` first.

`frontend/types/vue-shim.d.ts` types `.vue` imports for typescript-eslint (plain TypeScript cannot read single-file components). `vue-tsc` resolves the real component files first, so typecheck keeps full component types.

[`.editorconfig`](../.editorconfig) sets UTF-8, LF, final newline and 2-space indent (4 for PHP). [`.gitattributes`](../.gitattributes) stores text with LF and marks binary assets (`*.glb`, `*.blend`, images, audio, `*.ktx2`, `*.hdr`, `*.exr`) as binary.

Prettier formats `frontend/` only. The root `.prettierrc.json` makes it skip Markdown elsewhere, because formatting a whole document re-pads every table in it. Nine commits between 16 and 23 December 2026 re-padded tables or put them back.

## Checks outside lint

- **Demo without a server.** `npm run build:demo` stops when a server address reaches a script or a worker, and names the module it came from. The `e2e` job in CI makes that build for every pull request. `npm run check` does not build the demo, so run `npm run build:demo` after changing what the app imports from `@aos/net-sync`.
- **Test database.** The PHPUnit extension [`SchemaGuard`](../backend/tests/PHPUnit/SchemaGuard.php) compares the schema before and after each functional and integration test class. The run fails with the class and the columns, keys or constraints it left changed.
- **Captain of a request.** The PHPStan rule [`CaptainRequestRule`](../backend/tests/PHPStan/CaptainRequestRule.php) refuses a second copy of the captain lookup or of the refusal answers in an API controller.
- **Names in browser journeys.** [`check-journey-names.mjs`](../tools/repo/check-journey-names.mjs) (`npm run check:journey-names`) reads the button names, labels and test ids that `frontend/e2e` writes as plain strings and fails when the game, its shared data and the server write one nowhere. Most journeys run only on request, so a renamed control stayed unnoticed for days. A name that exists only at run time takes `// run-time name: <where it comes from>` on the line of the name itself. The check has limits. It skips names written as a regular expression or built in code. It does not see a changed flow or a changed number. A name passes while the same words remain in another text (with `exact: true`, while another text equals it), and a name joined from values (`{good} at {port}`) passes when each value exists. When the fixed words are at least half of the letters (`Dock at {port}`), the value is not checked. Test ids are compared whole, but an id that the game builds (`market-${id}`) covers every id of that form. It also takes a branch inside a Vue interpolation, a cast and the pieces of a joined PHP string for whole texts, and it can refuse a text that has more than 32 variants.
- **Method callables in PHP.** The PHPStan rule [`MethodCallableRule`](../backend/tests/PHPStan/MethodCallableRule.php) refuses `self::method(...)` and `$object->method(...)` in `backend/src`. PHP 8.3 with OPcache's function JIT can crash on them ([php-src#26124](https://github.com/php/php-src/issues/26124)). The host leaves the JIT off, and it must [stay off](deployment.md): this rule covers the game's own code, while Symfony and other packages still use such callables. Callables of PHP's own functions, such as `intval(...)`, are fine. The rule does not see `Closure::fromCallable()`, which the game does not use.
- **Migrations and entities.** [`backend/tests/migrations.sh`](../backend/tests/migrations.sh) drops and creates the test database (and stops if the name does not end in `_test`), applies every migration, rolls all of them back, applies them again and compares the result with the entities. PHPUnit does not notice an entity that disagrees with its table.

## Architecture rules enforced by lint

These encode the package table in [client.md](client.md#packages). Breaking one fails `npm run lint`.

| Code | Rule |
| --- | --- |
| `packages/sailing-model`, `packages/wildlife`, `packages/trade-lab` | No `@babylonjs/*`, no Vue, no browser-only globals (`window`, `document`, `requestAnimationFrame`, DOM classes...). Only `@aos/contracts` among workspace packages. |
| `packages/contracts/src/model.ts`, `math.ts`, `wildlife.ts` | No `@babylonjs/*` (not even types), no Vue, no browser-only globals, no import of `./runtime`. Kept portable for future PHP parity. |
| `packages/contracts` (rest, e.g. `runtime.ts`) | Babylon imports must be `import type`. No Vue. Imports no other `@aos/*` package. |
| `packages/ocean`, `ships`, `world`, `wildlife-view` | Only `@aos/contracts` among workspace packages, so the packages can change independently. No Vue. No import from the root of `@babylonjs/core` or `@babylonjs/loaders`, not even types. |
| `packages/ui` | No `@babylonjs/*`. Only `@aos/contracts` among workspace packages. |
| `packages/audio` | No `@babylonjs/*`, no `vue`. Only `@aos/contracts` among workspace packages. |
| `apps/*` | No import from the root of `@babylonjs/core` or `@babylonjs/loaders`. |
| Everywhere | Relative imports never leave the current package or app folder (custom rule `aos/no-cross-package-relative` in `frontend/eslint/aos-rules.js`). Other packages are imported only by their `@aos/<name>` entry point, never `@aos/<name>/src/...`. Packages never import from apps. |

Other rules worth knowing:

- `aos/shared-easing`: the curve `t * t * (3 - 2 * t)` is `smooth(t)` from `@aos/contracts`, or `ramp(from, to, x)` over a range. The rule reports the curve where it stands alone. A factor in front (`0.9 * t * t * (3 - 2 * t)`) rounds differently, so those few places keep their own order.
- `aos/api-path-owner`: in the app, only `apiRequest.ts` and the online build's `guestSea.ts` write an `/api/` address.

- `@typescript-eslint/no-import-type-side-effects` and `consistent-type-imports`: type-only imports use `import type { X }`. Under `verbatimModuleSyntax`, `import { type X } from 'm'` still loads `m` at runtime, which would pull a whole Babylon entry point into the bundle.
- `@typescript-eslint/no-floating-promises`, `no-misused-promises` and the `no-unsafe-*` family come from `recommendedTypeChecked`. Unused arguments are allowed when prefixed with `_`.

### Babylon deep imports

Import each class from its module, for example:

```ts
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import type { Scene } from '@babylonjs/core/scene';
```

In Babylon 9 the plain module (`groundBuilder`) registers its runtime side effects (class registration, `MeshBuilder` hooks); the `.pure` variant does not. Use the plain module unless you have checked the side effects are not needed. Some features still need an explicit side-effect import, for example `import '@babylonjs/loaders/glTF/2.0';` for GLB loading, `import '@babylonjs/core/Culling/ray';` for picking, or the shader modules a custom material uses. After adding Babylon features, run `npm run build` and `make e2e`: a missing side effect only shows at runtime.

Switching the existing code to deep imports cut the lab's main chunk from 7.26 MB (1.62 MB gzip) to 1.20 MB (0.30 MB gzip), measured with `npm run build` on 2026-12-07.
