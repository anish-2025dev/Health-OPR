# Phase 2 — worker, job queue, outbox

```text
Phase 2, backlog P2-01..P2-04. Start from 07-starter-kit/migrations/messaging-schema.draft.js (a draft, not executed; review and adapt; it must follow AGENTS.md rules).
1) Add the messaging schema migration and a small job runner (claim with FOR UPDATE SKIP LOCKED, backoff with jitter, max attempts, dead letters).
2) Add apps/api/src/worker.js (same image, different command) and a Compose service in deploy/oracle; move the four startIntervalJob jobs out of api/v1/index.js;
   scheduled jobs take pg_try_advisory_lock.
3) Outbox writer used inside the booking transaction for opr.appointment.booked.v1; the worker delivers notifications with dedupe key (event_id, channel).
4) Employee message SMS alerts become per-recipient jobs; POST /messages returns 202 with a status endpoint.
5) Envelope per 07-starter-kit/contracts/events/envelope.schema.json including aggregateVersion; consumers ignore older versions.
Tests: duplicate delivery x5 -> one effect; worker killed mid-job -> retried, no duplicate; two workers -> each job once; dead letter after max attempts.
Then P2-03 (two API replicas behind Caddy, rolling restart) and P2-04 (k6 from 07-starter-kit/tests/load on staging; add missing indexes CONCURRENTLY).
```
