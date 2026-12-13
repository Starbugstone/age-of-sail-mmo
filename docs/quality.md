# Code quality gates

Lint, formatting, type and test checks for the frontend workspace (`frontend/`). The same gates run locally and in GitHub Actions ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)). Backend gates (PHPUnit, PHPStan, PHP-CS-Fixer, Deptrac) are added together with `backend/`.

## Commands

From the repository root, with Docker only (no host Node needed):

| Command | Runs |
| --- | --- |
| `make lint` | ESLint, including the architecture rules below |
| `make format` | Prettier, rewrites files |
| `make check` | lint + format check + typecheck + unit tests |
| `make e2e` | Playwright smoke test; starts this project's lab if it is not running |
| `make journeys` / `make captures` / `make soak` | Slower Playwright suites of the [ocean-lab verification skill](../.claude/skills/ocean-lab-verify/SKILL.md): feature journeys, concept-art comparison sheets, long-sail leak check |

From `frontend/` with Node 24:

| Script | Runs |
| --- | --- |
| `npm run lint` | `eslint . --max-warnings=0` |
| `npm run lint:fix` | ESLint autofixes |
| `npm run format` / `npm run format:check` | Prettier write / check |
| `npm run typecheck` | `vue-tsc` on the whole workspace |
| `npm test` | Vitest |
| `npm run check` | Tracked capture check, lint, formatting, types, Vitest, wildlife and trade tooling tests |
| `npm run build` | production build of the ocean lab |

**Before every push, run `make check`** (or `npm run check`). There is no git hook: a hook would need host Node or a Docker start on every commit. CI runs the same checks plus the offline PHP sailing replay, the build and the browser smoke test, and must be green on `develop` and `main`, because a push to either deploys ([release flow](deployment.md#release-flow)).

Playwright suites are selected with `AOS_E2E_SUITES` (`smoke` by default; also `health`, `journeys`, `capture`, `soak`, `all`; see `frontend/playwright.config.ts`), so `make e2e` defaults to the fast smoke test. CI also selects the voyage journeys. Run the other suites, and the recipes in the [verification skill](../.claude/skills/ocean-lab-verify/SKILL.md), for any change they cover.

CI's `e2e` job builds the lab and lets Playwright serve it with `vite preview` (`E2E_SERVE_BUILD=1`, see `frontend/playwright.config.ts`) inside `mcr.microsoft.com/playwright:v1.65.2-noble`. On failure it uploads the HTML report and traces as the `playwright-report` artifact. This Playwright configuration requests SwiftShader. Use its results for correctness only. Check the actual renderer for every hardware run.

## Gameplay demo coverage

At `32420ff`, the production build and workspace checks passed with 608 Vitest passes, one optional wildlife timing test skipped and six tooling tests passed. Twenty selected Playwright tests passed across two runs, including the docked reload, harbours, routes, trading, fishing, audio loading, tacking and consistent movement across presets. The sailing replay matched 675 PHP/TypeScript checkpoints and the wildlife parity script passed. In a separate Chromium SwiftShader check, the scene rendered again after forced WebGL context loss and restoration. There is no backend PHPUnit suite yet. That revision had [two reproduced failures](gameplay-demo.md#1-fix-departures-and-interrupted-voyages), now covered by the voyage suite.

**CI runs the [voyage journeys](../frontend/e2e/journeys-voyage.spec.ts) and [pirate hunt](../frontend/e2e/journeys-pve.spec.ts) with the smoke test.** From `frontend/`, run `npm run build` then `E2E_SERVE_BUILD=1 AOS_E2E_SUITES=smoke,journeys npx playwright test ocean-lab.spec journeys-voyage journeys-pve --output=lab-captures/ci`. The [complete trading voyage](gameplay-demo.md#a-repeatable-trading-voyage) follows the guide and chart, docks and trades through the HUD, and steps simulation time without moving the ship directly. It checks 6 t of oil, 385 silver after the first sale, 5 t of grain, 475 silver on return and an empty hold. Other tests cover both departure orderings, routes, anchor recovery, a single haul across reloads, guide dismissal, shipyard purchases and boarding.

**Local verification on 12 December 2026.** The working tree passed the production build and workspace checks with 618 Vitest passes, one optional test skipped and six tooling tests passed. Eleven selected Playwright tests passed on Chromium with SwiftShader, including the smoke test, five voyage journeys, the phone market layout, docking and trading, fouled nets, berth reset and the traffic contact notice. The sailing parity script matched 675 checkpoints. Wildlife parity also passed. Close views of each hull under oars showed the optional trim on the painted strake. This was a spot check at one phase of the stroke. Real hardware and human playtest results remain open.

Run the [harbour journeys](../frontend/e2e/journeys-port.spec.ts) with `E2E_SERVE_BUILD=1 AOS_E2E_SUITES=journeys npx playwright test journeys-port --output=lab-captures/port` from `frontend/` after building. These cover the narrow inventory layout, partial stacks across berths, saved appearance, walking to the entrepôt, reload ashore and repeated boarding.

**Before closing M0B**, record a ten-minute real-time sail on both reference Windows PCs with wildlife, traffic and HUD enabled. Repeat across supported browsers and presets. Include a loaded passage, tacking, storm, night, zoom, docking and repeated port transitions. Record device, resolution, renderer, p50/p95/p99, spikes, memory, draw calls, asset download and load time. Test WebGL context recovery, keyboard focus, touch, reduced motion and legibility. Use a physical phone for mobile performance claims. The [short GPU runs](ocean-lab.md#gpu-acceleration) and software leak checks leave these device and endurance questions open.

Keep rendered evidence under the ignored `frontend/lab-captures/` directory. Record measurements, build and scenario as text in the repository. Keep links to local captures out of documentation.

## Tools and versions

| Tool | Version | Notes |
| --- | --- | --- |
| ESLint | 10 | Flat config in `frontend/eslint.config.js` |
| typescript-eslint | 8.75 | Supports TypeScript `>=4.8.4 <6.1.0`, so TypeScript 6.0 is covered. Type-aware `recommendedTypeChecked` rules through the project service; a full lint takes about 6 s. |
| eslint-plugin-vue | 10 | `flat/recommended` for `.vue` files, with type-aware script linting |
| Prettier | 3.10.2 (pinned) | `frontend/.prettierrc.json`: 2 spaces, single quotes, semicolons, trailing commas, width 120. `eslint-config-prettier` turns off formatting rules that would conflict. |

Upgrading TypeScript past the range typescript-eslint supports breaks lint: check `npm view typescript-eslint peerDependencies` first.

`frontend/types/vue-shim.d.ts` types `.vue` imports for typescript-eslint (plain TypeScript cannot read single-file components). `vue-tsc` resolves the real component files first, so typecheck keeps full component types.

[`.editorconfig`](../.editorconfig) sets UTF-8, LF, final newline and 2-space indent (4 for PHP). [`.gitattributes`](../.gitattributes) stores text with LF and marks binary assets (`*.glb`, `*.blend`, images, audio, `*.ktx2`, `*.hdr`, `*.exr`) as binary.

## Architecture rules enforced by lint

These encode the package table in [ocean-lab.md](ocean-lab.md). Breaking one fails `npm run lint`.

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
