#!/usr/bin/env bash
# Run one of @aos/ocean's live WebGL probes (frontend/packages/ocean/tests/<probe>.js) against THIS
# checkout's lab in the Docker e2e runner (starting the lab through lab-up.sh if needed). Both need
# the Vite dev server: they import package modules by /@fs/ URL or read the dev page.
#   webgl      (default) shader vs CPU wave agreement (144 samples, four sea states, clock rebases,
#              a synthetic float shore, shoaling) and a WebGL context loss/restore that must render
#              the paused storm byte-identically. Fails by itself when the context is not restored
#              within PROBE_RESTORE_TIMEOUT_MS (default 30000).
#   windAssist the wind-lines assist: first-voyage hatch draw (144 instances), drift under
#              animation, dismissal and reload, static strokes under reduced motion, and visible ink
#              on paused water. Writes frontend/lab-captures/wind/hud/{*.png,draws.json}.
# PROBE_TIMEOUT (seconds, default 240) is the outer guard for any other hang (exit 124).
# Usage: webgl-probe.sh [webgl|windAssist]
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
probe=${1:-webgl}
case "$probe" in
  webgl | windAssist) ;;
  *) echo "unknown probe '$probe' (webgl, windAssist)" >&2; exit 2 ;;
esac
if [ ! -f .docker/.env ] || [ -z "$("${DC[@]}" --profile lab ps -q --status running ocean-lab 2>/dev/null)" ]; then
  "$(dirname "${BASH_SOURCE[0]}")/lab-up.sh"
  [ "$LAB_PORT_AUTO" != 1 ] || resolve_lab_port
fi
echo "project $COMPOSE_PROJECT_NAME · port $LAB_PORT · $probe probe · $ROOT @ $(git rev-parse --short HEAD)"
timeout_s="${PROBE_TIMEOUT:-240}"
status=0
"${DC[@]}" --profile lab --profile e2e run --rm --no-deps -e PROBE_RESTORE_TIMEOUT_MS e2e timeout "$timeout_s" node "packages/ocean/tests/$probe.js" || status=$?
[ "$status" -eq 124 ] && echo "FAIL $probe probe gave no result in ${timeout_s}s (the lab did not load or a page call hung)" >&2
exit "$status"
