# Maintainer decisions

Decisions taken by the maintainer that settle open questions in the other docs. Newest first. Each entry states what was decided and what it changes.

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
