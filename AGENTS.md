# Contributor and coding-agent guidance

This is an original design-stage browser maritime trading game. Read README and docs before implementation. Preserve the shared-hosting-first constraint and server-authoritative gameplay. Do not silently add paid services, persistent daemons, Redis, WebSockets, runtime LLM calls, PvP, external database access or copied commercial assets. Do not make synchronous cooperative combat a requirement for alpha.

- Implement small vertical slices, write deterministic unit and integration tests and record architectural decisions in docs. Treat all numbers as tuning defaults; validate with actual profiles, not invented benchmarks.
- Keep PHP domain logic separate from HTTP transport, TypeScript visual prediction separate from authoritative rules, and data definitions separate from engines. Never trust client wallet, inventory, position, price, damage, session ownership or time. Validate and bound input. Use UTC server time and integer currency.
- Make trades and other persistent economy mutations atomic and idempotent. Explicitly document locks, concurrency, migration rollback, ledger invariants and failure/reconnect cases. Short bounded HTTP requests; no per-frame DB writes or whole-world queries.
- Use readable, accessible interfaces, reduced-motion support and text labels in addition to colour. Keep art provenance documented and secrets out of public commits. No licence decision has been made; ask the maintainer to select one before assuming reuse rights.
- Prefer independent issue-sized changes; run PHPUnit, Vitest and relevant integration/Playwright tests and state any untested behaviour. Do not claim real hosting capacity until benchmarked under approved conditions.
