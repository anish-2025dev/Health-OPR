#!/usr/bin/env bash
# Creates deploy/oracle/.env from .env.example with fresh random secrets. Never overwrites an
# existing .env. Afterwards edit the domains, email and provider settings.
# shellcheck source=deploy/oracle/scripts/lib.sh
source "$(dirname "$0")/lib.sh"

if [[ -f "$ENV_FILE" ]]; then
  echo "$ENV_FILE already exists; not touching it." >&2
  exit 1
fi

umask 077
secret() { openssl rand -hex 32; }
sed \
  -e "s/^APP_SECRET_KEY=.*/APP_SECRET_KEY=$(secret)/" \
  -e "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(secret)/" \
  -e "s/^POSTGRES_APP_PASSWORD=.*/POSTGRES_APP_PASSWORD=$(secret)/" \
  -e "s/^WHATSAPP_VERIFY_TOKEN=.*/WHATSAPP_VERIFY_TOKEN=$(secret)/" \
  "$DEPLOY_DIR/.env.example" > "$ENV_FILE"
chmod 600 "$ENV_FILE"
echo "Created $ENV_FILE (mode 600). Now set APP_DOMAIN, PATIENT_DOMAIN, ACME_EMAIL and the providers."
