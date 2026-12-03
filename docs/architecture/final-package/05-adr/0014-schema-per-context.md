# 0014: One PostgreSQL schema per bounded context

**Status:** Proposed (2026-11-30)

## Context

All 73 tables live in `public`; a foreign key links OPR doctors to HRS departments; one application role can read everything.

## Decision

- Schemas `platform`, `identity`, `hrs`, `opr`, `messaging`.
- One database role per module process with grants on its own schema and `messaging.outbox` insert.
- No cross-schema foreign keys; references are UUIDs plus events or the owner's public interface.
- Physical database per product only on an evidence gate.

## Consequences

Least privilege and migration ownership without extra servers; tables are moved with expand/contract and short locks.

## Alternatives considered

Database per product now (rejected: cost and restore complexity on one VM).
