#!/usr/bin/env bash
# Sends one Telegram message when TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set (deploy workflows).
#   scripts/ops/telegram.sh "text"
# The bot token goes to curl through stdin, never on the command line.
set -euo pipefail
if [[ -z "${TELEGRAM_BOT_TOKEN:-}" || -z "${TELEGRAM_CHAT_ID:-}" ]]; then
  echo "Telegram not configured; message: $*"
  exit 0
fi
printf 'url = "https://api.telegram.org/bot%s/sendMessage"\n' "$TELEGRAM_BOT_TOKEN" |
  curl -fsS --max-time 15 -o /dev/null -K - \
    --form-string "chat_id=$TELEGRAM_CHAT_ID" --form-string "text=$*" ||
  echo "Telegram message could not be sent"
