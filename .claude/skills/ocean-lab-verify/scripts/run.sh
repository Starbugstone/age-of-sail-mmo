#!/usr/bin/env bash
# Run Playwright suites against THIS checkout's lab (started if needed) in the Docker e2e runner.
# Usage: run.sh <suite[,suite]> [playwright args...]
#   suites: smoke | health | journeys | journeys-full | capture | soak | all
#   e.g.  run.sh journeys -g 'approach land'
#         SOAK_SIM_SEC=600 SOAK_WALL_SEC=600 run.sh soak
# A full journeys suite holds a machine-wide lock (/tmp/aos-full-journeys.lock): one at a time.
# Evidence: frontend/test-results/ (failures, traces, journey screenshots; wiped by the next run),
#           frontend/playwright-report/index.html, frontend/lab-captures/ (captures, soak report).
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

suite=${1:?usage: run.sh <smoke|health|journeys|journeys-full|capture|soak|all> [playwright args...]}
shift
# Bare journeys is the quick local check. Keep file and title filters independent of
# the quick tags, so an explicit selection can reach any journey.
filtered=0
list=0
skip_value=0
for a in "$@"; do
  if [ "$skip_value" = 1 ]; then skip_value=0; continue; fi
  case "$a" in
    --list) list=1 ;;
    -g|--grep|--grep=*|--test-list|--test-list=*|--last-failed|--only-changed*) filtered=1 ;;
    --reporter|--add-reporter|--output|--workers|-j|--timeout|--global-timeout|--max-failures|--retries|--trace|--project|\
    --repeat-each|--shard|--grep-invert|-G|--test-list-invert|--config|-c|--tsconfig|--last-failed-file|--browser) skip_value=1 ;;
    -*) ;;
    *) filtered=1 ;;
  esac
done
# Every listed suite must be one of these: online, kraken, duel and review have their own entry
# points (make journeys-online, tools/kraken/local.sh, tools/duel/local.sh, review.sh).
for one in ${suite//,/ }; do
  case "$one" in
    smoke|health|journeys|capture|soak|all) ;;
    journeys-full) [ "$suite" = journeys-full ] || { echo "journeys-full runs alone" >&2; exit 2; } ;;
    *) echo "unknown suite '$one' (smoke, health, journeys, journeys-full, capture, soak, all)" >&2; exit 2 ;;
  esac
done
full=0
startup=()
case ",$suite," in
  ,journeys-full,) suite=journeys; full=1 ;;
  ,journeys,)
    if [ "$filtered" = 0 ]; then
      suite=smoke,journeys
      set -- --grep=@quick --max-failures=1 --global-timeout=300000 "$@"
      startup=(--http-only) # Both quick tests already check scene readiness.
    fi ;;
  *,journeys,* | *,all,*) full=1 ;;
  *,smoke,* | *,health,* | *,capture,* | *,soak,*) ;;
  *) echo "unknown suite '$suite' (smoke, health, journeys, journeys-full, capture, soak, all)" >&2; exit 2 ;;
esac

# Listing tests needs neither a running lab nor a slot on the shared renderer.
if [ "$list" = 1 ]; then
  make --no-print-directory init
  exec "${DC[@]}" --profile lab --profile e2e run --rm --no-deps -e AOS_E2E_SUITES="$suite" e2e npx --no-install playwright test "$@"
fi
# Start through lab-up.sh (init, npm ci, port lock) rather than make's unlocked start.
if [ ! -f .docker/.env ] || [ -z "$("${DC[@]}" --profile lab ps -q --status running ocean-lab 2>/dev/null)" ]; then
  "$SCRIPTS/lab-up.sh" "${startup[@]}"
  [ "$LAB_PORT_AUTO" != 1 ] || resolve_lab_port
fi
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
