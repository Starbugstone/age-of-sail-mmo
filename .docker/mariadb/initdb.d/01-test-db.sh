#!/bin/sh
# Runs once, when the db_data volume is first created.
# Creates the PHPUnit schema next to the dev schema. Symfony's test env appends "_test"
# to the database name (doctrine.dbal.dbname_suffix), so this must stay "<name>_test".
set -eu

mariadb -uroot -p"${MARIADB_ROOT_PASSWORD}" <<SQL
CREATE DATABASE IF NOT EXISTS \`${MARIADB_DATABASE}_test\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
GRANT ALL PRIVILEGES ON \`${MARIADB_DATABASE}_test\`.* TO '${MARIADB_USER}'@'%';
FLUSH PRIVILEGES;
SQL
