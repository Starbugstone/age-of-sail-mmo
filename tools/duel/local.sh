#!/usr/bin/env bash
# Two signed-in captains, private MariaDB and no changes to the development sea.
set -euo pipefail
cd "$(dirname "$0")/../.."
mode=${1:-journey}
case "$mode" in
  manual|journey|trial|staggered|victory|escape|decline|rejoin|patrol|repairs) ;;
  *) echo 'Usage: local.sh [journey|decline|escape|rejoin|victory|trial|staggered|patrol|repairs|manual]' >&2; exit 1 ;;
esac
export LAB_MODE=online DB_NAME=aosduel DUEL_TMP
DUEL_TMP=$(mktemp -d "${TMPDIR:-/tmp}/aos-duel.XXXXXXXX")
compose() {
  docker compose -p aos-duel-trial --env-file .docker/.env -f .docker/compose.yaml -f tools/duel/compose.yaml --profile lab "$@"
}
php_trial() { compose exec -T -u app php php "$@"; }
fixture() { php_trial /app/tools/duel/fixture.php "$run" "$@"; }
run=''
browser=''
if test -n "$(compose ps -q --status running)"; then
  echo 'The duel trial project is already in use.' >&2
  rmdir "$DUEL_TMP"
  exit 1
fi
cleanup() {
  if test -n "$browser" && docker inspect "$browser" >/dev/null 2>&1; then
    docker stop --timeout 5 "$browser" >/dev/null || true
  fi
  if test -n "$run"; then fixture clear || true; fi
  compose stop --timeout 5 ocean-lab php mailpit db
  rm -rf -- "$DUEL_TMP"
}
trap cleanup EXIT
trap 'exit 130' INT TERM
mkdir -p frontend/lab-captures/duel
compose up -d php
php_trial bin/console doctrine:migrations:migrate --no-interaction
compose up -d --wait --no-deps ocean-lab
run_pair() {
  local scenario=$1 delay=$2
  run=$(node -p "require('node:crypto').randomBytes(5).toString('hex')")
  fixture seed "$scenario"
  if test "$mode" = manual; then
    echo "Local captains are duel-$run-{0,1}@example.com, password harbour-duel-$run-{index}-pass"
    echo "Open http://127.0.0.1:15173 and press Enter here to stop."
    read -r
  else
    browser="aos-duel-e2e-$run"
    compose --profile e2e run --name "$browser" --rm --no-deps -e AOS_E2E_SUITES=duel \
      -e DUEL_RUN="$run" -e DUEL_CASE="$mode" -e DUEL_FORMATION="$scenario" -e DUEL_DELAY="$delay" \
      e2e npx playwright test --reporter=list --output="lab-captures/duel/$mode-$scenario-$delay"
    browser=''
  fi
  fixture audit
  fixture clear
  run=''
}
case "$mode" in
  manual) run_pair "${2:-line}" 0 ;;
  trial|staggered)
    for scenario in line underway wide; do
      for delay in 0 150 400; do run_pair "$scenario" "$delay"; done
    done ;;
  escape) run_pair escape 0 ;;
  patrol) run_pair patrol 0 ;;
  repairs) run_pair repairs 0 ;;
  *) run_pair line 0 ;;
esac
