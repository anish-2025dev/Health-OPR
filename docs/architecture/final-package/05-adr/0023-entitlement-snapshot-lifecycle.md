# 0023: Entitlement snapshot and product lifecycle

**Status:** Proposed (2026-11-30)

## Context

Entitlements are recomputed with four queries per request; a control-plane outage would block products; product cancellation semantics are undefined.

## Decision

- Access token carries entitlement version and compact product set; products verify locally; grace window for low-risk actions if the control plane is down.
- Lifecycle: trial, active, grace, read_only, cancelled (invisible, export window), decommissioning, archived.
- Cancelling one product never affects identity or other products.

## Consequences

Fewer queries per request; predictable customer experience on billing changes.

## Alternatives considered

Live lookup per request (rejected).
