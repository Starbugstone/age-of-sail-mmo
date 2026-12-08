#!/usr/bin/env bash
# Run @aos/ocean's live WebGL probe (frontend/packages/ocean/tests/webgl.js) against THIS checkout's
# lab in the Docker e2e runner: shader vs CPU wave agreement (144 samples, four sea states, clock
# rebases, a synthetic float shore, shoaling) and a WebGL context loss/restore that must render the
# paused storm byte-identically. Needs the Vite dev server (it imports package modules by /@fs/ URL).
# webgl.js fails by itself when the context is not restored within PROBE_RESTORE_TIMEOUT_MS
# (default 30000); PROBE_TIMEOUT (seconds, default 240) is the outer guard for any other hang.
# Usage: webgl-probe.sh
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
[ -f .docker/.env ] && [ -d frontend/node_modules ] || { echo "run lab-up.sh first (no .docker/.env or node_modules)" >&2; exit 1; }
echo "project $COMPOSE_PROJECT_NAME · port $LAB_PORT · webgl probe · $ROOT @ $(git rev-parse --short HEAD)"
make --no-print-directory lab-up >/dev/null
timeout_s="${PROBE_TIMEOUT:-240}"
status=0
"${DC[@]}" --profile lab --profile e2e run --rm --no-deps -e PROBE_RESTORE_TIMEOUT_MS e2e timeout "$timeout_s" node packages/ocean/tests/webgl.js || status=$?
[ "$status" -eq 124 ] && echo "FAIL webgl probe gave no result in ${timeout_s}s (the lab did not load or a page call hung)" >&2
exit "$status"
