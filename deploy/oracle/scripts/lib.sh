#!/usr/bin/env bash
# Shared helpers for the deployment scripts. Sourced, not run.
set -euo pipefail

# HEALTHOS_DEPLOY_DIR is set when a script re-runs itself from a temporary copy (run_detached).
DEPLOY_DIR="${HEALTHOS_DEPLOY_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
ENV_FILE="$DEPLOY_DIR/.env"
# Release history and the running release (git commit). Lives on the server only (git-ignored).
STATE_DIR="$DEPLOY_DIR/state"

load_env() {
  if [[ ! -f "$ENV_FILE" ]]; then
    echo "Missing $ENV_FILE. Run scripts/init-env.sh first." >&2
    exit 1
  fi
  set -a
  # shellcheck disable=SC1090
  . "$ENV_FILE"
  set +a
  POSTGRES_USER="${POSTGRES_USER:-healthos_admin}"
  POSTGRES_DB="${POSTGRES_DB:-healthos}"
  BACKUP_DIR="${BACKUP_DIR:-/var/backups/healthos}"
  DEPLOY_ENV="${DEPLOY_ENV:-production}"
  check_policy
}

# The settings must fit the environment, so staging can never message real people and production can
# never run the fictional demo mode. Stops every script (and so every deploy) when they do not.
check_policy() {
  local problems=()
  case "$DEPLOY_ENV" in
    production)
      [[ "${APP_ENV:-production}" == production ]] || problems+=("APP_ENV must be production")
      [[ "${SMS_DEMO_CODES:-false}" != true ]] || problems+=("SMS_DEMO_CODES must be off in production")
      [[ "${DEMO_ALL_CODES:-false}" != true ]] || problems+=("DEMO_ALL_CODES must be off in production")
      [[ "${DEMO_RESET_DAILY:-false}" != true ]] || problems+=("DEMO_RESET_DAILY must be off in production")
      [[ "${DEMO_SERVE_WEB:-false}" != true ]] || problems+=("DEMO_SERVE_WEB must be off in production")
      [[ "${SMS_PROVIDER:-}" != console ]] || problems+=("SMS_PROVIDER must not be console in production")
      [[ "${STORAGE_PROVIDER:-}" != local ]] || problems+=("STORAGE_PROVIDER must not be local in production")
      [[ -z "${DEMO_HOSPITAL_CODE:-}" ]] || problems+=("DEMO_HOSPITAL_CODE must be empty in production")
      [[ -z "${VITE_ENV_LABEL:-}" ]] || problems+=("VITE_ENV_LABEL must be empty in production")
      ;;
    staging)
      [[ "${APP_ENV:-}" == staging ]] || problems+=("APP_ENV must be staging")
      [[ "${SMS_DEMO_CODES:-}" == true ]] || problems+=("SMS_DEMO_CODES must be true on staging")
      [[ "${DEMO_ALL_CODES:-false}" != true ]] || problems+=("DEMO_ALL_CODES must be off on staging")
      [[ "${DEMO_RESET_DAILY:-false}" != true ]] || problems+=("DEMO_RESET_DAILY must be off on staging")
      [[ "${DEMO_SERVE_WEB:-false}" != true ]] || problems+=("DEMO_SERVE_WEB must be off on staging")
      [[ "${SMS_PROVIDER:-}" != console ]] || problems+=("SMS_PROVIDER must not be console on staging")
      [[ "${STORAGE_PROVIDER:-}" != local ]] || problems+=("STORAGE_PROVIDER must not be local on staging")
      [[ -n "${DEMO_HOSPITAL_CODE:-}" ]] || problems+=("DEMO_HOSPITAL_CODE must name the staging hospital")
      [[ -z "${MSG91_AUTH_KEY:-}" ]] || problems+=("MSG91_AUTH_KEY must be empty on staging (no real SMS)")
      [[ -z "${WHATSAPP_PROVIDER:-}" ]] || problems+=("WHATSAPP_PROVIDER must be empty on staging (no real WhatsApp)")
      [[ -n "${VITE_ENV_LABEL:-}" ]] || problems+=("VITE_ENV_LABEL must be set on staging (the STAGING banner)")
      ;;
    *) problems+=("DEPLOY_ENV must be production or staging, not '$DEPLOY_ENV'") ;;
  esac
  if ((${#problems[@]})); then
    printf 'Settings in %s do not fit DEPLOY_ENV=%s:\n' "$ENV_FILE" "$DEPLOY_ENV" >&2
    printf '  - %s\n' "${problems[@]}" >&2
    exit 1
  fi
}

# The release (git commit) currently deployed, or "latest" before the first versioned deploy.
current_release() { cat "$STATE_DIR/current-release" 2>/dev/null || echo latest; }

compose() {
  IMAGE_TAG="${IMAGE_TAG:-$(current_release)}" \
    docker compose --project-directory "$DEPLOY_DIR" -f "$DEPLOY_DIR/docker-compose.yml" "$@"
}

# The web image runs Caddy as uid/gid 10001 (web.Dockerfile). Before a start, hand the certificate
# volumes back to that user, in case an older image that ran as root wrote to them (a rollback, or a
# server first set up before QA Q3). Harmless for an image that still runs as root.
web_volumes_owner() {
  compose run --rm --no-deps --user 0 --entrypoint chown web -R 10001:10001 /data /config
}

# Runs a command inside the db container as the PostgreSQL superuser (local socket, password from
# the container's own environment, so it never appears in a process list on the host).
db_exec() {
  # shellcheck disable=SC2016 # expanded inside the container, on purpose
  compose exec -T db sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" exec "$@"' sh "$@"
}

log() { echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] $*"; }

# Sends an alert to Telegram when TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set; always logs it.
# Messages describe the system only (never patient, employee or secret data).
notify() {
  local text="[${DEPLOY_ENV:-production}] $*"
  log "ALERT: $text"
  if [[ -n "${TELEGRAM_BOT_TOKEN:-}" && -n "${TELEGRAM_CHAT_ID:-}" ]]; then
    # The URL (with the bot token) goes in through stdin, so it never shows in the process list.
    printf 'url = "https://api.telegram.org/bot%s/sendMessage"\n' "$TELEGRAM_BOT_TOKEN" |
      curl -fsS --max-time 15 -o /dev/null -K - \
        --form-string "chat_id=${TELEGRAM_CHAT_ID}" --form-string "text=${text}" ||
      log "notify: Telegram message could not be sent"
  fi
}

# Deploy scripts switch the checkout to another commit while running. Bash reads scripts as it goes,
# so they first re-run themselves from a temporary copy of scripts/ that the checkout cannot change.
run_detached() {
  local script="$1"
  shift
  if [[ -z "${HEALTHOS_DEPLOY_DIR:-}" ]]; then
    HEALTHOS_DEPLOY_DIR="$DEPLOY_DIR"
    export HEALTHOS_DEPLOY_DIR
    local tmp
    tmp="$(mktemp -d)"
    cp -r "$DEPLOY_DIR/scripts" "$tmp/"
    exec bash "$tmp/scripts/$(basename "$script")" "$@"
  fi
}

# The git checkout this kit belongs to, and git run as the user who owns it (git refuses a
# repository owned by someone else).
REPO_DIR="$(cd "$DEPLOY_DIR/../.." && pwd)"
repo_git() { sudo -u "$(stat -c %U "$REPO_DIR")" git -C "$REPO_DIR" "$@"; }

# Only one deploy, rollback, restore or reset at a time.
# A script called by one that holds the lock (update -> rollback -> restore) inherits it.
take_lock() {
  [[ -n "${HEALTHOS_LOCK_HELD:-}" ]] && return 0
  mkdir -p "$STATE_DIR"
  exec 9> "$STATE_DIR/deploy.lock"
  flock -n 9 || {
    echo "Another deploy, rollback, restore or reset is running." >&2
    exit 1
  }
  export HEALTHOS_LOCK_HELD=1
}

# Readiness through Caddy, exactly as users reach it (HTTPS, both domains).
# CHECK_INSECURE_TLS=1 only for local rehearsals with Caddy's internal certificates.
health_ok() {
  local k=()
  [[ "${CHECK_INSECURE_TLS:-}" == 1 ]] && k=(-k)
  curl -fsS "${k[@]}" --max-time 10 --resolve "$APP_DOMAIN:443:127.0.0.1" \
    "https://$APP_DOMAIN/api/v1/health/ready" > /dev/null &&
    curl -fsS "${k[@]}" --max-time 10 --resolve "$PATIENT_DOMAIN:443:127.0.0.1" \
      -o /dev/null "https://$PATIENT_DOMAIN/"
}

wait_healthy() {
  for _ in $(seq 1 30); do
    health_ok && return 0
    sleep 5
  done
  return 1
}

# Release log: "<UTC time> <commit> <result> <ref> <pre-deploy backup file>", newest last.
record_release() { echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) $*" >> "$STATE_DIR/releases.log"; }

# Whether the database migrations differ between two commits (then a code-only rollback is unsafe).
migrations_differ() {
  [[ -n "$(repo_git diff --name-only "$1" "$2" -- apps/api/src/db/migrations)" ]]
}

# Drops and recreates the live database, empty, owned by the API role (restore and staging reset).
recreate_database() {
  psql_admin() { db_exec psql -U "$POSTGRES_USER" -v ON_ERROR_STOP=1 -qAt "$@"; }
  psql_admin -d postgres -c "DROP DATABASE IF EXISTS \"$POSTGRES_DB\" WITH (FORCE)" > /dev/null
  psql_admin -d postgres -c "CREATE DATABASE \"$POSTGRES_DB\" OWNER \"${POSTGRES_APP_USER:-healthos_app}\"" > /dev/null
  psql_admin -d "$POSTGRES_DB" -c "ALTER SCHEMA public OWNER TO \"${POSTGRES_APP_USER:-healthos_app}\"" > /dev/null
  psql_admin -d postgres -c "REVOKE ALL ON DATABASE \"$POSTGRES_DB\" FROM PUBLIC" > /dev/null
  psql_admin -d postgres -c "GRANT CONNECT ON DATABASE \"$POSTGRES_DB\" TO \"${POSTGRES_APP_USER:-healthos_app}\"" > /dev/null
}
