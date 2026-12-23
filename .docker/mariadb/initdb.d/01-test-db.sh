#!/bin/sh
# Runs when the db_data volume is first created, and again before PHPUnit (make backend-check), so it
# must stay safe to repeat.
# Creates the PHPUnit schema next to the dev schema. Symfony's test env appends "_test"
# to the database name (doctrine.dbal.dbname_suffix), so this must stay "<name>_test".
# The grant also covers "<name>_test1", "<name>_test2"... of the parallel workers (backend/tests/parallel.sh).
set -eu

mariadb -uroot -p"${MARIADB_ROOT_PASSWORD}" <<SQL
CREATE DATABASE IF NOT EXISTS \`${MARIADB_DATABASE}_test\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
GRANT ALL PRIVILEGES ON \`${MARIADB_DATABASE}\\_test%\`.* TO '${MARIADB_USER}'@'%';
FLUSH PRIVILEGES;
SQL
