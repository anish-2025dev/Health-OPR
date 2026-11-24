#!/usr/bin/env bash
# Server health check (every 15 minutes, healthos-health.timer). Checks, from this server:
#   - both sites answer through HTTPS (readiness: database, Redis, background jobs)
#   - every container is running and healthy
#   - HTTPS certificates are valid for more than ALERT_CERT_MIN_DAYS (default 14) more days
#   - free disk space (ALERT_MIN_FREE_DISK_PERCENT, default 15)
#   - the newest backup is recent (ALERT_BACKUP_MAX_AGE_HOURS, default 26) and the last restore
#     drill passed
# Alerts only when the state changes (problem found / all clear again), so a long outage sends two
# messages, not one every 15 minutes. Writes the result to state/health.txt. Exit 1 = problems.
# shellcheck source=deploy/oracle/scripts/lib.sh
source "$(dirname "$0")/lib.sh"
load_env
mkdir -p "$STATE_DIR"

problems=()
health_ok || problems+=("site not answering through HTTPS (readiness check failed)")

for service in db redis api web; do
  state="$(docker inspect --format '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' \
    "$(compose ps -q "$service" 2>/dev/null)" 2>/dev/null || echo missing)"
  [[ "$state" =~ ^running( healthy)?\ ?$ ]] || problems+=("container $service is ${state:-missing}")
done

for domain in "$APP_DOMAIN" "$PATIENT_DOMAIN"; do
  end="$(echo | openssl s_client -servername "$domain" -connect 127.0.0.1:443 2>/dev/null |
    openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2 || true)"
  if [[ -z "$end" ]]; then
    problems+=("no HTTPS certificate for $domain")
  elif (($(date -d "$end" +%s) - $(date +%s) < ${ALERT_CERT_MIN_DAYS:-14} * 86400)); then
    problems+=("HTTPS certificate for $domain expires $end")
  fi
done

free="$(df --output=pcent / | tail -n 1 | tr -dc '0-9')"
((100 - free >= ${ALERT_MIN_FREE_DISK_PERCENT:-15})) || problems+=("only $((100 - free))% disk free")

newest="$(find "$BACKUP_DIR" -maxdepth 1 -name 'healthos-*.dump' -printf '%T@\n' 2>/dev/null | sort -rn | head -n 1)"
if [[ -z "$newest" ]]; then
  problems+=("no backup found in $BACKUP_DIR")
elif (($(date +%s) - ${newest%.*} > ${ALERT_BACKUP_MAX_AGE_HOURS:-26} * 3600)); then
  problems+=("newest backup is older than ${ALERT_BACKUP_MAX_AGE_HOURS:-26} hours")
fi
last_drill="$(tail -n 1 "$BACKUP_DIR/restore-drill.log" 2>/dev/null || true)"
[[ "$last_drill" != *FAILED* ]] || problems+=("last restore drill FAILED")

previous="$(head -n 1 "$STATE_DIR/health.txt" 2>/dev/null || echo ok)"
{
  if ((${#problems[@]})); then echo problems; else echo ok; fi
  date -u +%Y-%m-%dT%H:%M:%SZ
  printf '%s\n' "${problems[@]}"
} > "$STATE_DIR/health.txt"

if ((${#problems[@]})); then
  log "health: ${#problems[@]} problem(s)"
  printf '  - %s\n' "${problems[@]}"
  [[ "$previous" == problems ]] || notify "PROBLEM on $APP_DOMAIN: $(printf '%s; ' "${problems[@]}")"
  exit 1
fi
log "health: all checks passed"
[[ "$previous" == ok ]] || notify "all clear on $APP_DOMAIN: every health check passes again"
