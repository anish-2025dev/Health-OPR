#!/usr/bin/env bash
# Read-only smoke test of a deployed environment, from outside (deploy workflows and the monitor).
#   scripts/ops/smoke.sh https://app.example.com https://patient.example.com
# Checks: API readiness, both websites, security headers, that sign-in is enforced, and that the HTTPS
# certificates are valid for more than 14 days. Changes nothing. Exit 1 = a check failed.
# SMOKE_INSECURE_TLS=1 skips certificate checks (local rehearsals with internal certificates only).
set -uo pipefail

app="${1:?app URL}"
patient="${2:?patient URL}"
k=()
[[ "${SMOKE_INSECURE_TLS:-}" == 1 ]] && k=(-k)
failures=0
pass() { echo "ok    $*"; }
fail() {
  echo "FAIL  $*"
  failures=$((failures + 1))
}
status() { curl -s "${k[@]}" --max-time 15 -o /dev/null -w '%{http_code}' "$1"; }

ready="$(curl -fsS "${k[@]}" --max-time 15 "$app/api/v1/health/ready" 2> /dev/null)"
if [[ "$ready" == *'"status":"ok"'* ]]; then pass "API ready (database, Redis, jobs)"; else fail "API readiness: ${ready:-no answer}"; fi

for url in "$app/" "$patient/"; do
  body="$(curl -fsS "${k[@]}" --max-time 15 "$url" 2> /dev/null)"
  if [[ "$body" == *'id="root"'* ]]; then pass "website $url"; else fail "website $url"; fi
done

headers="$(curl -sS "${k[@]}" --max-time 15 -D - -o /dev/null "$app/" 2> /dev/null | tr '[:upper:]' '[:lower:]')"
for header in strict-transport-security content-security-policy x-content-type-options x-frame-options; do
  if grep -q "^$header:" <<< "$headers"; then pass "header $header"; else fail "missing header $header"; fi
done

code="$(status "$app/api/v1/auth/me")"
if [[ "$code" == 401 ]]; then pass "sign-in enforced (/auth/me without a session: 401)"; else fail "/auth/me without a session answered $code"; fi

if [[ "${SMOKE_INSECURE_TLS:-}" != 1 ]]; then
  for url in "$app" "$patient"; do
    host="${url#https://}"
    host="${host%%/*}"
    end="$(echo | openssl s_client -servername "$host" -connect "$host:443" 2> /dev/null |
      openssl x509 -noout -enddate 2> /dev/null | cut -d= -f2)"
    if [[ -z "$end" ]]; then
      fail "no certificate for $host"
    elif (($(date -d "$end" +%s) - $(date +%s) < 14 * 86400)); then
      fail "certificate for $host expires $end"
    else
      pass "certificate for $host valid until $end"
    fi
  done
fi

echo "$failures check(s) failed"
((failures == 0))
