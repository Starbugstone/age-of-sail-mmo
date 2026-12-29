# Contributor and coding-agent guidance

This is an original design-stage browser maritime trading game. Read README and docs before implementation. Preserve the shared-hosting-first constraint and server-authoritative gameplay. Do not silently add paid services, persistent daemons, Redis, WebSockets, runtime LLM calls, PvP, external database access or copied commercial assets. Do not make synchronous cooperative combat a requirement for alpha.

- Follow the approved hybrid art direction in [docs/art-and-sailing.md](docs/art-and-sailing.md): painterly maritime realism at sea, coherent miniature-like ports, historically believable ships, and nautical-chart UI. Do not default to flat-shaded placeholder art as the final aesthetic, photorealistic scope, or copied commercial styles/assets. Prioritise ocean/ship feel over content volume.
- Build the backend-independent ocean laboratory early. Keep visual waves/buoyancy, sails, wake, camera and audio client-side; authoritative horizontal movement, weather effects on navigation, cargo, docking and damage remain on the server. No per-frame network or database work. Use WebGL 2 baseline, quality scaling and measured frame times; WebGPU/FFT are optional evidence-gated upgrades. Use shared wave definitions for shader and CPU sampling, with tests for phase/coordinate agreement and bounded motion. Do not add a general fluid simulator or full rigid-body network physics as a prerequisite.
- Implement small vertical slices, write deterministic unit and integration tests and record architectural decisions in docs. Treat all numbers as tuning defaults; validate with actual profiles, not invented benchmarks.
- Keep PHP domain logic separate from HTTP transport, TypeScript visual prediction separate from authoritative rules, and data definitions separate from engines. Never trust client wallet, inventory, position, price, damage, session ownership or time. Validate and bound input. Use UTC server time and integer currency.
- Make trades and other persistent economy mutations atomic and idempotent. Explicitly document locks, concurrency, migration rollback, ledger invariants and failure/reconnect cases. Short bounded HTTP requests; no per-frame DB writes or whole-world queries.
- **Hard rule: no captures in git.** Screenshots, sheets, crops, clips, frames and other rendered evidence stay in git-ignored `frontend/lab-captures/`; never `git add -f` them or copy them elsewhere in the tree, and docs never link to them. Report evidence by local path; committed evidence is text only (numbers, tables, JSON, CSV). Only art the game loads (`frontend/packages/*/art`, `frontend/apps/*/public/assets`) and `docs/concept-art` may be tracked images. `npm run check` enforces this.
- Use readable, accessible interfaces, reduced-motion support and text labels in addition to colour. Keep art provenance documented and secrets out of public commits. No licence decision has been made; ask the maintainer to select one before assuming reuse rights.
- Prefer independent issue-sized changes. Run the tests relevant to the change, including PHPUnit for backend changes. State any untested behaviour. Do not claim real hosting capacity until benchmarked under approved conditions.
- Follow [the local verification guide](docs/quality.md#local-verification). Run `make check` once before pushing. For visual changes, default to `make journeys` (two browser checks) and a few representative views. Use a focused test for a specific risk. Reuse passing results on unchanged code. Reserve full journey runs, complete render comparisons and soak tests for releases, explicit requests or evidence of a wider regression.

## Repeated mistakes and what stops them

Each of these happened at least twice. When a mistake comes back, stop it with structure, a type, a lint rule or a check before adding prose, prove that the check fails on the real mistake and add a row here. Drop a row once the mistake can no longer happen.

| Rule | Enforced by |
| --- | --- |
| No captures in git, and no links to them | `npm run check:captures` |
| No server address in the demo | The demo build stops and names the module (`demoWithoutServer` in `frontend/apps/ocean-lab/vite.config.ts`) |
| The app calls the server through `apiRequest()` | ESLint `aos/api-path-owner` |
| `smooth()` and `ramp()` from `@aos/contracts`, never a local copy | ESLint `aos/shared-easing` |
| API controllers ask `CaptainPin` for the captain and leave refusals to `ApiExceptionListener` | PHPStan `CaptainRequestRule` |
| A test that replays an old migration also replays the later ones | PHPUnit `SchemaGuard` names the test class |
| A browser journey looks only for buttons, labels and test ids that the game writes | `npm run check:journey-names` names the line |
| No `self::method(...)` or `$this->method(...)` in `backend/src`: it can crash PHP 8.3 | PHPStan `MethodCallableRule` |
| Entities and migrations describe the same schema, and every migration rolls back | `backend/tests/migrations.sh`, in `make backend-check` and CI |
| Tables in Markdown keep their layout | The root `.prettierrc.json`: Prettier leaves Markdown outside `frontend/` alone |

## End-of-task housekeeping (required for every agent)

- Before marking a task complete, preserve intended changes through the repository's normal commit, push and review workflow. Verify the remote contains the work; retain open PR branches, unique commits, uncommitted changes, and any checkout still needed for review or another agent. Never force-delete or discard uncertain work.
- Stop only task-owned test servers and processes. Remove task-owned temporary containers, networks and disposable volumes using their project-specific teardown; never prune shared Docker resources or touch real data, shared services, deployment resources or another agent’s workspace.
- Remove one-off helper scripts, scratch files, temporary fixtures, generated build/test artifacts, temporary downloads and task-local dependencies that are no longer needed. Keep intentionally maintained, tracked, referenced or reusable scripts and evidence required for review. Do not remove unrelated ignored or untracked files.
- Remove your own disposable Git worktree only after verifying it is clean, inactive and all meaningful commits are safely retained remotely; delete a task branch only when its work is merged or otherwise safely retained and no review depends on it. Use normal non-forced Git housekeeping. Never remove the primary checkout, long-lived branches, or another agent's worktree.
- If a task cannot be safely cleaned, leave the affected resources in place and explain why. Include a short cleanup summary in your final handoff, listing resources removed and anything intentionally retained. The coordinating agent checks this for each subagent, including failed or cancelled tasks.
