#!/usr/bin/env bash
# Run Playwright suites against THIS checkout's lab (started if needed) in the Docker e2e runner.
# Usage: run.sh <suite[,suite]> [playwright args...]
#   suites: smoke | health | journeys | capture | soak | all
#   e.g.  run.sh journeys -g 'approach land'
#         SOAK_SIM_SEC=600 SOAK_WALL_SEC=600 run.sh soak
# A full journeys suite holds a machine-wide lock (/tmp/aos-full-journeys.lock): one at a time.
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
  "$SCRIPTS/lab-up.sh"
  [ "$LAB_PORT_AUTO" != 1 ] || resolve_lab_port
fi
# A full journeys run (no file filter, no -g) takes 17 min on a quiet host and hours when several
# run at once on the shared CPUs: only one at a time on the whole machine, the others wait in line.
full=0
case ",$suite," in *,journeys,* | *,all,*) full=1 ;; esac
for a in "$@"; do
  case "$a" in
    --list) full=0 ;;
    -*) ;;
    *) full=0 ;; # a file filter or a -g pattern
  esac
done
if [ "$full" = 1 ]; then
  lock=/tmp/aos-full-journeys.lock
  exec 9>>"$lock"
  if ! flock -n 9; then
    echo "another full journeys suite is running on this machine ($(cat "$lock.owner" 2>/dev/null || echo unknown)); waiting for it to finish"
    flock 9
  fi
  echo "$ROOT @ $(git rev-parse --short HEAD) since $(date -u +%H:%MZ)" > "$lock.owner"
fi
echo "project $COMPOSE_PROJECT_NAME · port $LAB_PORT · suite $suite · $ROOT @ $(git rev-parse --short HEAD)"
load_note
# Arguments go through make's shell: quote each one.
args=""
for a in "$@"; do args+=" $(printf '%q' "$a")"; done
exec make --no-print-directory e2e E2E_SUITES="$suite" E2E_ARGS="$args"
