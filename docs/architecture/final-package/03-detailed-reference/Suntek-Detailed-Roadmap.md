# Suntek platform — prioritized implementation roadmap

Extract of §19 of the architecture specification (main `f4c738e`, 30 Nov 2026). Finding IDs (F-xx) refer to §11 of the specification; acceptance tests to §20.

## Migration roadmap

Principles: no big-bang rewrite; every phase leaves `main` releasable; every schema change is expand → migrate → contract across at least two releases; existing customer data and behaviour are preserved; each phase has a rollback that does not require restoring a backup. Durations assume one senior engineer with AI assistance and owner review; they are estimates, not commitments.

```mermaid
gantt
  title Prioritized implementation roadmap (indicative)
  dateFormat YYYY-MM-DD
  axisFormat %d %b
  section Stabilize
  P0 Port demo2 fixes, branch protection, docs banners :p0, 2026-12-01, 7d
  section Go-live safety
  P1 PITR, image promotion, MFA, observability, OTP hardening :p1, after p0, 21d
  section Reliability
  P2 Worker, job queue, outbox, notifications :p2, after p1, 21d
  section Code boundaries
  P3 Module layout, repositories, boundary lint, cycles :p3, after p2, 28d
  section Data ownership
  P4 Schemas, roles, cross-schema FK removal :p4, after p3, 21d
  section Identity
  P5 Global identity, memberships, token v2, RLS without bypass :p5, after p4, 35d
  section Control plane
  P6 Entitlements service, provisioning events, billing adapter :p6, after p5, 28d
  section Frontend
  P7 Shell, product packages, design system, console origin :p7, after p3, 35d
  section Optional
  P8 Per-product processes and deploys (on trigger) :p8, after p6, 21d
```

## Phase 0 — Stabilize `main` (week 1) — **immediate**

| Item | Detail |
|---|---|
| Current state | `main` lacks owner-approved fixes that exist on `demo2`; docs disagree; `main` branch protection not verified |
| Target state | `main` = product truth including all "port to main" items; protected branches; superseded docs marked |
| Files/modules | `modules/subscriptions/{access,gate}.js`, `modules/staff-access/{permissions,users.routes}.js`, `modules/analytics/index.js`, `modules/agreements/routes.js`, `modules/hr-claims/{service,loans}.js`, `modules/tasks/{calc,routes}.js`, `modules/patient-accounts/index.js`, web `app/{App,AppLayout,navigation}.jsx/js`, `lib/api-client.js`, `features/approvals/*`, tests listed in `CHANGES-FOR-MAIN.md`; docs banners on `target-deployment-topology.md`, `suntek-ecosystem-phase-0-audit.md`, `integration-contracts.md` |
| Sequence | 1) branch `port/demo2-2026-11-24` from `main`; 2) cherry-pick `0cf21a9 79ef54b 57b871f c7f6ff0 7f44c44`, keep `main`'s demo-only files; 3) port web part of `9557b61`; 4) make missing product row fail closed (F-10); 5) full checks; 6) PR into `qa` → staging → PR into `main`; 7) enable branch protection (`QA gate` required, no force-push, PR reviews) on `main`, `qa`, `demo2` |
| Database | None (permissions are code) |
| API | Un-purchased product routes return 404; admins lose owner-only permissions (tell hospitals) |
| Infrastructure | None |
| Tests | `entitlement-gate`, `security-and-vulnerability`, `loans-finance`, `agreements`, `tasks`, web navigation tests; new test: missing product row → closed |
| Risks | Merge conflicts with QA-era tests; role change surprises existing admins |
| Rollback | Revert the PR (no schema change) |
| Acceptance | All five commits' behaviour present on `main`; admin cannot reset/disable another admin (test); GET on un-purchased product → 404 (test); CI and `QA gate` green |

## Phase 1 — Go-live safety (weeks 2–4) — **before real patient or payroll data**

| Item | Detail |
|---|---|
| Current state | Nightly dumps only; images built on the server; no MFA; logs only; OTP limits fail open; provider calls in transactions |
| Target state | PITR with RPO ≤ 5 min; CI-built signed images deployed by digest; MFA for platform admins, owners, admins; metrics/logs/traces with alerts; OTP sending fails closed without Redis |
| Files/modules | `deploy/oracle/{docker-compose.yml, scripts/backup.sh, restore*.sh, update.sh}`, new `infrastructure/postgres/pgbackrest.conf`; `.github/workflows/{ci.yml, deploy-production.yml}` + new `release.yml`; `modules/platform/index.js`, `modules/authentication/*` (MFA, step-up); `core/rate-limit.js`; `modules/otp/index.js`, `modules/patient-accounts/{index,phone-change}.js` (send outside transaction); `core/logger.js` + OTel bootstrap in `server.js`; F-06 `sid` in patient/platform tokens; F-30 counter |
| Sequence | 1) WAL archiving + restore drill to a timestamp; 2) release workflow: build, Trivy, SBOM, cosign, push to registry; `update.sh` pulls by digest; 3) MFA tables + TOTP enrolment (platform first, then owners/admins), recovery codes; 4) console on `console.<domain>`; 5) OTP send after commit; 6) limiter fallback; 7) OTel + dashboards + alert rules |
| Database | Additive: `mfa_factors`, `mfa_recovery_codes`, `platform_admins.mfa_required`, `users.mfa_required`; `otp_challenges.status` (`pending/sent/failed`) |
| API | New MFA endpoints; login returns `mfa_required`; no breaking change for employees/patients |
| Infrastructure | Registry, bucket `wal`, telemetry backend, DNS for console |
| Tests | PITR restore test (§20.11); MFA unit + integration + E2E; rate-limit with Redis stopped; provider-slow test (pool never exhausted); deploy-kit pulls by digest |
| Risks | MFA lock-outs (mitigate: recovery codes, console reset with audit); WAL archive fills disk if bucket unreachable (alert on `archive_status` backlog) |
| Rollback | Each item behind a flag (`MFA_ENFORCE`, `OTP_SEND_MODE`); previous deploy path kept for one release |
| Acceptance | Restore to a chosen minute succeeds on staging within 4 h; production runs image digest equal to CI digest; platform admin sign-in without second factor impossible; with Redis down, OTP request returns 503 and no SMS is sent; dashboards show p95 latency and 5xx rate per product |

## Phase 2 — Worker, job queue and outbox (weeks 5–7)

| Item | Detail |
|---|---|
| Current state | Interval jobs in every API process; notifications and bulk SMS in memory/in-request |
| Target state | `worker` process; PostgreSQL queue with retries/backoff/dead letters; outbox for notifications and future cross-product events; API never calls SMS/WhatsApp except through the queue (OTP may remain synchronous after commit) |
| Files/modules | New `packages/messaging` (or `apps/api/src/core/messaging` first), `apps/api/src/worker.js`; `api/v1/index.js` (remove `startIntervalJob`); `modules/notifications`, `messages/index.js`, `subscriptions/expiry-warnings.js`, `retention/claim-files.js`, `reminders/task-deadlines.js`, `whatsapp/routes.js` (sweep → job) |
| Sequence | 1) tables + runner + tests; 2) move scheduled jobs (advisory lock per schedule); 3) outbox for `appointment.booked`; 4) message SMS fan-out as jobs; 5) WhatsApp processing as jobs; 6) dead-letter console page + CLI replay |
| Database | `messaging.outbox`, `messaging.inbox`, `messaging.jobs` (status, attempts, run_at, last_error, dedupe_key unique), `messaging.dead_letters` view |
| API | `POST /messages` returns `202` with delivery status endpoint |
| Infrastructure | Compose service `worker` (same image, `CMD node apps/api/src/worker.js`), health endpoint for worker |
| Tests | Duplicate delivery → one effect; kill worker mid-job → job retried, no duplicate SMS (provider idempotency key); 2 workers → each job once; backoff timing; dead letter after N |
| Risks | Duplicate sends during cut-over (mitigate: dedupe keys and feature flag per job type) |
| Rollback | Flag per job type back to in-process path for one release |
| Acceptance | `api` container starts no interval jobs; killing the API does not lose a booked confirmation; 1,000-recipient message returns in < 1 s and completes delivery with per-recipient status |

## Phase 3 — Code boundaries (weeks 8–11)

| Item | Detail |
|---|---|
| Current state | 27 flat module folders; SQL in routes; cycles; analytics spanning products; duplicate route mounts |
| Target state | `modules/{platform,identity,hrs,opr}` with `api/application/domain/infrastructure`; repositories; `public.js` surfaces; dependency-cruiser rules in CI; canonical prefixes `/hrs`, `/opr` with deprecated root aliases |
| Files/modules | All `apps/api/src/modules/*` (moves per §15); `api/v1/index.js` |
| Sequence | Module by module, smallest first (device, org-structure) → payroll and clinic last; break cycles (payroll `period-lock` interface; passwords into identity; patients ↔ patient-accounts via interface); split analytics; add boundary lint in "warn" then "error" |
| Database | None |
| API | Canonical prefixes; root aliases with `Deprecation` header; route-authorization test covers both until aliases removed |
| Infrastructure | None |
| Tests | Existing suites must stay green unchanged (refactor safety net); boundary lint; contract tests unchanged |
| Risks | Large diffs; merge conflicts with feature work (mitigate: one module per PR, freeze window per module) |
| Rollback | Per-PR revert (pure moves) |
| Acceptance | Zero boundary violations; zero module cycles; no file > 600 lines in `api/`; all tests green; OpenAPI paths unchanged except additions |

## Phase 4 — Schema ownership (weeks 12–14)

| Item | Detail |
|---|---|
| Current state | One `public` schema; cross-product FK; single app role |
| Target state | Schemas `platform, identity, hrs, opr, messaging`; per-module roles; no cross-schema FKs |
| Files/modules | New migrations; `knexfile.js` (search_path), repositories (qualified names), `deploy/oracle/postgres-init/*`, pgTAP tests |
| Sequence | §17.3; replace `doctors → departments` FK per owner decision Q-6; then narrow grants |
| Database | `CREATE SCHEMA`; `ALTER TABLE … SET SCHEMA` (short locks); new roles and grants; RLS policies recreated in place |
| API | None |
| Infrastructure | Separate DB users in `.env`; connection limits per role |
| Tests | pgTAP: each role can only touch its schema; RLS forced everywhere; migration up/down/up identical schema (existing test); full integration suite |
| Risks | Lock waits during `SET SCHEMA` (run off-peak with `lock_timeout = 2s`, retry); missed unqualified query (caught by narrowed search_path in staging first) |
| Rollback | Reverse migration moves tables back (`SET SCHEMA public`) — tested in CI |
| Acceptance | `app_opr` cannot `SELECT` from `hrs.*` (test); OPR test suite passes with HRS schema absent from its search_path |

## Phase 5 — Identity platform (weeks 15–19)

| Item | Detail |
|---|---|
| Current state | Tenant-scoped `users`; HS256 tokens from one secret; auth reads HRS tables; RLS bypass flag |
| Target state | §18: identities, memberships, product roles, EdDSA tokens with JWKS, org switch, HRS context resolved in HRS, `app_system` role instead of the bypass flag |
| Files/modules | `modules/authentication`, `staff-access`, `platform` (admins), `patient-accounts` (keys only), web `features/auth`, `lib/api-client.js`, all policies |
| Sequence | 1) expand tables; 2) backfill + dual-write; 3) token v2 issued alongside v1 (verifiers accept both); 4) switch reads; 5) org switcher UI; 6) remove `employees` reads from auth; 7) replace bypass flag with `app_system` per table family; 8) contract: drop v1 tokens and `users` table (view kept one release) |
| Database | `identity.*` tables; views for compatibility; policies rewritten |
| API | `/identity/*` endpoints; `/auth/*` kept as aliases for one release |
| Infrastructure | Key storage (OCI Vault or encrypted file), JWKS caching |
| Tests | Same person in two orgs sees only the active org's data; revoked membership stops working within 30 s; v1 and v2 tokens both valid during overlap; key rotation without sign-outs; cross-tenant matrix |
| Risks | Session disruption at cut-over (mitigate: dual tokens); backfill errors (mitigate: dry-run report, counts compared) |
| Rollback | Read path flag back to `users`; dual-write keeps both consistent |
| Acceptance | No query in identity touches `hrs.*`; `SELECT set_config('app.rls_bypass','on',true)` by the app role no longer reveals other tenants (test); one identity with two memberships works end to end |

## Phase 6 — Control plane (weeks 20–23)

| Item | Detail |
|---|---|
| Current state | Subscriptions and agreements work; no plans/limits, provisioning events, billing or usage metering |
| Target state | Entitlements with plans and limits, cached and versioned; provisioning/deprovisioning via events; billing adapter (if approved); central audit |
| Files/modules | `modules/platform/*`, `subscriptions/*`, `agreements/*`, web console |
| Database | `platform.plans`, `platform.entitlement_versions`, `platform.billing_*` (if approved), `platform.audit_events` (partitioned) |
| API | `/platform/entitlements/me`, plan management in console |
| Tests | "Product subscription changes must enforce the correct access policy" matrix (§20.6); provisioning idempotency |
| Risks | Billing correctness (mitigate: provider sandbox, idempotent webhooks, reconciliation job) |
| Rollback | `ENTITLEMENT_MODE=log` switch (exists today) |
| Acceptance | Changing a subscription changes API behaviour within 60 s with no restart; limits enforced (e.g. employee count) with clear errors |

## Phase 7 — Frontend architecture (can start after Phase 3)

| Item | Detail |
|---|---|
| Current state | One React app with feature folders; `mgt`/`ops` shells unused; console inside staff app |
| Target state | `web-staff` shell + `product-hrs-ui` + `product-opr-ui` + `ui` package; `web-console` and `web-patient` separate apps/origins |
| Sequence | Extract `ui` → extract product packages → shell from `demo2`'s `navigation.js` → console app → remove `mgt`/`ops` shells |
| Tests | Existing screen tests move with packages; Playwright journeys unchanged; bundle budget per package |
| Rollback | Shell can import packages statically (no runtime loading) — same as today |
| Acceptance | An HRS-only org downloads no OPR JavaScript; console not reachable on the staff origin |

## Phase 8 — Per-product processes (only when a trigger in ADR-A is met)

Run `PRODUCT_MODE=hrs` and `PRODUCT_MODE=opr` as separate Compose services with their own DB roles and pools; Caddy routes `/api/v1/hrs/*` and `/api/v1/opr/*`; identity/platform in a third process or with one of them. Acceptance: stopping the HRS process leaves OPR booking and queue fully working (test §20.10). Rollback: route both prefixes back to one `all` process.

## 19.1 Prioritized implementation backlog (top 25)

| Rank | Item | Finding | Phase |
|---|---|---|---|
| 1 | Port `demo2` fixes (entitlement invisibility, roles, admin protection) | F-01, F-02, F-10 | P0 |
| 2 | Branch protection; demo overlay plan | F-27 | P0 |
| 3 | WAL archiving + PITR drill | F-21 | P1 |
| 4 | MFA platform admins, then owners/admins; console origin | F-04 | P1 |
| 5 | Build once, sign, deploy by digest | F-22 | P1 |
| 6 | OTP send outside transactions; fail-closed limiter for OTP; SMS budget | F-13, F-16 | P1 |
| 7 | Observability baseline and alerts | F-24 | P1 |
| 8 | HKDF per-purpose keys with `kid` | F-05 | P1 |
| 9 | `sid` in patient/platform tokens | F-06 | P1 |
| 10 | Worker process and job queue | F-12 | P2 |
| 11 | Outbox for appointment notifications | F-15 | P2 |
| 12 | Message SMS fan-out via jobs | F-14 | P2 |
| 13 | Two API replicas + rolling deploy; expand/contract policy | F-23 | P2 |
| 14 | Load tests on staging; ETag on polling | F-25, F-09 | P2 |
| 15 | Entitlement and auth context caching | F-09 | P2 |
| 16 | Module layout + repositories (payroll, clinic first) | F-19 | P3 |
| 17 | Break cycles; boundary lint | F-18 | P3 |
| 18 | Canonical API prefixes, deprecate root aliases | F-11 | P3 |
| 19 | Split analytics | F-20 | P3 |
| 20 | Schemas and per-module roles | — | P4 |
| 21 | Remove `doctors → departments` FK (after Q-6) | F-17 | P4 |
| 22 | Global identity + memberships | F-07, F-08 | P5 |
| 23 | Replace RLS bypass flag with system role | F-03 | P5 |
| 24 | Plans, limits, provisioning events, billing (after Q-4) | — | P6 |
| 25 | Shell + product UI packages | F-28 | P7 |
