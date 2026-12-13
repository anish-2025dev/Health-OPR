#!/usr/bin/env bash
# STAGING ONLY: wipes the staging database and fills it with a fresh fictional hospital
# (DEMO_HOSPITAL_CODE; two logins for every role, a month of activity, fictional +91 90000 00xxx
# numbers whose codes are shown on screen). Refuses to run anywhere but DEPLOY_ENV=staging.
#   sudo scripts/reset-staging.sh --yes
# Also run weekly by healthos-staging-reset.timer (installed on staging only).
# shellcheck source=deploy/oracle/scripts/lib.sh
source "$(dirname "$0")/lib.sh"
load_env

if [[ "$DEPLOY_ENV" != staging ]]; then
  echo "Refusing: reset-staging.sh only runs on staging (DEPLOY_ENV=$DEPLOY_ENV)." >&2
  exit 1
fi
[[ "${1:-}" == --yes ]] || { echo "Usage: $0 --yes   (wipes the staging database)" >&2; exit 1; }
[[ -n "${STAGING_DEMO_PASSWORD:-}" ]] || { echo "Set STAGING_DEMO_PASSWORD in .env" >&2; exit 1; }
take_lock

log "reset-staging: recreating the staging database"
compose stop web api
recreate_database
compose up -d db redis
compose run --rm migrate
log "reset-staging: loading the fictional hospital $DEMO_HOSPITAL_CODE"
compose run --rm --no-deps -e DEMO_PASSWORD="$STAGING_DEMO_PASSWORD" --workdir /repo/apps/api api \
  node scripts/seed-sample.js --slug "$DEMO_HOSPITAL_CODE" --allow-deployed > /dev/null
compose up -d
if wait_healthy; then
  notify "staging reset to fresh fictional data ($DEMO_HOSPITAL_CODE)"
else
  notify "staging reset finished but health checks FAIL"
  exit 1
fi
