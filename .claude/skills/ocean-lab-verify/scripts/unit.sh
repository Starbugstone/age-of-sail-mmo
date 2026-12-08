#!/usr/bin/env bash
# Run Vitest (all, or the files matching the filters) in this checkout's node container: no host
# Node, no running lab needed. `--npm <script>` runs one frontend npm script instead (for example
# test:wildlife-tools, Node's test runner over tools/wildlife). The pre-push gate is still
# `make check` (lint, format, typecheck, tests, wildlife tools).
# Usage: unit.sh [vitest filters or args]
#        unit.sh --npm <script>
#   unit.sh tackPlanner gusts windVisuals     # files whose path contains one of these
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
[ -d frontend/node_modules ] || { echo "no frontend/node_modules: run lab-up.sh (it installs them)" >&2; exit 1; }
make --no-print-directory init >/dev/null
if [ "${1:-}" = --npm ]; then
  exec "${DC[@]}" --profile lab run --rm --no-deps -T ocean-lab npm run "${2:?unit.sh --npm <script>}"
fi
exec "${DC[@]}" --profile lab run --rm --no-deps -T ocean-lab npx vitest run "$@"
