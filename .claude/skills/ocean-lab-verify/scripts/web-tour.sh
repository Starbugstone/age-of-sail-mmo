#!/usr/bin/env bash
# Drives the account and admin pages of THIS project's backend in a headless browser
# (journeys/accounts-admin.md). Needs the php, db and mailpit services up and migrated under the same
# COMPOSE_PROJECT_NAME (journeys/backend-movement.md, "Own stack"); no lab.
# Creates one administrator and one player with random names, clears the local rate limiter, and
# deletes both accounts at the end. Prints one line per check and exits 1 at the first that fails.
#
# Usage: web-tour.sh          SHOT=1 also saves frontend/lab-captures/web-tour/<step>.png
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
php() { "${DC[@]}" exec -T -u app "$@"; }
[ -n "$("${DC[@]}" ps -q --status running php 2>/dev/null)" ] || { echo "no php container in project $COMPOSE_PROJECT_NAME: see journeys/backend-movement.md, Own stack" >&2; exit 2; }
run=$(openssl rand -hex 4)
password=tour-$(openssl rand -hex 8)
php php bin/console cache:pool:clear cache.rate_limiter >/dev/null
php -e AOS_PASSWORD="$password" php bin/console app:user:create "tour-admin-$run@example.test" "Tour Admin $run" --admin >/dev/null
php -e AOS_PASSWORD="$password" php bin/console app:user:create "tour-player-$run@example.test" "Tour Player $run" >/dev/null
forget() {
  php php bin/console dbal:run-sql -q \
    "DELETE FROM user_account WHERE email IN ('tour-admin-$run@example.test', 'tour-player-$run@example.test')" >/dev/null 2>&1 ||
    echo "could not delete the tour-*-$run@example.test accounts" >&2
}
trap forget EXIT
"${DC[@]}" --profile lab --profile e2e run --rm --no-deps -T -e SHOT -e TOUR_RUN="$run" -e TOUR_PASSWORD="$password" e2e \
  node /app/.claude/skills/ocean-lab-verify/scripts/web-tour.mjs 2> >(grep -vE '^ Container ' >&2)
