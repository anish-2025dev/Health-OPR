#!/usr/bin/env bash
# DEMO ONLY (branch demo_for_oracle). Deploys the latest demo_for_oracle: pull, rebuild, migrate (the
# migrate service runs before the API starts) and restart. No backup: the demo holds only fictional
# data and is wiped and seeded again every night. Run with sudo from anywhere.
set -euo pipefail

DEMO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
repo="$(cd "$DEMO_DIR/../../.." && pwd)"
compose() { docker compose --project-directory "$DEMO_DIR" -f "$DEMO_DIR/docker-compose.yml" "$@"; }

# Pull as the user who owns the checkout (git refuses a repository owned by someone else).
sudo -u "$(stat -c %U "$repo")" git -C "$repo" pull --ff-only origin demo_for_oracle
compose build
compose up -d --remove-orphans
compose ps
docker image prune -f > /dev/null
domain="$(sed -n 's/^DEMO_DOMAIN=//p' "$DEMO_DIR/.env")"
echo "update: done; check https://$domain/api/v1/health"
