#!/bin/sh
# Every migration applies, rolls back and applies again on the test database, and the entities describe the
# schema that results. PHPUnit builds its databases from the migrations, so it does not notice an entity that
# disagrees with them. CI and `make backend-check` both run this. It starts from a new test database: a local one can
# hold a half-applied migration, or tables of another branch.
set -eu
cd "$(dirname "$0")/.."
export APP_ENV=test

# Without --force the command only names the database. A dbname_suffix in DATABASE_URL replaces the "_test" of
# config/packages/doctrine.yaml, and then this would be another database.
name=$(bin/console doctrine:database:drop --no-ansi | sed -n 's/^Would drop the database \(.*\) for connection named .*/\1/p')
case $name in
	?*_test"${TEST_TOKEN:-}") ;;
	*)
		echo "migrations.sh: '$name' is not a test database. Nothing was dropped." >&2
		exit 1
		;;
esac

bin/console doctrine:database:drop --force --if-exists
bin/console doctrine:database:create
bin/console doctrine:migrations:migrate --no-interaction
bin/console doctrine:migrations:migrate first --no-interaction
bin/console doctrine:migrations:migrate --no-interaction
bin/console doctrine:schema:validate
