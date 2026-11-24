#!/usr/bin/env bash
# Deploys one exact release (git commit). Run with sudo, on the server or from the deploy workflows:
#   sudo scripts/update.sh                    # newest main (production) or qa (staging)
#   sudo scripts/update.sh --ref v2026.12.01  # a release tag (production deploys use tags)
#   sudo scripts/update.sh --ref 1a2b3c4      # any commit
# Steps: backup first, check out the commit, build images tagged with it, start (the migrate service
# applies new migrations before the API starts), then wait until both sites are healthy through
# HTTPS. If they never become healthy it rolls back automatically, unless the release changed the
# database migrations (then it alerts and leaves the decision to a person: see rollback.sh).
# shellcheck source=deploy/oracle/scripts/lib.sh
source "$(dirname "$0")/lib.sh"
run_detached "$0" "$@"
load_env
take_lock

ref=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --ref) ref="$2"; shift 2 ;;
    *) echo "Unknown option $1" >&2; exit 1 ;;
  esac
done
default_branch=main
[[ "$DEPLOY_ENV" == staging ]] && default_branch=qa
ref="${ref:-origin/$default_branch}"

repo_git fetch --quiet --tags origin
commit="$(repo_git rev-parse --verify --quiet "$ref^{commit}")" || {
  echo "Unknown release: $ref" >&2
  exit 1
}
if [[ "$DEPLOY_ENV" == production ]] && ! repo_git merge-base --is-ancestor "$commit" origin/main; then
  echo "Refusing: $ref is not on main. Production only runs released main commits." >&2
  exit 1
fi
previous="$(current_release)"
short="${commit:0:12}"
if [[ "$previous" == "$commit" ]]; then
  log "update: $short is already running; nothing to do"
  exit 0
fi

log "update: deploying $ref ($short) to $DEPLOY_ENV; running now: ${previous:0:12}"
"$DEPLOY_DIR/scripts/backup.sh"
backup_file="$(find "$BACKUP_DIR" -maxdepth 1 -name 'healthos-*.dump' -printf '%T@ %p\n' | sort -rn | head -n 1 | cut -d' ' -f2-)"

repo_git checkout --quiet --detach "$commit"
export IMAGE_TAG="$commit"
compose build
web_volumes_owner
if compose up -d --remove-orphans && wait_healthy; then
  echo "$commit" > "$STATE_DIR/current-release"
  record_release "$commit ok $ref $backup_file"
  # Keep the images of the last KEEP_RELEASES releases for rollback; remove older ones.
  keep="$(awk '$3 == "ok" {print $2}' "$STATE_DIR/releases.log" | tail -n "${KEEP_RELEASES:-5}")"
  for image in $(docker image ls --format '{{.Repository}}:{{.Tag}}' | grep -E '^healthos-(api|web):[0-9a-f]{40}$' || true); do
    grep -qx "${image##*:}" <<< "$keep" || docker image rm "$image" > /dev/null 2>&1 || true
  done
  docker image prune -f > /dev/null
  compose ps
  notify "deployed $ref ($short); healthy"
  exit 0
fi

record_release "$commit failed $ref $backup_file"
compose logs --no-color --tail 80 api migrate || true
if [[ "$previous" != latest ]] && ! migrations_differ "$previous" "$commit"; then
  notify "deploy of $ref ($short) FAILED health checks; rolling back to ${previous:0:12}"
  "$DEPLOY_DIR/scripts/rollback.sh" --to "$previous"
else
  notify "deploy of $ref ($short) FAILED and changed the database; NOT rolled back automatically. Decide: fix forward, or scripts/rollback.sh --with-database-restore (pre-deploy backup: $(basename "$backup_file"))"
fi
exit 1
