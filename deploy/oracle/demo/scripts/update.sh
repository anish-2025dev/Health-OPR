#!/usr/bin/env bash
# DEMO ONLY (branch demo_for_oracle). Deploys the latest demo_for_oracle: pull, rebuild, migrate (the
# migrate service runs before the API starts) and restart. No backup: the demo holds only fictional
# data and is wiped and seeded again every night. Run with sudo from anywhere.
#   update.sh                  the latest demo_for_oracle
#   update.sh --ref <commit>   exactly that commit of demo_for_oracle (the automatic deploy passes the
#                              commit its CI run checked, never a newer one; section 9 of
#                              docs/deployment/demo-for-oracle.md)
set -euo pipefail

ref=""
if [[ "${1:-}" == --ref ]]; then
  ref="${2:-}"
  [[ "$ref" =~ ^[0-9a-f]{7,40}$ ]] || {
    echo "update: --ref needs a commit id" >&2
    exit 1
  }
elif [[ -n "${1:-}" ]]; then
  echo "usage: update.sh [--ref <commit>]" >&2
  exit 1
fi

DEMO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
repo="$(cd "$DEMO_DIR/../../.." && pwd)"
compose() { docker compose --project-directory "$DEMO_DIR" -f "$DEMO_DIR/docker-compose.yml" "$@"; }

# Git runs as the user who owns the checkout (git refuses a repository owned by someone else).
as_owner() { sudo -u "$(stat -c %U "$repo")" "$@"; }
as_owner git -C "$repo" fetch origin demo_for_oracle
if [[ -n "$ref" ]]; then
  as_owner git -C "$repo" merge-base --is-ancestor "$ref" FETCH_HEAD || {
    echo "update: $ref is not on demo_for_oracle" >&2
    exit 1
  }
  as_owner git -C "$repo" merge --ff-only "$ref"
else
  as_owner git -C "$repo" merge --ff-only FETCH_HEAD
fi
compose build
compose up -d --remove-orphans
compose ps
docker image prune -f > /dev/null
domain="$(sed -n 's/^DEMO_DOMAIN=//p' "$DEMO_DIR/.env")"
echo "update: done; check https://$domain/api/v1/health"
