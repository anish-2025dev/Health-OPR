#!/usr/bin/env bash
# Installs the systemd timers: daily backup (02:15 IST) and a monthly restore drill. Run with sudo.
# shellcheck source=deploy/oracle/scripts/lib.sh
source "$(dirname "$0")/lib.sh"

for unit in "$DEPLOY_DIR"/systemd/*.{service,timer}; do
  sed "s#@DEPLOY_DIR@#$DEPLOY_DIR#g" "$unit" > "/etc/systemd/system/$(basename "$unit")"
done
systemctl daemon-reload
systemctl enable --now healthos-backup.timer healthos-restore-drill.timer
systemctl list-timers 'healthos-*'
