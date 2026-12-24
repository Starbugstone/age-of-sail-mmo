#!/bin/sh
# Run every PHPUnit test, with ParaTest sharing the test files between workers. Each worker (TEST_TOKEN 1, 2...)
# has its own database next to the usual test one: aos_test1, aos_test2... Arguments go to ParaTest, for
# example --filter Duel. The database user must be allowed to create these databases (make backend-check sees to it).
set -eu
cd "$(dirname "$0")/.."
workers=${PHPUNIT_WORKERS:-4}
export APP_ENV=test
bin/console cache:warmup -q

pids=
for token in $(seq "$workers"); do
	(
		export TEST_TOKEN="$token"
		bin/console doctrine:database:create --if-not-exists -q
		bin/console doctrine:migrations:migrate --no-interaction --allow-no-migration -q
	) &
	pids="$pids $!"
done
for pid in $pids; do
	wait "$pid" || { echo 'A worker database could not be created or migrated.' >&2; exit 1; }
done

# With OPcache, App\Tests\TestKernel reads the compiled game data instead of decoding JSON at every request.
# The file protection would keep out what a worker compiles itself: all of it, on a first run such as CI's.
exec vendor/bin/paratest --processes="$workers" \
	--passthru-php="'-d' 'opcache.enable_cli=1' '-d' 'opcache.file_update_protection=0'" "$@"
