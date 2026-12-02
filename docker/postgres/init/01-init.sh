#!/bin/sh
# Executado UMA vez, na criação do volume do Postgres (apenas desenvolvimento).
#
# Princípio do menor privilégio:
#   - POSTGRES_USER (dono do schema) → usado SOMENTE pelas migrations (DDL).
#   - APP_DB_USER                      → usado pela aplicação: apenas SELECT/INSERT/UPDATE/DELETE.
# Também cria o banco de testes e2e com as mesmas permissões.
set -eu

: "${APP_DB_USER:?APP_DB_USER não definido}"
: "${APP_DB_PASSWORD:?APP_DB_PASSWORD não definido}"
TEST_DB="${POSTGRES_DB}_test"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v app_user="$APP_DB_USER" -v app_password="$APP_DB_PASSWORD" -v test_db="$TEST_DB" <<'SQL'
CREATE ROLE :"app_user" LOGIN PASSWORD :'app_password' NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE DATABASE :"test_db";
SQL

for DB in "$POSTGRES_DB" "$TEST_DB"; do
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$DB" \
    -v app_user="$APP_DB_USER" -v db="$DB" -v owner="$POSTGRES_USER" <<'SQL'
REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"db" TO :"app_user";
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO :"app_user";
-- Tabelas/sequências criadas futuramente pelas migrations (dono = owner) já nascem com DML para a app.
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"app_user";
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO :"app_user";
SQL
done

echo "init: role '$APP_DB_USER' e banco '$TEST_DB' criados"
