#!/usr/bin/env bash
# DEMO ONLY (branch demo_for_oracle). Creates deploy/oracle/demo/.env from .env.example with fresh
# random secrets and the demo password. Never overwrites an existing .env. The file stays on this
# server (mode 600) and is never committed (.gitignore).
#
#   scripts/init-env.sh [DEMO_DOMAIN] [ACME_EMAIL]
#
# The demo password (12+ characters) is asked for, or read from the DEMO_PASSWORD environment
# variable for an unattended run (never pass it as an argument: it would show in `ps` and history).
set -euo pipefail

DEMO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$DEMO_DIR/.env"

if [[ -f "$ENV_FILE" ]]; then
  echo "$ENV_FILE already exists; not touching it." >&2
  exit 1
fi

password="${DEMO_PASSWORD:-}"
if [[ -z "$password" ]]; then
  if [[ ! -t 0 ]]; then
    echo "Set DEMO_PASSWORD or run this in a terminal to be asked for it." >&2
    exit 1
  fi
  read -rsp 'Password for every demo login (12+ characters): ' password
  echo
  read -rsp 'Same password again: ' again
  echo
  if [[ "$password" != "$again" ]]; then
    echo "The two passwords differ." >&2
    exit 1
  fi
fi
if (( ${#password} < 12 )); then
  echo "The demo password must have at least 12 characters." >&2
  exit 1
fi
# Docker Compose reads .env itself: `$`, quotes, `#`, `\` and spaces would be changed or cut off.
if [[ "$password" =~ [[:space:]\$\'\"\#\\\`] ]]; then
  echo "Use letters, digits and simple symbols such as . - _ @ ! % + = : , in the demo password." >&2
  exit 1
fi

secret() { openssl rand -hex 32; }
umask 077
# Values go to awk through its environment, so they never appear in a process list.
NEW_APP_SECRET_KEY="$(secret)" \
NEW_POSTGRES_PASSWORD="$(secret)" \
NEW_POSTGRES_APP_PASSWORD="$(secret)" \
NEW_DEMO_PASSWORD="$password" \
NEW_DEMO_DOMAIN="${1:-}" \
NEW_ACME_EMAIL="${2:-}" \
  awk -F= '
    function set(key) {
      if ($1 == key && ENVIRON["NEW_" key] != "") { print key "=" ENVIRON["NEW_" key]; return 1 }
      return 0
    }
    set("APP_SECRET_KEY") || set("POSTGRES_PASSWORD") || set("POSTGRES_APP_PASSWORD") ||
      set("DEMO_PASSWORD") || set("DEMO_DOMAIN") || set("ACME_EMAIL") { next }
    { print }
  ' "$DEMO_DIR/.env.example" > "$ENV_FILE"
chmod 600 "$ENV_FILE"
echo "Created $ENV_FILE (mode 600)."
if [[ -z "${1:-}" || -z "${2:-}" ]]; then
  echo "Now set DEMO_DOMAIN and ACME_EMAIL in it."
fi
