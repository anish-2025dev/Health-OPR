#!/usr/bin/env bash
# SonarQube analysis (QA Q3). Run from the repository root after the coverage runs (see qa.yml).
#
#   scripts/qa/sonar.sh cloud   SonarQube Cloud (needs SONAR_TOKEN; organization SONAR_ORGANIZATION,
#                               default anish-2025dev)
#   scripts/qa/sonar.sh local   starts a throwaway SonarQube Community Build on this machine, analyses
#                               the code there, writes sonar-report/ (summary.md, issues.json) and
#                               removes the server. Used by CI until SONAR_TOKEN is set.
#
# Report only for now: the quality gate result is shown, not enforced (owner review after two weeks).
# Images are pinned by version and digest; take releases at least two weeks old when updating.
set -euo pipefail
SCANNER_IMAGE="sonarsource/sonar-scanner-cli:12.3.1.4302_8.3.1@sha256:38207bba3d98c8ce6f6c051ea2b9f05a24480da78c9ee5945ceafc3d9de02b88"
SONARQUBE_IMAGE="sonarqube:26.10.0.133078-community@sha256:f95aaa9016dd4e92c7d70691167a6d96dbb5d8acffd61eba1cb4335d364a7840"
PROJECT_KEY="$(sed -n 's/^sonar.projectKey=//p' sonar-project.properties)"
mode="${1:-}"

# Vitest writes lcov paths relative to each workspace; Sonar needs them relative to the repository.
for pair in apps/api:apps/api/coverage/unit/lcov.info apps/web:apps/web/coverage/lcov.info; do
  prefix="${pair%%:*}" file="${pair#*:}"
  [[ -f "$file" ]] && sed -i "s#^SF:\([^/]\)#SF:$prefix/\1#; s#^SF:$prefix/$prefix/#SF:$prefix/#" "$file"
done

# Branch or pull request of this CI run (GitHub Actions variables), for the analysis.
scope=()
if [[ "${GITHUB_EVENT_NAME:-}" == pull_request ]]; then
  pr="$(sed -n 's#^refs/pull/\([0-9]*\)/merge$#\1#p' <<< "${GITHUB_REF:-}")"
  scope=(-Dsonar.pullrequest.key="$pr" -Dsonar.pullrequest.branch="$GITHUB_HEAD_REF" -Dsonar.pullrequest.base="$GITHUB_BASE_REF")
elif [[ -n "${GITHUB_REF_NAME:-}" ]]; then
  scope=(-Dsonar.branch.name="$GITHUB_REF_NAME")
fi

scan() { # scan HOST_URL TOKEN extra-args...
  local host="$1" token="$2"
  shift 2
  # The token reaches the scanner through the environment, never as a command-line value.
  SONAR_TOKEN="$token" docker run --rm --network host -e SONAR_TOKEN -v "$PWD:/usr/src" -w /usr/src \
    "$SCANNER_IMAGE" -Dsonar.host.url="$host" "$@"
}

case "$mode" in
  cloud)
    : "${SONAR_TOKEN:?SONAR_TOKEN is not set}"
    scan https://sonarcloud.io "$SONAR_TOKEN" \
      -Dsonar.organization="${SONAR_ORGANIZATION:-anish-2025dev}" "${scope[@]}"
    ;;
  local)
    url=http://localhost:9000
    # Elasticsearch inside SonarQube needs these kernel settings.
    sudo sysctl -q -w vm.max_map_count=524288 fs.file-max=131072
    docker run -d --name healthos-sonarqube -p 127.0.0.1:9000:9000 "$SONARQUBE_IMAGE" > /dev/null
    trap 'docker rm -f healthos-sonarqube > /dev/null 2>&1 || true' EXIT
    for _ in $(seq 1 90); do
      curl -fs "$url/api/system/status" | grep -q '"status":"UP"' && break
      sleep 5
    done
    curl -fs "$url/api/system/status" | grep -q '"status":"UP"' || {
      docker logs --tail 80 healthos-sonarqube
      echo "SonarQube did not start" >&2
      exit 1
    }
    # Throwaway server on localhost only, deleted at the end of this script: the default admin login
    # is used once to create a token. A user token, not an analysis token: the report below also
    # reads security hotspots, which analysis tokens may not.
    token="$(curl -fs -u admin:admin -X POST "$url/api/user_tokens/generate" \
      --data-urlencode name=ci --data-urlencode type=USER_TOKEN |
      sed -n 's/.*"token":"\([^"]*\)".*/\1/p')"
    [[ -n "$token" ]] || { echo "could not create a SonarQube token" >&2; exit 1; }
    # Community Build analyses one branch only, so no branch or pull request parameters.
    scan "$url" "$token" -Dsonar.qualitygate.wait=true -Dsonar.qualitygate.timeout=600 || true
    mkdir -p sonar-report
    # A fresh throwaway server has no resolved issues, so no status filter is needed. On an HTTP
    # error curl prints SonarQube's message.
    api() {
      local out
      out="$(curl -sS --fail-with-body -u "$token:" "$url/api/$1")" || {
        echo "SonarQube API call failed: ${1%%\?*}: $out" >&2
        return 1
      }
      printf '%s\n' "$out"
    }
    api "qualitygates/project_status?projectKey=$PROJECT_KEY" > sonar-report/quality-gate.json
    api "measures/component?component=$PROJECT_KEY&metricKeys=ncloc,bugs,vulnerabilities,security_hotspots,code_smells,coverage,duplicated_lines_density,reliability_rating,security_rating,sqale_rating" \
      > sonar-report/measures.json
    : > sonar-report/issues.json
    page=1
    while :; do
      api "issues/search?components=$PROJECT_KEY&ps=500&p=$page" > sonar-report/page.json
      cat sonar-report/page.json >> sonar-report/issues.json
      echo >> sonar-report/issues.json
      total="$(node -e "console.log(require('./sonar-report/page.json').paging.total)")"
      ((page * 500 < total && page < 20)) || break
      page=$((page + 1))
    done
    rm -f sonar-report/page.json
    api "hotspots/search?project=$PROJECT_KEY&ps=500" > sonar-report/hotspots.json
    node scripts/qa/sonar-summary.js sonar-report
    ;;
  *)
    echo "usage: scripts/qa/sonar.sh cloud|local" >&2
    exit 2
    ;;
esac
