#!/usr/bin/env bash
# Stop and remove only THIS checkout's Compose project (containers and network). Volumes are kept.
# Selection is by the exact Compose project label, never by a container-name pattern: worktrees
# share name fragments such as "e2e-run" and "ocean-lab". Refuses a project whose containers mount
# another checkout (an inherited COMPOSE_PROJECT_NAME pointing at someone else's lab).
# Usage: down.sh [--dry-run]   stop the whole project
#        down.sh --runs        stop only this project's one-off e2e runs (a stuck or orphaned
#                              Playwright run); the lab keeps running
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

mode=${1:-}
case "$mode" in '' | --dry-run | --runs) ;; *) echo "usage: down.sh [--dry-run|--runs]" >&2; exit 2 ;; esac
echo "project $COMPOSE_PROJECT_NAME ($ROOT)"
label="label=com.docker.compose.project=$COMPOSE_PROJECT_NAME"
filters=(--filter "$label")
[ "$mode" != --runs ] || filters+=(--filter "label=com.docker.compose.oneoff=True")
ids=$(docker ps -a -q "${filters[@]}")

for id in $ids; do
  mounts=$(docker inspect --format '{{range .Mounts}}{{println .Source}}{{end}}' "$id")
  [ -z "$mounts" ] && continue
  ours=""
  while IFS= read -r source; do
    case "$source" in "$ROOT" | "$ROOT"/*) ours=1 ;; esac
  done <<<"$mounts"
  if [ -z "$ours" ]; then
    echo "refusing: container $(docker inspect --format '{{.Name}}' "$id") of project $COMPOSE_PROJECT_NAME mounts another checkout:" >&2
    echo "$mounts" | sed 's/^/  /' >&2
    echo "unset COMPOSE_PROJECT_NAME or run down.sh from that checkout" >&2
    exit 1
  fi
done

if [ "$mode" = --runs ]; then
  if [ -z "$ids" ]; then echo "no one-off runs in project $COMPOSE_PROJECT_NAME"; exit 0; fi
  docker ps -a "${filters[@]}" --format '  run {{.Names}} ({{.Status}})'
  # shellcheck disable=SC2086 # ids are whitespace-separated container ids
  docker rm -f $ids >/dev/null
  echo "removed; the lab is untouched"
  exit 0
fi

containers=$(docker ps -a "${filters[@]}" --format '{{.Names}} ({{.Status}})')
networks=$(docker network ls --filter "$label" --format '{{.Name}}')
if [ -z "$containers$networks" ]; then
  echo "nothing to remove for project $COMPOSE_PROJECT_NAME"
  exit 0
fi
[ -n "$containers" ] && echo "$containers" | sed 's/^/  container /'
[ -n "$networks" ] && echo "$networks" | sed 's/^/  network /'
if [ "$mode" = --dry-run ]; then
  echo "dry run: would run 'make down' for project $COMPOSE_PROJECT_NAME"
  exit 0
fi
make --no-print-directory down
