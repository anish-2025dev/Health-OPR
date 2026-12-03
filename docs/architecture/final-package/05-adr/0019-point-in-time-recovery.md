# 0019: Point-in-time recovery for PostgreSQL

**Status:** Proposed (2026-11-30)

## Context

Nightly pg_dump gives up to 24 h data loss for clinical and payroll data.

## Decision

- Continuous WAL archiving (pgBackRest or WAL-G) to encrypted object storage.
- Targets: RPO <= 5 min, RTO <= 4 h; monthly PITR drill with reconciliation.
- Nightly logical dumps continue.

## Consequences

Small storage cost; archive monitoring and alerts required.

## Alternatives considered

Dumps only (rejected); managed PostgreSQL (possible later).
