#!/usr/bin/env bash
# Start this checkout's ocean lab from a clean state and wait until the 3D scene is ready.
# Works in a fresh git worktree: creates .docker/.env (make init) and installs npm dependencies
# in the container when frontend/node_modules is missing. Prints the URL to open.
#
# Usage: lab-up.sh            (project and port resolved by env.sh)
#        COMPOSE_PROJECT_NAME=aos-sea LAB_PORT=5181 lab-up.sh
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

echo "checkout  $ROOT @ $(git rev-parse --short HEAD)"
echo "project   $COMPOSE_PROJECT_NAME"
echo "port      $LAB_PORT"

if windows_reserved_port "$LAB_PORT"; then
  echo "LAB_PORT=$LAB_PORT is in a Windows-excluded TCP range: Docker cannot bind it. Pick another" >&2
  echo "(netsh.exe int ipv4 show excludedportrange protocol=tcp)." >&2
  exit 1
fi
make --no-print-directory init
if [ ! -d frontend/node_modules ] || node_modules_stale; then
  echo "frontend/node_modules missing or older than package-lock.json: npm ci in the container (one to three minutes)"
  running=$("${DC[@]}" --profile lab ps -q --status running ocean-lab 2>/dev/null)
  # A running dev server holds files under node_modules/.vite; stop it before reinstalling.
  [ -z "$running" ] || "${DC[@]}" --profile lab rm -f -s ocean-lab
  "${DC[@]}" --profile lab run --rm --no-deps ocean-lab npm ci --no-audit --no-fund
fi
# A stopped or never-started container of this project keeps its old port; recreate it.
existing=$("${DC[@]}" --profile lab ps -a -q ocean-lab 2>/dev/null)
running=$("${DC[@]}" --profile lab ps -q --status running ocean-lab 2>/dev/null)
if [ -n "$existing" ] && [ -z "$running" ]; then
  echo "removing this project's stopped ocean-lab container ($existing)"
  "${DC[@]}" --profile lab rm -f -s ocean-lab
fi
make --no-print-directory lab-up
make --no-print-directory lab-wait
echo "Ready: http://127.0.0.1:$LAB_PORT/  (project $COMPOSE_PROJECT_NAME; stop with $(dirname "${BASH_SOURCE[0]}")/down.sh)"
