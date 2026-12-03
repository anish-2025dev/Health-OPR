# 0017: No Kubernetes at this stage

**Status:** Proposed (2026-11-30)

## Context

Production plan is Docker Compose on Oracle VMs. All reviews agree Kubernetes is premature.

## Decision

- Docker Compose on VMs (two API replicas, worker, Caddy).
- Revisit with more than ~10 services, more than ~5 app hosts or a platform team.

## Consequences

Lower operational load; scaling is vertical plus a second app VM first.

## Alternatives considered

Kubernetes/managed K8s (deferred).
