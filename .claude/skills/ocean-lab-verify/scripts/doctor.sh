#!/usr/bin/env bash
# Health check. Exits 0 only when this checkout's lab is running, serves THIS checkout and its 3D
# scene reaches window.__aosLab.ready without console errors.
# Usage: doctor.sh [--quick]   (--quick skips the headless browser check)
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
set +e

fail=0
ok() { echo "ok    $*"; }
bad() { echo "FAIL  $*"; fail=1; }

dirty=$(git status --porcelain | head -1)
ok "checkout $ROOT @ $(git rev-parse --short HEAD)${dirty:+ (uncommitted changes)}"
ok "project $COMPOSE_PROJECT_NAME, port $LAB_PORT"
[ -f .docker/.env ] && ok ".docker/.env present" || bad ".docker/.env missing: run make init (lab-up.sh does)"
if [ ! -d frontend/node_modules ]; then
  bad "frontend/node_modules missing: lab-up.sh installs it"
elif node_modules_stale; then
  bad "frontend/node_modules older than package-lock.json (a merge changed dependencies): rerun lab-up.sh"
else
  ok "frontend/node_modules present and current"
fi
windows_reserved_port "$LAB_PORT" && bad "LAB_PORT=$LAB_PORT is in a Windows-excluded TCP range"

container=$("${DC[@]}" --profile lab ps -q ocean-lab 2>/dev/null | cut -c1-12)
if [ -z "$container" ]; then
  bad "ocean-lab is not running in project $COMPOSE_PROJECT_NAME (start: scripts/lab-up.sh)"
  exit 1
fi
health=$(docker inspect --format '{{.State.Health.Status}}' "$container" 2>/dev/null)
[ "$health" = healthy ] && ok "container $container healthy" || bad "container health: $health"

mounted=""
while IFS= read -r source; do
  case "$source" in "$ROOT" | "$ROOT"/*) mounted=1 ;; esac
done < <(docker inspect --format '{{range .Mounts}}{{println .Source}}{{end}}' "$container")
[ -n "$mounted" ] && ok "container mounts this checkout" || bad "container mounts another checkout: $(docker inspect --format '{{range .Mounts}}{{.Source}} {{end}}' "$container")"

hostport=$("${DC[@]}" --profile lab port ocean-lab 5174 2>/dev/null | tail -1)
if [ -z "$hostport" ]; then
  bad "ocean-lab publishes no host port"
else
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "http://$hostport/")
  [ "$code" = 200 ] && ok "HTTP http://$hostport/ (open this in a browser)" || bad "HTTP http://$hostport/ returned $code"
  [ "${hostport##*:}" = "$LAB_PORT" ] || echo "note  published port ${hostport##*:} differs from LAB_PORT=$LAB_PORT"
fi

if [ "${1:-}" != --quick ] && [ $fail -eq 0 ]; then
  log=$(mktemp)
  if make --no-print-directory lab-wait >"$log" 2>&1; then
    ok "3D scene ready: $(grep -o '\[lab-health\].*' "$log" | head -1)"
  else
    bad "3D scene not ready (headless check):"
    grep -vE '^(npm notice| Container)' "$log" | tail -30
  fi
  rm -f "$log"
fi
exit $fail
