#!/usr/bin/env bash
# Stop and remove only THIS checkout's Compose project (containers and network). Volumes are kept.
# Usage: down.sh [--dry-run]
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

echo "project $COMPOSE_PROJECT_NAME ($ROOT)"
label="label=com.docker.compose.project=$COMPOSE_PROJECT_NAME"
containers=$(docker ps -a --filter "$label" --format '{{.Names}} ({{.Status}})')
networks=$(docker network ls --filter "$label" --format '{{.Name}}')
if [ -z "$containers$networks" ]; then
  echo "nothing to remove for project $COMPOSE_PROJECT_NAME"
  exit 0
fi
[ -n "$containers" ] && echo "$containers" | sed 's/^/  container /'
[ -n "$networks" ] && echo "$networks" | sed 's/^/  network /'
if [ "${1:-}" = --dry-run ]; then
  echo "dry run: would run 'make down' for project $COMPOSE_PROJECT_NAME"
  exit 0
fi
make --no-print-directory down
