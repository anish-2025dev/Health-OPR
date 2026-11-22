#!/usr/bin/env bash
# Deploys the latest `main`: backup first, then pull, rebuild, migrate (the migrate service runs
# before the API starts) and restart. Run with sudo from anywhere.
# shellcheck source=deploy/oracle/scripts/lib.sh
source "$(dirname "$0")/lib.sh"
load_env

"$DEPLOY_DIR/scripts/backup.sh"
repo="$(cd "$DEPLOY_DIR/../.." && pwd)"
# Pull as the user who owns the checkout (git refuses a repository owned by someone else).
sudo -u "$(stat -c %U "$repo")" git -C "$repo" pull --ff-only origin main
compose build
compose up -d --remove-orphans
compose ps
docker image prune -f > /dev/null
log "update: done; check https://$APP_DOMAIN/api/v1/health/ready"
