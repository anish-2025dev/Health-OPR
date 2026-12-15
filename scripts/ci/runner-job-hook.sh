#!/usr/bin/env bash
# Job hook for the owner's self-hosted CI runner (docs/ci/self-hosted-runner.md). GitHub's own runners
# start every job on a fresh machine; a self-hosted one does not, so this runs before and after every
# job (ACTIONS_RUNNER_HOOK_JOB_STARTED / _COMPLETED in the runner's .env) and removes what CI jobs leave
# behind:
#   - Compose stacks started from the runner's work folder (containers, volumes, networks), so the next
#     job gets an empty database and free ports. Stacks started anywhere else (your own development
#     copy) are left alone.
#   - The throwaway containers the QA scripts start by name (pgTAP, SonarQube).
#   - Files that `sudo` steps left owned by root (database certificates, backups, release state), so
#     the next checkout can replace them.
#
# Copy it OUTSIDE the runner folder and the work folder (GitHub's rule: a branch must not be able to
# change the hook that runs on your machine), then point both hook variables at the copy.
set -uo pipefail

# The work folder: two levels above this job's checkout (<runner>/_work/<repo>/<repo>), or the default.
work="${GITHUB_WORKSPACE:-}"
work="${work%/*/*}"
[[ -n "$work" && -d "$work" ]] || work="${RUNNER_WORK_DIR:-$HOME/actions-runner/_work}"
[[ -d "$work" ]] || exit 0

docker ps -a --filter label=com.docker.compose.project \
  --format '{{.Label "com.docker.compose.project"}}|{{.Label "com.docker.compose.project.working_dir"}}' |
  while IFS='|' read -r project dir; do
    [[ "$dir/" == "$work/"* ]] && echo "$project"
  done | sort -u | while read -r project; do
  echo "runner hook: removing the CI stack '$project'"
  docker compose -p "$project" down --volumes --remove-orphans --timeout 5 > /dev/null 2>&1
  docker volume ls -q --filter "label=com.docker.compose.project=$project" | xargs -r docker volume rm > /dev/null
done

docker rm -f healthos-pgtap healthos-sonarqube > /dev/null 2>&1 || true

sudo -n chown -R "$(id -u):$(id -g)" "$work" || echo "runner hook: could not take back $work (sudo)" >&2
exit 0
