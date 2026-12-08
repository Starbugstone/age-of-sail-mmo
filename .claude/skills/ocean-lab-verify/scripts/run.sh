#!/usr/bin/env bash
# Run Playwright suites against THIS checkout's lab (started if needed) in the Docker e2e runner.
# Usage: run.sh <suite[,suite]> [playwright args...]
#   suites: smoke | health | journeys | capture | soak | all
#   e.g.  run.sh journeys -g 'approach land'
#         SOAK_SIM_SEC=600 SOAK_WALL_SEC=600 run.sh soak
# Evidence: frontend/test-results/ (failures, traces, journey screenshots; wiped by the next run),
#           frontend/playwright-report/index.html, frontend/lab-captures/ (captures, soak report).
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

suite=${1:?usage: run.sh <smoke|health|journeys|capture|soak|all> [playwright args...]}
shift
case ",$suite," in
  *,smoke,* | *,health,* | *,journeys,* | *,capture,* | *,soak,* | *,all,*) ;;
  *) echo "unknown suite '$suite' (smoke, health, journeys, capture, soak, all)" >&2; exit 2 ;;
esac

# Start through lab-up.sh (init, npm ci, port lock) rather than make's unlocked start.
if [ ! -f .docker/.env ] || [ -z "$("${DC[@]}" --profile lab ps -q --status running ocean-lab 2>/dev/null)" ]; then
  "$(dirname "${BASH_SOURCE[0]}")/lab-up.sh"
  [ "$LAB_PORT_AUTO" != 1 ] || resolve_lab_port
fi
echo "project $COMPOSE_PROJECT_NAME · port $LAB_PORT · suite $suite · $ROOT @ $(git rev-parse --short HEAD)"
# Arguments go through make's shell: quote each one.
args=""
for a in "$@"; do args+=" $(printf '%q' "$a")"; done
exec make --no-print-directory e2e E2E_SUITES="$suite" E2E_ARGS="$args"
