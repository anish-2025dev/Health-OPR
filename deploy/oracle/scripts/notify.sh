#!/usr/bin/env bash
# Sends an alert (Telegram when configured; always logged). Used by healthos-alert@.service when a
# backup, restore drill, health check or staging reset fails.
#   scripts/notify.sh "text"
# shellcheck source=deploy/oracle/scripts/lib.sh
source "$(dirname "$0")/lib.sh"
load_env
notify "$*"
