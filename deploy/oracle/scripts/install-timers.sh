#!/usr/bin/env bash
# Installs the systemd timers. Run with sudo.
#   every server: daily backup (02:15 IST), monthly restore drill, health check every 15 minutes,
#                 and an alert whenever one of them fails
#   staging only: weekly reset to fresh fictional data (Sunday 04:00 IST)
# shellcheck source=deploy/oracle/scripts/lib.sh
source "$(dirname "$0")/lib.sh"
load_env

for unit in "$DEPLOY_DIR"/systemd/*.service "$DEPLOY_DIR"/systemd/*.timer; do
  sed "s#@DEPLOY_DIR@#$DEPLOY_DIR#g" "$unit" > "/etc/systemd/system/$(basename "$unit")"
done
systemctl daemon-reload
timers=(healthos-backup.timer healthos-restore-drill.timer healthos-health.timer)
if [[ "$DEPLOY_ENV" == staging ]]; then
  timers+=(healthos-staging-reset.timer)
else
  # Never on production, even if the unit file is present.
  systemctl disable --now healthos-staging-reset.timer 2> /dev/null || true
  rm -f /etc/systemd/system/healthos-staging-reset.{service,timer}
  systemctl daemon-reload
fi
systemctl enable --now "${timers[@]}"
systemctl list-timers 'healthos-*'
