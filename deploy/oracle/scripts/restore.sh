#!/usr/bin/env bash
# DISASTER RECOVERY: replaces the LIVE database with a backup. Everything written after that backup is
# lost, so production restores need the owner's decision. Run with sudo:
#   sudo scripts/restore.sh --yes-replace-live-database /var/backups/healthos/healthos-<time>.dump
# A safety backup of the current database is taken first, so the restore itself can be undone.
# Backups from the off-server bucket must be decrypted on your own computer first (see the guide).
# shellcheck source=deploy/oracle/scripts/lib.sh
source "$(dirname "$0")/lib.sh"
load_env
take_lock

if [[ "${1:-}" != --yes-replace-live-database || -z "${2:-}" ]]; then
  echo "Usage: $0 --yes-replace-live-database <backup.dump>" >&2
  exit 1
fi
file="$2"
[[ -f "$file" ]] || { echo "No such file: $file" >&2; exit 1; }
db_exec pg_restore --list < "$file" > /dev/null || { echo "Not a readable backup: $file" >&2; exit 1; }

log "restore: safety backup of the current database first"
"$DEPLOY_DIR/scripts/backup.sh"
log "restore: stopping the API and websites"
compose stop web api
recreate_database
log "restore: restoring $(basename "$file")"
db_exec pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --exit-on-error < "$file"
# rollback.sh starts the older release itself (starting the current one would migrate again).
if [[ -n "${HEALTHOS_RESTORE_NO_START:-}" ]]; then
  log "restore: done; the caller starts the release"
  exit 0
fi
compose up -d
if wait_healthy; then
  notify "database restored from $(basename "$file"); healthy"
else
  notify "database restored from $(basename "$file") but health checks FAIL"
  exit 1
fi
