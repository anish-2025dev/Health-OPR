#!/usr/bin/env bash
# QA Q4: pgTAP checks of the database the migrations build (apps/api/tests/db/*.sql).
#
# Creates a throwaway database owned by the API role, applies every migration as that role (as a
# deploy does), installs pgTAP in its own schema `tap` (so `public` holds only the application), runs
# the checks with pg_prove, and drops the database. Fictional data only, all rolled back.
#
# Needs a PostgreSQL server with the pgTAP extension, the API role, Node, and pg_prove.
#   ADMIN_URL      superuser URL to the server, reachable from here
#                  (default: postgres://healthos_admin:change-me-dev-only@localhost:5432/postgres)
#   APP_USER, APP_PASSWORD   the API role (default healthos_app / change-me-dev-only)
#   PG_PROVE       pg_prove command (CI runs it inside the PostgreSQL container)
#   PROVE_URL      superuser URL to the test database as PG_PROVE sees it (default: from ADMIN_URL)
#   TESTS_DIR      the .sql files as PG_PROVE sees them (default: apps/api/tests/db)
set -euo pipefail
cd "$(dirname "$0")/../.."
ADMIN_URL="${ADMIN_URL:-postgres://healthos_admin:change-me-dev-only@localhost:5432/postgres}"
APP_USER="${APP_USER:-healthos_app}"
APP_PASSWORD="${APP_PASSWORD:-change-me-dev-only}"
DB=healthos_pgtap_test

url_with() { # url_with URL DBNAME [USER PASSWORD]
  node -e '
    const u = new URL(process.argv[1]);
    u.pathname = "/" + process.argv[2];
    if (process.argv[3]) { u.username = process.argv[3]; u.password = process.argv[4]; }
    console.log(u.toString());' "$@"
}
sql() { # sql URL STATEMENT...  (superuser statements, through the project's own pg driver)
  node --input-type=module -e '
    import pg from "pg";
    const [url, ...statements] = process.argv.slice(1);
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    try { for (const s of statements) await client.query(s); } finally { await client.end(); }' "$@"
}

TEST_ADMIN_URL="$(url_with "$ADMIN_URL" "$DB")"
APP_URL="$(url_with "$ADMIN_URL" "$DB" "$APP_USER" "$APP_PASSWORD")"
PROVE_URL="${PROVE_URL:-$TEST_ADMIN_URL}"
TESTS_DIR="${TESTS_DIR:-apps/api/tests/db}"
read -r -a PG_PROVE_CMD <<< "${PG_PROVE:-pg_prove}"

sql "$ADMIN_URL" "DROP DATABASE IF EXISTS $DB WITH (FORCE)" "CREATE DATABASE $DB OWNER $APP_USER"
trap 'sql "$ADMIN_URL" "DROP DATABASE IF EXISTS $DB WITH (FORCE)" || true' EXIT

echo "db-tests: applying every migration as $APP_USER"
(cd apps/api && DATABASE_URL="$APP_URL" node ../../node_modules/knex/bin/cli.js --knexfile knexfile.js migrate:latest)
sql "$TEST_ADMIN_URL" "CREATE SCHEMA tap" "CREATE EXTENSION pgtap SCHEMA tap"

echo "db-tests: running pgTAP checks"
PGOPTIONS='-c search_path=public,tap' "${PG_PROVE_CMD[@]}" --dbname "$PROVE_URL" --ext .sql --verbose \
  "$TESTS_DIR"
