#!/usr/bin/env bash
# Runs the examples in .semgrep/healthos.js against .semgrep/healthos.yml (QA Q3): every `ruleid:`
# line must be reported and no `ok:` line may be. Semgrep skips dot-directories when it looks for test
# files, so the pair is copied to a temporary folder first. Uses SEMGREP (a command) when set, else the
# pinned Semgrep image that CI uses.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/rules"
cp "$root/.semgrep/healthos.yml" "$root/.semgrep/healthos.js" "$work/rules/"
if [[ -n "${SEMGREP:-}" ]]; then
  (cd "$work" && $SEMGREP --test --metrics=off rules/)
else
  docker run --rm -v "$work:/src" -w /src semgrep/semgrep:1.186.0 semgrep --test --metrics=off rules/
fi
