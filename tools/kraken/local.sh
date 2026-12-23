#!/usr/bin/env bash
# Real HTTP and browser trials, restricted to an isolated local Compose project.
set -euo pipefail
cd "$(dirname "$0")/../.."
export LAB_MODE=online
mode=${1:-both}
project=aos-kraken-load
export KRAKEN_HTTP=18694 KRAKEN_LAB=15172
if test "$mode" = manual; then
  project=aos-kraken-trial
  export KRAKEN_HTTP=18693 KRAKEN_LAB=15171
fi
# Each checkout has its own database passwords. Name a fresh project to leave another's alone.
project=${KRAKEN_PROJECT:-$project}
export KRAKEN_TMP
KRAKEN_TMP=$(mktemp -d "${TMPDIR:-/tmp}/aos-kraken.XXXXXXXX")
mkdir -p "$KRAKEN_TMP/var" frontend/lab-captures/kraken-online
# Keep one revision of the server across all runs, even with live development edits.
cp -R backend/src backend/config shared/data/pve/kraken-online.json "$KRAKEN_TMP/"
compose() {
  docker compose -p "$project" --env-file .docker/.env -f .docker/compose.yaml -f tools/kraken/compose.yaml --profile lab "$@"
}
php_trial() { compose exec -T -u app php php "$@"; }
fixture() { php_trial tests/online-kraken.php "$run" "$1" "$size" "$formation" "$lead"; }
run=''
browser=''
cleanup() {
  # docker compose run may leave its one-off browser behind on Ctrl+C.
  if test -n "$browser" && docker inspect "$browser" >/dev/null 2>&1; then
    docker stop --timeout 5 "$browser" >/dev/null || true
  fi
  if test -n "$run"; then fixture clear || true; fi
  compose stop --timeout 5 ocean-lab php mailpit db
  rm -rf -- "$KRAKEN_TMP"
}
if test -n "$(compose ps -q --status running)"; then
  echo 'The Kraken trial project is already in use.' >&2
  rm -rf -- "$KRAKEN_TMP"
  exit 1
fi
trap cleanup EXIT
trap 'exit 130' INT TERM
compose up -d php
php_trial bin/console doctrine:migrations:migrate --no-interaction
run_trial() {
  run=$(node -p "require('node:crypto').randomBytes(5).toString('hex')")
  size=$1
  formation=$2
  lead=$3
  fixture seed
  if test "$mode" = manual; then
    echo "Local captains are brig-$run-{0..$((size-1))}@example.com, password harbour-brig-$run-{index}-pass"
    echo "Open http://127.0.0.1:15171 or http://127.0.0.1:18693/api/health. Press Enter to stop."
    read -r
  elif test "$mode" = phone || test "$mode" = journey || test "$mode" = escape; then
    browser="$project-e2e-$run"
    compose --profile e2e run --name "$browser" --rm --no-deps -e AOS_E2E_SUITES=kraken \
      -e KRAKEN_CASE="$mode" -e KRAKEN_SIZE="$size" -e KRAKEN_RUN="$run" \
      e2e npx playwright test --reporter=list --output="lab-captures/kraken-online/$mode-$size"
    browser=''
    if test "$mode" = journey; then fixture audit; fi
  else
    node tools/kraken/trial.mjs "$run" "$size" "$formation"
    fixture audit
  fi
  fixture clear
  run=''
}
case "$mode" in
  manual)
    compose up -d --wait --no-deps ocean-lab
    run_trial "${2:-2}" journey "${3:--5}"
    ;;
  journey|phone|escape)
    compose up -d --wait --no-deps ocean-lab
    if test "$mode" = journey; then run_trial 2 journey "${2:-105}"
    elif test "$mode" = escape; then run_trial 2 escape -5
    else
      for count in ${2:-4 8 12}; do run_trial "$count" phone -5; done
    fi
    ;;
  line|sailing|both)
    for count in ${2:-4 8 12}; do
      if test "$mode" != sailing; then run_trial "$count" line -5; fi
      if test "$mode" != line; then run_trial "$count" sailing -5; fi
    done
    ;;
  *) echo 'Usage: local.sh [both|line|sailing|manual|journey|phone|escape] [ships] [lead-seconds]' >&2; exit 1 ;;
esac
