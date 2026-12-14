#!/bin/sh
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
    -v billing_password="$BILLING_DATABASE_PASSWORD" \
    -v provider_password="$INFRA_DATABASE_PASSWORD" <<'SQL'
CREATE ROLE billing LOGIN PASSWORD :'billing_password';
CREATE ROLE provider LOGIN PASSWORD :'provider_password';
CREATE DATABASE billing OWNER billing;
CREATE DATABASE provider OWNER provider;
REVOKE CONNECT ON DATABASE billing FROM PUBLIC;
REVOKE CONNECT ON DATABASE provider FROM PUBLIC;
GRANT CONNECT ON DATABASE billing TO billing;
GRANT CONNECT ON DATABASE provider TO provider;
SQL
