#!/usr/bin/env bash
# Drives the account and admin pages of THIS project's backend in a headless browser
# (journeys/accounts-admin.md). Needs the php, db and mailpit services up and migrated under the same
# COMPOSE_PROJECT_NAME (journeys/backend-movement.md, "Own stack") and frontend/node_modules; no lab.
# Creates one administrator and one player with random names, clears the local rate limiter, and
# deletes both accounts at the end, also after Ctrl-C. Prints one line per check and exits 1 at the first
# that fails, or when an account could not be deleted. Refuses another checkout's stack and a remote Docker.
#
# Usage: web-tour.sh          SHOT=1 also saves frontend/lab-captures/web-tour/<step>.png
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
ids=$(docker ps -a -q --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME")
# shellcheck disable=SC2086 # ids are whitespace-separated container ids
require_own_project $ids
[ -n "$("${DC[@]}" ps -q --status running php 2>/dev/null)" ] || { echo "no php container in project $COMPOSE_PROJECT_NAME: see journeys/backend-movement.md, Own stack" >&2; exit 2; }
if [ ! -f frontend/node_modules/playwright/package.json ] || node_modules_stale; then
  echo "Playwright is missing from frontend/node_modules, or the packages are older than package-lock.json: see journeys/accounts-admin.md" >&2
  exit 2
fi

run=$(openssl rand -hex 4)
AOS_PASSWORD=tour-$(openssl rand -hex 8)
export AOS_PASSWORD TOUR_RUN=$run TOUR_PASSWORD=$AOS_PASSWORD
runner="$COMPOSE_PROJECT_NAME-web-tour-$run"
answer=$(mktemp)
child=""
made=()
unsure=""
stop=""
creating=""
# setsid keeps Ctrl-C, a closed terminal and `timeout` from the commands that must finish.
php() { setsid -w "${DC[@]}" exec -T -u app php php bin/console "$@"; }

# shellcheck disable=SC2317 # the trap calls it
clean_up() {
  local status=$? email
  trap - EXIT
  trap '' TERM INT HUP
  if [ -n "$child" ]; then
    # Until the client has gone, it can still create the container that was just removed.
    kill "$child" 2>/dev/null || true
    while kill -0 "$child" 2>/dev/null; do setsid -w docker rm -f "$runner" >/dev/null 2>&1 || true; sleep 0.5; done
    setsid -w docker rm -f "$runner" >/dev/null 2>&1 || true
  fi
  # Without an answer, the command may still be running in the container.
  [ -z "$unsure" ] || sleep 5
  for email in "${made[@]}"; do
    if ! php dbal:run-sql -q "DELETE FROM user_account WHERE email = '$email'" >/dev/null 2>&1; then
      echo "FAIL could not delete $email from project $COMPOSE_PROJECT_NAME" >&2
      [ "$status" -ne 0 ] || status=1
    fi
  done
  rm -f "$answer"
  exit "$status"
}
trap clean_up EXIT
# shellcheck disable=SC2317 # the traps call it
on_signal() { if [ -n "$creating" ]; then stop=$1; else exit "$1"; fi; }
trap 'on_signal 129' HUP
trap 'on_signal 130' INT
trap 'on_signal 143' TERM

# The address is on the list before the command starts, so an account whose answer is lost is deleted too. It
# comes off only when the command says that the account was there before this run. A signal waits for the answer.
create() {
  local pid code=0
  creating=1
  made+=("$1")
  # Not through php(): a signal to the whole group would end that subshell and leave the command alone.
  setsid "${DC[@]}" exec -T -u app -e AOS_PASSWORD php php bin/console app:user:create "$@" >"$answer" 2>&1 &
  pid=$!
  wait "$pid" || code=$?
  while kill -0 "$pid" 2>/dev/null; do code=0; wait "$pid" || code=$?; done
  if [ "$code" -ne 0 ]; then
    if grep -q 'already exists' "$answer"; then unset 'made[-1]'; else unsure=1; fi
    echo "FAIL could not create $1: $(cat "$answer")" >&2
    stop=${stop:-1}
  fi
  creating=""
  [ -z "$stop" ] || exit "$stop"
}
php cache:pool:clear cache.rate_limiter >/dev/null
create "tour-admin-$run@example.test" "Tour Admin $run" --admin
create "tour-player-$run@example.test" "Tour Player $run"

status=0
# In the background, so that a signal interrupts `wait` at once.
"${DC[@]}" --profile lab --profile e2e run --rm --no-deps -T --name "$runner" -e SHOT -e TOUR_RUN -e TOUR_PASSWORD e2e \
  node /app/.claude/skills/ocean-lab-verify/scripts/web-tour.mjs 2> >(grep -vE '^ Container ' >&2) &
child=$!
wait "$child" || status=$?
child=""
exit "$status"
