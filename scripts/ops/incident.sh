#!/usr/bin/env bash
# Opens, updates or closes the monitor's GitHub issue for one environment, and sends Telegram alerts
# on changes. Used by .github/workflows/monitor.yml (needs GH_TOKEN, ENVIRONMENT, OUTCOME, RUN_URL).
set -euo pipefail

title="[monitor] $ENVIRONMENT is failing"
gh label create incident --color B60205 --description "Monitor: an environment is failing" 2> /dev/null || true
open="$(gh issue list --label incident --state open --search "in:title \"$title\"" --json number --jq '.[0].number // empty')"
details="$(grep FAIL smoke.txt 2> /dev/null | head -n 20 || true)"
fence='```'


telegram() {
  [[ -n "${TELEGRAM_BOT_TOKEN:-}" && -n "${TELEGRAM_CHAT_ID:-}" ]] || return 0
  printf 'url = "https://api.telegram.org/bot%s/sendMessage"\n' "$TELEGRAM_BOT_TOKEN" |
    curl -fsS --max-time 15 -o /dev/null -K - \
      --form-string "chat_id=$TELEGRAM_CHAT_ID" --form-string "text=[$ENVIRONMENT] $1" ||
    echo "Telegram message could not be sent"
}

if [[ "$OUTCOME" == failure ]]; then
  if [[ -z "$open" ]]; then
    gh issue create --label incident --title "$title" \
      --body "$(printf 'The uptime monitor found problems:\n\n%s\n%s\n%s\n\nRun: %s\n\nThis issue closes itself when every check passes again (posted by the Monitor workflow).' "$fence" "$details" "$fence" "$RUN_URL")"
    telegram "DOWN: $(tr '\n' ';' <<< "$details") $RUN_URL"
  else
    # Already reported: no comment every 30 minutes; the failing run shows it is still down.
    echo "Still failing; incident #$open is open."
  fi
elif [[ -n "$open" ]]; then
  gh issue close "$open" --comment "Recovered: every check passes again ($RUN_URL)."
  telegram "all clear: every check passes again"
fi
