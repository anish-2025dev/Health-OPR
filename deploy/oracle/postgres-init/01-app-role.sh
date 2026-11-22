#!/bin/bash
# Runs once, when the database volume is first created.
# Creates the role the API connects as: NOT a superuser, no BYPASSRLS (row-level security must apply),
# and no CREATEDB (unlike local development, production never creates databases from the app).
set -euo pipefail

psql -v ON_ERROR_STOP=1 \
  -v app_user="$POSTGRES_APP_USER" \
  -v app_password="$POSTGRES_APP_PASSWORD" \
  -v db_name="$POSTGRES_DB" \
  --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-'EOSQL'
	CREATE ROLE :"app_user" LOGIN PASSWORD :'app_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
	ALTER DATABASE :"db_name" OWNER TO :"app_user";
	ALTER SCHEMA public OWNER TO :"app_user";
	REVOKE ALL ON DATABASE :"db_name" FROM PUBLIC;
	GRANT CONNECT ON DATABASE :"db_name" TO :"app_user";
EOSQL
