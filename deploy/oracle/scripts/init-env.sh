#!/usr/bin/env bash
# Creates deploy/oracle/.env with fresh random secrets. Never overwrites an existing .env.
#   scripts/init-env.sh production   # from .env.example (the default)
#   scripts/init-env.sh staging      # from .env.staging.example
# Afterwards edit the domains, email and provider settings.
# shellcheck source=deploy/oracle/scripts/lib.sh
source "$(dirname "$0")/lib.sh"

case "${1:-production}" in
  production) template="$DEPLOY_DIR/.env.example" ;;
  staging) template="$DEPLOY_DIR/.env.staging.example" ;;
  *)
    echo "Usage: $0 [production|staging]" >&2
    exit 1
    ;;
esac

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
  -e "s/^STAGING_DEMO_PASSWORD=.*/STAGING_DEMO_PASSWORD=Staging-$(openssl rand -hex 8)/" \
  "$template" > "$ENV_FILE"
chmod 600 "$ENV_FILE"
echo "Created $ENV_FILE from $(basename "$template") (mode 600)."
echo "Now set APP_DOMAIN, PATIENT_DOMAIN, ACME_EMAIL and the providers."
