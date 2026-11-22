#!/usr/bin/env bash
# Shared helpers for the deployment scripts. Sourced, not run.
set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$DEPLOY_DIR/.env"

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
}

compose() {
  docker compose --project-directory "$DEPLOY_DIR" -f "$DEPLOY_DIR/docker-compose.yml" "$@"
}

# Runs a command inside the db container as the PostgreSQL superuser (local socket, password from
# the container's own environment, so it never appears in a process list on the host).
db_exec() {
  # shellcheck disable=SC2016 # expanded inside the container, on purpose
  compose exec -T db sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" exec "$@"' sh "$@"
}

log() { echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] $*"; }
