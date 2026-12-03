# 0018: Build images once and deploy by digest

**Status:** Proposed (2026-11-30)

## Context

`update.sh` builds images on the production server, so production does not run the artifact CI tested.

## Decision

- CI builds, scans (Trivy), generates SBOM, signs (cosign) and pushes images.
- Staging and production deploy the same digest; servers never build.

## Consequences

Reproducible releases; a registry is needed (owner decision Q-11).

## Alternatives considered

Build on server (rejected).
