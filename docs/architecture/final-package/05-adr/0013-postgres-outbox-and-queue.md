# 0013: PostgreSQL outbox and job queue before a message broker

**Status:** Proposed (2026-11-30)

## Context

Notifications are fire-and-forget, jobs run on setInterval in every API process, and cross-product integrations are needed. Reviews proposed PostgreSQL queue, Redis Streams or a managed broker.

## Decision

- `messaging` schema: `outbox`, `inbox`, `jobs` (SKIP LOCKED), dead letters.
- Business change and event insert in one transaction.
- Consumers record `(consumer, event_id)` in the same transaction as their effect.
- Retries: exponential backoff with jitter, capped; dead letter after max attempts; replay via CLI/console.
- Revisit a broker when sustained cross-process traffic exceeds ~100 events/s or events must leave PostgreSQL.

## Consequences

No new infrastructure; exactly-once effects through idempotency; one more table family to monitor (lag, dead letters).

## Alternatives considered

Redis Streams (rejected for now: durability and transactional enqueue); RabbitMQ/NATS (deferred).
