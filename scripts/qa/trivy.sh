#!/usr/bin/env bash
# Runs Trivy (QA Q3) from its official image, pinned by version AND digest. Not the trivy-action or
# setup-trivy GitHub Actions: their tags were hijacked in March 2026 (CVE-2026-33634, GHSA-69fq-xp46-6x23),
# and an image digest cannot be repointed. To upgrade, take a release at least two weeks old, copy its
# digest from Docker Hub (aquasec/trivy), and never use 0.69.4.
#
#   scripts/qa/trivy.sh fs ...       (or: npm run qa:trivy-deps / qa:trivy-config)
#   scripts/qa/trivy.sh image NAME   (images from the local Docker daemon)
set -euo pipefail
TRIVY_IMAGE="aquasec/trivy:0.76.2@sha256:8f6bb947dbc528902e11f2f5be52f7b519f6a39d5d148f41166f2040499768fb"
cache="${TRIVY_CACHE_DIR:-${RUNNER_TEMP:-${TMPDIR:-/tmp}}/trivy-cache}"
mkdir -p "$cache"
exec docker run --rm \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v "$cache:/root/.cache/trivy" \
  -v "$PWD:/src" -w /src \
  "$TRIVY_IMAGE" "$@"
