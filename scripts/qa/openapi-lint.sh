#!/usr/bin/env bash
# QA Q6: lints docs/openapi with Redocly CLI (rules in redocly.yaml). Fails on any error, and also on
# any warning, so the description stays clean. Uses the pinned Docker image; set REDOCLY_BIN to use a
# local `redocly` instead.
set -euo pipefail
cd "$(dirname "$0")/../.."
image='redocly/cli:2.77.0@sha256:9f2213a2765ce9de36484ac2825bcf255c17db66e7b47909f8fbf189aba06b41'
if [[ -n "${REDOCLY_BIN:-}" ]]; then
  lint=("$REDOCLY_BIN")
else
  lint=(docker run --rm -v "$PWD:/spec" -w /spec "$image")
fi
out="$("${lint[@]}" lint docs/openapi/healthos.yaml 2>&1)" || { echo "$out"; exit 1; }
echo "$out"
if grep -qE 'You have [0-9]+ warning' <<< "$out"; then
  echo "openapi-lint: fix the warnings above (or justify a rule change in redocly.yaml)" >&2
  exit 1
fi
