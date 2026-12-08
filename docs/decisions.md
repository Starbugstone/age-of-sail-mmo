# Maintainer decisions

Decisions taken by the maintainer that settle open questions in the other docs. Newest first. Each entry states what was decided and what it changes.

![Maintainer decision map](diagrams/decision-map.svg)

*Every decision below on one page, with the panel's votes.*

## 2026-12-07 — Wind, gusts, recovery and player contact (delegated panel)

The maintainer delegated these to a panel of three agents (Fable, Astra, Opus). Each voted independently and the majority decided. Two earlier independent reviews (Gemini Neon, Opus) had already agreed the baseline: no forward push inside the no-go zone. The maintainer may overturn any row.

| Topic | Decision (vote) | Consequence |
| --- | --- | --- |
| Player vs player ships | Pass through each other everywhere, with a visual fade or outline where they overlap (3–0). Berths are assigned by the server. | No pairwise player resolution on path segments. NPC and terrain contact stay as implemented ([ship physics](ship-physics.md)). |
| Push into the wind | Never. A gust multiplies a zero polar inside the no-go zone (unanimous, both reviews). | [Wind physics](wind-physics.md) §4 and the first row of §13 stand. |
| Recovery from irons | Smooth, blended rudder-authority floor peaking at about 0.22 when the true wind angle is inside the no-go sector and speed is low. Target 35–50 s to bear away, empty and laden (3–0). Turning only, never propulsion. | Replaces the 3.5–5 minute stall. Tuning default, measured in tests. |
| Getting into port against a headwind | Neither sweeps nor towing until docking playtests show a need (3–0). Each port must be reachable on tacks within its approach radius, checked as a data test once ports exist. | No new propulsion path. |
| Gameplay gusts | Built now as a pure, deterministic `effectiveWind(snapshot, serverUtcSec)`, enabled for gameplay only behind a lab flag that is off by default (3–0). Cosmetic layers (cloth, flags, audio, cat's-paws) read the same schedule. The MMO keeps gameplay gusts off until PHP parity fixtures pass. | One gust schedule for visuals and physics. |
| Gust shape | Speed only, ×0.85–1.15 (the schedule never exceeds 1.15; 1.2 is only the upper limit of the lab's capture override), 35–70 s plateaus plus ramps, mean 1.0 over every 10-minute block, uniform across the region (coastal shelter is visual only). Direction shifts (±5–8° over 3–6 min) wait until the tack planner is proven. | From the two reviews; not contested by the panel. |
| Gusts crossing 12 m/s in `rough` | Allowed, briefly (2–1). The gale/reef HUD cue uses hysteresis: show above 12.5 m/s, clear below 11.5 m/s. | The §6 efficiency loss is continuous, so this teaches reefing without a cliff. |
| Schedule vs revisions | Gusts are a schedule inside a weather revision, keyed by region, revision, seed and UTC; never a revision per gust (3–0). | No extra polling, writes or segment splits. |
| Attentive helm vs autopilot | At most 3% faster passage for attentive helming (2–1), enforced by a deterministic fixture that also checks gusts against steady wind. | Skill is rewarded through routing, docking and hazards rather than babysitting. |
| Alternating auto-tack | On by default for traders; any manual input overrides immediately (3–0). Hold each tack for at least about 60 s and until speed recovers to 80% of target, with a maximum dwell. Hazard and clearance checks override the hold: tack early while there is room, or report the waypoint unreachable. Gust ramps never reset its hysteresis. | Implements the [wind physics](wind-physics.md) §9 planner. |
| Wind-lines assist | Chart-hatch wind lines, on during the first voyage until dismissed, then off; static under reduced motion (3–0). | The 3-second wind-direction test runs with the HUD and the assist off. |
| Cat's-paws under reduced motion | Near-static and faded (2–1). The gust state is also shown as text or an icon in the HUD. | The 3-second test must also pass with reduced motion on. |
| Wind visuals | Cat's-paws and wind-aligned spume texture (Beaufort ≥6) on every preset. Airborne spray, rain slant and port smoke from Medium; windrows and shore foliage sway on High. No dust or leaves at sea, and no stylised camera-following streaks. Airborne spray is cut under reduced motion. Diagnostics show true and apparent wind. | From the two reviews; not contested by the panel. Status labels ("In irons", "Luffing", gale) must not flicker with gusts. |

## 2026-12-07 — Start-up choices

| Topic | Decision | Consequence |
| --- | --- | --- |
| Priority | Build the M0A ocean laboratory first. Backend scaffolding waits until the look, sailing feel and physics are approved. | `backend/` is not scaffolded yet. The Docker `php` and `db` services exist but are not needed for the lab (`make lab`). |
| Accounts at M0 | Guest access only. Real accounts come later. | No email, password reset or Mailpit dependency for M0. |
| Licence | Not chosen yet. | Add no `LICENSE` file. Do not accept outside contributions or import assets whose terms depend on our licence. |
| Large assets | Plain git for now, no Git LFS. | Keep committed binaries small: compressed textures, optimised GLB, short audio loops. Revisit if the repository grows uncomfortably. |
| Reference hardware | The Windows machines available here: this workstation (Windows host of the WSL2 environment) and the Windows PC on the LAN ("ordi-nat"), using the browsers installed on them. | Record CPU, GPU, browser version and resolution with every M0A profile. Exact specifications still to be filled in. |
| Deployment | Reuse the o2switch auto-deploy pattern from [Starbugstone/test-auto-deploy](https://github.com/Starbugstone/test-auto-deploy): GitHub CI validates a commit, the hosting account polls by cron, fetches that commit, builds it and switches the live version, keeping two previous versions for rollback. | No SSH from GitHub runners. Set up when the backend exists. |
| Local environment | Docker Compose in [`.docker/`](../.docker/README.md): Apache/PHP 8.5, MariaDB 10.6, Node 24 Vite servers, optional Adminer, Mailpit and Playwright. | `make help` lists the commands. |
| Lint and quality gates (2026-12-07) | ESLint 10 flat config with typescript-eslint 8.75 type-aware rules (supports TypeScript 6.0) and eslint-plugin-vue; Prettier 3.10.2 pinned; package boundaries and Babylon deep imports enforced as lint rules; GitHub Actions CI runs lint, format check, typecheck, Vitest, build and the Playwright smoke test on pushes and pull requests to `main`. No git hook. | Run `make check` before every push. Rules and commands in [code quality gates](quality.md). PHPStan, PHP-CS-Fixer and Deptrac join CI with the backend. |
