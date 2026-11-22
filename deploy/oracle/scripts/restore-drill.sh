#!/usr/bin/env bash
# Restore drill: proves the latest backup can actually be restored. Restores it into a scratch
# database next to the live one, compares tables, row-level-security policies and the latest
# migration, then drops the scratch database. The live database is only read.
#   sudo scripts/restore-drill.sh                 # newest local backup
#   sudo scripts/restore-drill.sh /path/file.dump # a specific (decrypted) backup
# Exit code 0 = passed. The result is appended to BACKUP_DIR/restore-drill.log.
# shellcheck source=deploy/oracle/scripts/lib.sh
source "$(dirname "$0")/lib.sh"
load_env

DRILL_DB="healthos_restore_drill"
newest="$(find "$BACKUP_DIR" -maxdepth 1 -name 'healthos-*.dump' -printf '%T@ %p\n' 2>/dev/null | sort -rn | head -n 1 | cut -d' ' -f2- || true)"
file="${1:-$newest}"
if [[ -z "$file" || ! -f "$file" ]]; then
  echo "No backup file found (looked in $BACKUP_DIR)." >&2
  exit 1
fi

psql_admin() {
  db_exec env PGOPTIONS='-c client_min_messages=warning' psql -U "$POSTGRES_USER" -v ON_ERROR_STOP=1 -qAt "$@"
}
drop_drill_db() { psql_admin -d postgres -c "DROP DATABASE IF EXISTS $DRILL_DB" > /dev/null || true; }
finish() {
  local code=$?
  drop_drill_db
  # Any unexpected error (unreadable backup, failed restore) is recorded as a failed drill too.
  if [[ $code -ne 0 && "${status:-}" != FAILED ]]; then
    log "restore drill FAILED: $(basename "$file") could not be restored (exit $code)" |
      tee -a "$BACKUP_DIR/restore-drill.log"
  fi
}
trap finish EXIT

log "restore drill: restoring $(basename "$file") into $DRILL_DB"
drop_drill_db
psql_admin -d postgres -c "CREATE DATABASE $DRILL_DB" > /dev/null
db_exec pg_restore -U "$POSTGRES_USER" -d "$DRILL_DB" --no-owner --exit-on-error < "$file"

# Row counts per table (superuser: row-level security does not hide rows here).
COUNTS_SQL="SELECT table_name || ' ' || (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM public.%I', table_name), false, true, '')))[1]::text
FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1"
POLICIES_SQL="SELECT count(*) FROM pg_policies WHERE schemaname = 'public'"
MIGRATION_SQL="SELECT name FROM knex_migrations ORDER BY id DESC LIMIT 1"

live_counts="$(psql_admin -d "$POSTGRES_DB" -c "$COUNTS_SQL")"
drill_counts="$(psql_admin -d "$DRILL_DB" -c "$COUNTS_SQL")"
live_tables="$(cut -d' ' -f1 <<< "$live_counts")"
drill_tables="$(cut -d' ' -f1 <<< "$drill_counts")"

status=PASSED
problems=()
if [[ "$live_tables" != "$drill_tables" ]]; then
  status=FAILED
  problems+=("tables differ: $(diff <(echo "$live_tables") <(echo "$drill_tables") | grep '^[<>]' | tr '\n' ' ')")
fi
live_policies="$(psql_admin -d "$POSTGRES_DB" -c "$POLICIES_SQL")"
drill_policies="$(psql_admin -d "$DRILL_DB" -c "$POLICIES_SQL")"
if [[ "$live_policies" != "$drill_policies" ]]; then
  status=FAILED
  problems+=("row-level security policies: live $live_policies, restored $drill_policies")
fi
live_migration="$(psql_admin -d "$POSTGRES_DB" -c "$MIGRATION_SQL")"
drill_migration="$(psql_admin -d "$DRILL_DB" -c "$MIGRATION_SQL")"
if [[ "$live_migration" != "$drill_migration" ]]; then
  # A deploy since the backup also explains this; it is reported, not failed.
  problems+=("latest migration: live $live_migration, backup $drill_migration (a deploy since the backup?)")
fi

total_rows="$(awk '{s += $2} END {print s + 0}' <<< "$drill_counts")"
echo "Table                                     live      restored"
join <(echo "$live_counts") <(echo "$drill_counts") | awk '{printf "%-40s %9s %9s\n", $1, $2, $3}'
summary="restore drill $status: $(basename "$file"), $(wc -l <<< "$drill_tables") tables, $total_rows rows, $drill_policies RLS policies"
for p in "${problems[@]}"; do summary+="; $p"; done
log "$summary" | tee -a "$BACKUP_DIR/restore-drill.log"
[[ "$status" == PASSED ]]
