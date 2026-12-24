#!/usr/bin/env bash
# Start this checkout's ocean lab from a clean state and wait until the 3D scene is ready.
# Works in a fresh git worktree: creates .docker/.env (make init) and installs npm dependencies
# in the container when frontend/node_modules is missing. Prints the URL to open.
# Safe to run in several worktrees at once: an auto-selected port is chosen and bound under a
# host-wide lock (env.sh, lock_lab_ports), so two starts never take the same port.
#
# Usage: lab-up.sh            (project and port resolved by env.sh)
#        lab-up.sh --http-only (skip the 3D doctor when the next tests check readiness)
#        lab-up.sh --recreate (replace this project's running lab container: a fresh Vite server)
#        COMPOSE_PROJECT_NAME=aos-sea LAB_PORT=5181 lab-up.sh
#        LAB_SUBNET=10.246.61.0/26 lab-up.sh (Docker's default address pools are full)
# --recreate is the cure for a dev server left stale by a large merge or branch switch: the page
# fails with "The requested module '…' does not provide an export named '…'" (seen 2026-12-09).
# It stops any suite running against this lab; it binds 127.0.0.1 like a normal start.
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
case "${1:-}" in
  ''|--http-only) recreate="" ;;
  --recreate) recreate=1 ;;
  *) echo "usage: lab-up.sh [--recreate|--http-only]" >&2; exit 2 ;;
esac

echo "checkout  $ROOT @ $(git rev-parse --short HEAD)"
echo "project   $COMPOSE_PROJECT_NAME"

make --no-print-directory init
# The npm ci one-off needs the project network too. Create it before the first
# Compose run when the caller supplied a subnet because Docker's pools are full.
net="${COMPOSE_PROJECT_NAME}_default"
if [ -n "${LAB_SUBNET:-}" ] && ! docker network inspect "$net" >/dev/null 2>&1; then
  echo "network   $net on $LAB_SUBNET"
  created_network=$(docker network create --subnet "$LAB_SUBNET" \
    --label com.docker.compose.network=default \
    --label "com.docker.compose.project=$COMPOSE_PROJECT_NAME" \
    --label "com.docker.compose.version=$(docker compose version --short)" "$net")
  # On a failed install, release only the network created by this invocation.
  trap 'docker network rm "$created_network" >/dev/null 2>&1 || true' EXIT
fi
if [ ! -d frontend/node_modules ] || node_modules_stale; then
  echo "frontend/node_modules missing or older than package-lock.json: npm ci in the container (one to three minutes)"
  running=$("${DC[@]}" --profile lab ps -q --status running ocean-lab 2>/dev/null)
  # A running dev server holds files under node_modules/.vite; stop it before reinstalling.
  [ -z "$running" ] || "${DC[@]}" --profile lab rm -f -s ocean-lab
  "${DC[@]}" --profile lab run --rm --no-deps ocean-lab npm ci --no-audit --no-fund
fi
if [ -n "$recreate" ] && [ -n "$("${DC[@]}" --profile lab ps -a -q ocean-lab 2>/dev/null)" ]; then
  echo "--recreate: removing this project's ocean-lab container"
  "${DC[@]}" --profile lab rm -f -s ocean-lab
fi
# A stopped or never-started container of this project keeps its old port; recreate it.
existing=$("${DC[@]}" --profile lab ps -a -q ocean-lab 2>/dev/null)
running=$("${DC[@]}" --profile lab ps -q --status running ocean-lab 2>/dev/null)
if [ -n "$existing" ] && [ -z "$running" ]; then
  echo "removing this project's stopped ocean-lab container ($existing)"
  "${DC[@]}" --profile lab rm -f -s ocean-lab
fi

lock_lab_ports
# Another worktree may have bound the port env.sh picked while we installed: choose again.
[ "$LAB_PORT_AUTO" != 1 ] || resolve_lab_port
echo "port      $LAB_PORT"
if windows_reserved_port "$LAB_PORT"; then
  echo "LAB_PORT=$LAB_PORT is in a Windows-excluded TCP range: Docker cannot bind it. Pick another" >&2
  echo "(netsh.exe int ipv4 show excludedportrange protocol=tcp)." >&2
  exit 1
fi
make --no-print-directory lab-up
trap - EXIT # The running lab now owns the network. down.sh removes it.
exec 9>&- # Docker has bound the port: let the next worktree choose.
# A cold dev server can pre-bundle a dependency again during the first page load; the check then
# fails on "504 (Outdated Optimize Dep)" and the second load is clean (2026-12-15, 2026-12-20).
if [ "${1:-}" != --http-only ]; then
  lab_wait || { echo "the first health check failed: checking once more"; lab_wait; }
fi
echo "Ready: http://127.0.0.1:$LAB_PORT/  (project $COMPOSE_PROJECT_NAME; stop with $SCRIPTS/down.sh)"
