# shellcheck shell=bash
# Sourced by the other scripts. Resolves this checkout's Compose project and lab port so several
# git worktrees can run their own lab side by side. Never hard-codes a port another stack uses.
#
#   ROOT                  checkout root (git toplevel)
#   COMPOSE_PROJECT_NAME  env value, else "aos" in the main checkout, else "aos-<worktree dir name>"
#   LAB_PORT              env value, else the port this project already publishes, else 5174 for
#                         "aos", else the first free port in 5181-5199
# Windows (Docker Desktop host) reserves some TCP ranges; on this machine 7598-7878 and 7979-8478
# among others (`netsh.exe int ipv4 show excludedportrange protocol=tcp`; the list can change after
# a reboot or a Windows update). lab-up.sh refuses a reserved LAB_PORT; auto-selection skips them.

set -euo pipefail

ROOT=$(git -C "${BASH_SOURCE[0]%/*}" rev-parse --show-toplevel)
cd "$ROOT"

if [ -z "${COMPOSE_PROJECT_NAME:-}" ]; then
  common=$(cd "$(git rev-parse --git-common-dir)" && pwd)
  if [ "$common" = "$ROOT/.git" ]; then
    COMPOSE_PROJECT_NAME=aos
  else
    # Compose project names: lowercase letters, digits, dashes and underscores.
    COMPOSE_PROJECT_NAME="aos-$(basename "$ROOT" | tr '[:upper:]' '[:lower:]' | sed 's/[^a-z0-9_-]/-/g' | cut -c1-40)"
  fi
fi
export COMPOSE_PROJECT_NAME

DC=(docker compose -f .docker/compose.yaml --env-file .docker/.env)

port_in_use() {
  local p=$1
  if docker ps --format '{{.Ports}}' | tr ',' '\n' | grep -Eq "[:.]$p->"; then return 0; fi
  if command -v ss >/dev/null && ss -ltnH 2>/dev/null | awk '{print $4}' | grep -Eq "[:.]$p\$"; then return 0; fi
  return 1
}

# True when Windows (Docker Desktop's host under WSL2) excludes this TCP port: Docker then fails
# to bind it. Reads the live list from netsh.exe (any locale: lines of two port numbers); no-op
# where netsh.exe is absent (plain Linux, CI).
windows_reserved_port() {
  local p=$1
  command -v netsh.exe >/dev/null 2>&1 || return 1
  netsh.exe int ipv4 show excludedportrange protocol=tcp 2>/dev/null | tr -d '\r' |
    awk -v p="$p" '$1 ~ /^[0-9]+$/ && $2 ~ /^[0-9]+$/ && p >= $1 && p <= $2 { found = 1 } END { exit !found }'
}

# True when package-lock.json changed after the last install (e.g. a merge added a dependency).
node_modules_stale() {
  [ -f frontend/node_modules/.package-lock.json ] || return 0
  [ frontend/package-lock.json -nt frontend/node_modules/.package-lock.json ]
}

if [ -z "${LAB_PORT:-}" ]; then
  published=""
  if [ -f .docker/.env ]; then
    published=$("${DC[@]}" --profile lab port ocean-lab 5174 2>/dev/null | tail -1 | sed 's/.*://' || true)
  fi
  if [ -n "$published" ]; then
    LAB_PORT=$published
  elif [ "$COMPOSE_PROJECT_NAME" = aos ] && ! port_in_use 5174; then
    LAB_PORT=5174
  else
    for p in $(seq 5181 5199); do
      if ! port_in_use "$p" && ! windows_reserved_port "$p"; then LAB_PORT=$p; break; fi
    done
  fi
  [ -n "${LAB_PORT:-}" ] || { echo "no free lab port in 5181-5199; set LAB_PORT" >&2; exit 1; }
fi
export LAB_PORT
