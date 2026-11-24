#!/usr/bin/env bash
# Goes back to an earlier release. Run with sudo.
#   sudo scripts/rollback.sh                          # the release before the current one
#   sudo scripts/rollback.sh --to <commit>            # a specific earlier release
#   sudo scripts/rollback.sh --with-database-restore  # also restore the backup taken just before the
#                                                     # current release was deployed
# Code-only rollback is safe only when the two releases have the same database migrations; otherwise
# it refuses unless --with-database-restore is given. Restoring the database loses every change made
# since that backup, so it needs the owner's decision (see docs/operations/runbook.md).
# shellcheck source=deploy/oracle/scripts/lib.sh
source "$(dirname "$0")/lib.sh"
run_detached "$0" "$@"
load_env
take_lock

target=""
with_restore=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    --to) target="$2"; shift 2 ;;
    --with-database-restore) with_restore=true; shift ;;
    *) echo "Unknown option $1" >&2; exit 1 ;;
  esac
done

current="$(current_release)"
if [[ -z "$target" ]]; then
  target="$(awk -v cur="$current" '$3 == "ok" && $2 != cur {print $2}' "$STATE_DIR/releases.log" 2>/dev/null | tail -n 1)"
fi
if [[ -z "$target" ]]; then
  echo "No earlier release to roll back to (see $STATE_DIR/releases.log)." >&2
  exit 1
fi
target="$(repo_git rev-parse --verify --quiet "$target^{commit}")" || {
  echo "Unknown release: $target" >&2
  exit 1
}

if [[ "$current" != latest ]] && migrations_differ "$target" "$current"; then
  if [[ "$with_restore" != true ]]; then
    echo "The database migrations differ between ${current:0:12} (running) and ${target:0:12}." >&2
    echo "Old code cannot run on the newer database. Either fix forward, or run again with" >&2
    echo "--with-database-restore to restore the backup taken before ${current:0:12} was deployed" >&2
    echo "(every change made since then is lost)." >&2
    exit 1
  fi
  backup_file="$(awk -v cur="$current" '$2 == cur {print $5}' "$STATE_DIR/releases.log" | tail -n 1)"
  if [[ -z "$backup_file" || ! -f "$backup_file" ]]; then
    echo "The pre-deploy backup of ${current:0:12} was not found; restore one by hand (scripts/restore.sh)." >&2
    exit 1
  fi
  HEALTHOS_RESTORE_NO_START=1 "$DEPLOY_DIR/scripts/restore.sh" --yes-replace-live-database "$backup_file"
fi

log "rollback: ${current:0:12} -> ${target:0:12} on $DEPLOY_ENV"
repo_git checkout --quiet --detach "$target"
export IMAGE_TAG="$target"
docker image inspect "healthos-api:$target" "healthos-web:$target" > /dev/null 2>&1 || compose build
web_volumes_owner
if compose up -d --remove-orphans && wait_healthy; then
  echo "$target" > "$STATE_DIR/current-release"
  record_release "$target ok rollback-from-${current:0:12} -"
  notify "rolled back to ${target:0:12}; healthy"
  exit 0
fi
record_release "$target failed rollback-from-${current:0:12} -"
notify "ROLLBACK to ${target:0:12} FAILED health checks; needs a person now"
exit 1
