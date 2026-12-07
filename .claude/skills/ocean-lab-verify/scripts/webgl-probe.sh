#!/usr/bin/env bash
# Run @aos/ocean's live WebGL probe (frontend/packages/ocean/tests/webgl.js) against THIS checkout's
# lab in the Docker e2e runner: shader vs CPU wave agreement (144 samples, four sea states, clock
# rebases, a synthetic float shore, shoaling) and a WebGL context loss/restore that must render the
# paused storm byte-identically. Needs the Vite dev server (it imports package modules by /@fs/ URL).
# webgl.js waits for 'webglcontextrestored' without a deadline, so a lab that never restores its
# context hangs; PROBE_TIMEOUT (seconds, default 240) turns that into a failure.
# Usage: webgl-probe.sh
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
[ -f .docker/.env ] && [ -d frontend/node_modules ] || { echo "run lab-up.sh first (no .docker/.env or node_modules)" >&2; exit 1; }
echo "project $COMPOSE_PROJECT_NAME · port $LAB_PORT · webgl probe · $ROOT @ $(git rev-parse --short HEAD)"
make --no-print-directory lab-up >/dev/null
timeout_s="${PROBE_TIMEOUT:-240}"
status=0
"${DC[@]}" --profile lab --profile e2e run --rm --no-deps e2e timeout "$timeout_s" node packages/ocean/tests/webgl.js || status=$?
[ "$status" -eq 124 ] && echo "FAIL webgl probe gave no result in ${timeout_s}s (a lost WebGL context that is never restored hangs it)" >&2
exit "$status"
