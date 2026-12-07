#!/usr/bin/env bash
# Run @aos/ocean's live WebGL probe (frontend/packages/ocean/tests/webgl.js) against THIS checkout's
# lab in the Docker e2e runner: shader vs CPU wave agreement (144 samples, four sea states, clock
# rebases, a synthetic float shore, shoaling) and a WebGL context loss/restore that must render the
# paused storm byte-identically. Needs the Vite dev server (it imports package modules by /@fs/ URL).
# Usage: webgl-probe.sh
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
[ -f .docker/.env ] && [ -d frontend/node_modules ] || { echo "run lab-up.sh first (no .docker/.env or node_modules)" >&2; exit 1; }
echo "project $COMPOSE_PROJECT_NAME · port $LAB_PORT · webgl probe · $ROOT @ $(git rev-parse --short HEAD)"
make --no-print-directory lab-up >/dev/null
exec "${DC[@]}" --profile lab --profile e2e run --rm --no-deps e2e node packages/ocean/tests/webgl.js
