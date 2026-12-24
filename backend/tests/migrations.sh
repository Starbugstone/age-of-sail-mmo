#!/bin/sh
# Every migration applies, rolls back and applies again on the test database, and the entities describe the
# schema that results. PHPUnit builds its databases from the migrations, so it does not notice an entity that
# disagrees with them. CI and `make backend-check` both run this. It empties the test database.
set -eu
cd "$(dirname "$0")/.."
export APP_ENV=test
bin/console doctrine:migrations:migrate --no-interaction --allow-no-migration
bin/console doctrine:migrations:migrate first --no-interaction
bin/console doctrine:migrations:migrate --no-interaction
bin/console doctrine:schema:validate
