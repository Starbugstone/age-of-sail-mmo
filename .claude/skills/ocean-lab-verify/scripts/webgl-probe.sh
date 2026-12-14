#!/usr/bin/env bash
# Run one of @aos/ocean's live browser probes (frontend/packages/ocean/tests/<probe>.js) against
# THIS checkout's lab in the Docker e2e runner (starting the lab through lab-up.sh if needed).
# webgl and windAssist need the Vite dev server (they import package modules by /@fs/ URL or patch
# dev modules); benchmarkSampler builds and serves its own production bundle.
#   webgl      (default) shader vs CPU wave agreement (600 samples: 216 over four sea states, clock rebases,
#              a synthetic float shore, both sides of the atlas edge, shoaling, plus 384 around a hull
#              far from the origin with a triangle interpolation limit), the hull-centred
#              water draw at close and far zoom on each preset, and a WebGL context loss/restore that
#              must render the paused storm byte-identically. Fails by itself when the context is not
#              restored within PROBE_RESTORE_TIMEOUT_MS (default 30000).
#   windAssist the wind trails: one blended instanced draw after the water per frame, downwind
#              travel on the simulation clock, gust speed and extra trails, per-preset counts,
#              night and rain lighting, dismissal that survives a reload, still strokes under reduced
#              motion, and changed water pixels. Writes frontend/lab-captures/wind/hud/{*.png,draws.json}.
#   benchmarkSampler [/@fs/<dir>]  CPU cost of the production wave sampler on the 34-animal motion
#              rough-water wildlife fixture: heightAt and full sample per call, whole wildlife update,
#              against a constant-height control; with a module directory, also against an older
#              waves.ts/dispersion.ts (reports their height difference; no limit). SwiftShader/Docker CPU
#              timings vary with load: compare paired runs only, never as hardware evidence.
# PROBE_TIMEOUT (seconds, default 240) is the outer guard for any other hang (exit 124). Under heavy
# load raise it: on 2026-12-09 at load average 25 windAssist was still running at 240 s.
# Usage: webgl-probe.sh [webgl|windAssist|benchmarkSampler [/@fs/<dir>]]
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
probe=${1:-webgl}
case "$probe" in
  webgl | windAssist | benchmarkSampler) ;;
  *) echo "unknown probe '$probe' (webgl, windAssist, benchmarkSampler)" >&2; exit 2 ;;
esac
shift || true
if [ ! -f .docker/.env ] || [ -z "$("${DC[@]}" --profile lab ps -q --status running ocean-lab 2>/dev/null)" ]; then
  "$SCRIPTS/lab-up.sh"
  [ "$LAB_PORT_AUTO" != 1 ] || resolve_lab_port
fi
echo "project $COMPOSE_PROJECT_NAME · port $LAB_PORT · $probe probe · $ROOT @ $(git rev-parse --short HEAD)"
load_note
timeout_s="${PROBE_TIMEOUT:-240}"
status=0
adapter=fixture-probe
if [[ "$probe" == benchmarkSampler ]]; then adapter=fixture-build; fi
"${DC[@]}" --profile lab --profile e2e run --rm --no-deps -e PROBE_RESTORE_TIMEOUT_MS -e WIND_PROBE_OUTPUT e2e timeout "$timeout_s" node --import "/app/.claude/skills/ocean-lab-verify/scripts/$adapter.mjs" "packages/ocean/tests/$probe.js" "$@" || status=$?
[ "$status" -eq 124 ] && echo "FAIL $probe probe gave no result in ${timeout_s}s (the lab did not load or a page call hung)" >&2
exit "$status"
