# shellcheck shell=bash
# Sourced by the other scripts. Resolves this checkout's Compose project and lab port so several
# git worktrees can run their own lab side by side. Never hard-codes a port another stack uses.
#
#   ROOT                  checkout root (git toplevel)
#   COMPOSE_PROJECT_NAME  env value, else "aos" in the main checkout, else "aos-<worktree dir name>"
#   LAB_PORT              env value, else the port this project already publishes, else 5174 for
#                         "aos", else a free port in 5181-5199 (see resolve_lab_port)
# Windows (Docker Desktop host) reserves some TCP ranges; on this machine 7598-7697, 7779-7878 and
# 7979-8478 among others (`netsh.exe int ipv4 show excludedportrange protocol=tcp`; the list can change after
# a reboot or a Windows update). lab-up.sh refuses a reserved LAB_PORT; auto-selection skips them.

set -euo pipefail

# Absolute, because the cd below breaks the relative paths callers were started with.
SCRIPTS=$(cd "${BASH_SOURCE[0]%/*}" && pwd)
ROOT=$(git -C "$SCRIPTS" rev-parse --show-toplevel)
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

# Stops the script unless Docker runs on this machine and Compose made each given container from this very
# checkout (a worktree inside this one is another checkout) with only this checkout's files mounted. For
# scripts that change or remove what is in the project: COMPOSE_PROJECT_NAME, DOCKER_HOST and the Docker
# context can come from the shell and point elsewhere.
require_own_project() {
  local host id from mounts to source
  host=$(docker context inspect --format '{{.Endpoints.docker.Host}}')
  case "$host" in
    unix://* | npipe://*) ;;
    *) echo "refusing: Docker points at $host, not at this machine (DOCKER_HOST, DOCKER_CONTEXT or docker context use)" >&2; exit 1 ;;
  esac
  for id in "$@"; do
    from=$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$id")
    if [ "$from" != "$ROOT/.docker" ]; then
      echo "refusing: container $(docker inspect --format '{{.Name}}' "$id") of project $COMPOSE_PROJECT_NAME comes from ${from:-an unknown place}, not from $ROOT/.docker" >&2
      echo "unset COMPOSE_PROJECT_NAME or run ${0##*/} from that checkout, by the same path" >&2
      exit 1
    fi
    # `docker compose run -v` can put another checkout's files in a container with this checkout's label.
    mounts=$(docker inspect --format '{{range .Mounts}}{{if eq .Type "bind"}}{{println .Destination .Source}}{{end}}{{end}}' "$id")
    while read -r to source; do
      case "$to $source" in
        ' ' | "/app $ROOT") continue ;;
        '/app '*) ;;
        *" $ROOT"/*) continue ;;
      esac
      echo "refusing: container $(docker inspect --format '{{.Name}}' "$id") of project $COMPOSE_PROJECT_NAME mounts $source, not this checkout, at $to" >&2
      exit 1
    done <<<"$mounts"
  done
}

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

# Auto-selected ports: the port this project already publishes, else 5174 for "aos", else the first
# free one in 5181-5199 starting from a slot derived from the project name (stable per worktree).
# "Free" is only true until a container binds it, so two worktrees starting at once could pick the
# same port; lab-up.sh re-resolves under lock_lab_ports and holds the lock until Docker has bound it.
resolve_lab_port() {
  local published="" p i start
  LAB_PORT=""
  if [ -f .docker/.env ]; then
    published=$("${DC[@]}" --profile lab port ocean-lab 5174 2>/dev/null | tail -1 | sed 's/.*://' || true)
  fi
  if [ -n "$published" ]; then
    LAB_PORT=$published
  elif [ "$COMPOSE_PROJECT_NAME" = aos ] && ! port_in_use 5174; then
    LAB_PORT=5174
  else
    start=$(($(printf '%s' "$COMPOSE_PROJECT_NAME" | cksum | cut -d' ' -f1) % 19))
    for i in $(seq 0 18); do
      p=$((5181 + (start + i) % 19))
      if ! port_in_use "$p" && ! windows_reserved_port "$p"; then LAB_PORT=$p; break; fi
    done
  fi
  [ -n "$LAB_PORT" ] || { echo "no free lab port in 5181-5199; set LAB_PORT" >&2; return 1; }
}

# Host-wide lock (all worktrees on this machine) around choosing a port and binding it. Released
# when the calling script exits, or earlier with `exec 9>&-`. No-op without flock.
LAB_PORT_LOCK=${LAB_PORT_LOCK:-/tmp/aos-lab-ports.lock}
lock_lab_ports() {
  command -v flock >/dev/null 2>&1 || return 0
  exec 9>>"$LAB_PORT_LOCK"
  flock -w 600 9 || { echo "waited 10 min for $LAB_PORT_LOCK (another lab start)" >&2; return 1; }
}

# LAB_PORT_AUTO=1 when this script chose the port (children inherit it, so lab-up.sh started from
# run.sh may still re-resolve); empty when the caller set LAB_PORT.
if [ -z "${LAB_PORT:-}" ]; then LAB_PORT_AUTO=1; fi
LAB_PORT_AUTO=${LAB_PORT_AUTO:-}
if [ "$LAB_PORT_AUTO" = 1 ]; then resolve_lab_port; fi
export LAB_PORT LAB_PORT_AUTO

# One line on the host's CPU load, to stderr. Under SwiftShader every lab, suite and eval on the
# machine shares the CPUs: on 2026-12-09, at load average 35-60 on 8 CPUs, captures and checks hit
# their timeouts or were killed, clip runs were cut off before ffmpeg ran, and Vitest's 5 s default
# test timeout failed slow tests. Above 3 per CPU the line says so; it never blocks.
load_note() {
  local load cpus
  load=$(cut -d' ' -f1 /proc/loadavg 2>/dev/null) || return 0
  cpus=$(nproc 2>/dev/null || echo 1)
  if awk -v l="$load" -v c="$cpus" 'BEGIN { exit !(l > 3 * c) }'; then
    echo "load  $load on $cpus CPUs: heavy. Expect SwiftShader timeouts; run one job at a time from this checkout, in the background with a log." >&2
  else
    echo "load  $load on $cpus CPUs" >&2
  fi
}

# Headless readiness check: the Makefile's `lab-wait` Playwright health test, with Playwright's
# output directory inside the container. `make lab-wait` uses frontend/test-results/, and every
# Playwright run empties that directory first: on 2026-12-08 a doctor.sh run deleted the traces
# of a journeys suite running in the same checkout. Expects a running lab.
lab_wait() {
  make --no-print-directory init >/dev/null
  LAB_CHECKOUT=${LAB_CHECKOUT:-$ROOT} LAB_GIT_SHA=${LAB_GIT_SHA:-$(git rev-parse --short HEAD)} \
    "${DC[@]}" --profile lab --profile e2e run --rm --no-deps -T -e AOS_E2E_SUITES=health e2e \
    npx playwright test --reporter=list --output=/tmp/lab-health-results
}
