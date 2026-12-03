# Implementation backlog

Ordered by phase, then priority. Phase 0a items each start with a failing test. `backlog.csv` has the same rows for import (e.g. GitHub issues via `gh issue create` in a loop).


## Phase 0a

| ID | Pri | Title | Files | Fix | Test / acceptance | Risk |
|---|---|---|---|---|---|---|
| P0A-01 | P0 | Branch-scope payroll runs: hide/deny org-wide runs for branch-scoped users | apps/api/src/modules/hr-payroll/routes.js (loadRun, GET /runs, items, payslips, export.csv) | Deny when req.auth.branchIds !== null and run.branch_id is NULL (owner decision Q-3); or filter items to employees in scope | Integration: branch-scoped payroll_manager gets 404 on org-wide run, list excludes it, CSV/ZIP/PDF blocked | FR-02 |
| P0A-02 | P0 | Branch-scope statutory CSV | apps/api/src/modules/hr-statutory/routes.js:399-435 | Reuse payroll loadRun scope check | Integration: branch-scoped user cannot download other-branch/org-wide statutory CSV | FR-02 |
| P0A-03 | P0 | Prevent overlapping org-wide and branch payroll runs for one month | apps/api/src/modules/hr-payroll/routes.js POST /runs; service.js calculateRun; new migration | Reject creating a branch run when an org-wide run exists for the month and vice versa (check under advisory lock); add DB guard (trigger or exclusion) in a new migration | Integration + concurrency: second overlapping run -> 409; parallel creation -> exactly one | FR-03 |
| P0A-04 | P0 | Payroll maths verification with adviser golden files | apps/api/src/modules/hr-payroll/engine.js, service.js, hr-statutory/calc.js | Get worked examples (joiner/exiter mid-month, half-day paid leave on incomplete day, one-time policy across unapproved runs, includeInDayRate in statutory base); fix only where examples disagree | Golden-file tests with exact paise | FR-03 |
| P0A-05 | P0 | Remove invite token from URL and logs | apps/api/src/modules/authentication/auth.routes.js:179; apps/api/src/app.js; apps/web invite page | Add POST /auth/invite/inspect {token}; keep GET alias one release with path redaction in pino serializer (replace /invite/<token> with /invite/:token) | Unit: serializer redacts; integration: POST inspect works; log capture contains no token | FR-04 |
| P0A-06 | P0 | Extend log redaction | apps/api/src/core/logger.js REDACT_PATHS | Add temporaryPassword, currentPassword, newPassword, demoCode (+ check others) | Unit test on logger redaction | FR-04 |
| P0A-07 | P0 | Leave decision lock-before-read | apps/api/src/modules/hr-leave/routes.js decide (516-604), request-info (616-652), HR cancel (656-690) | SELECT ... FOR UPDATE first, then re-read state and validate | Concurrency: two parallel approvals -> one succeeds, one 409 | FR-05 |
| P0A-08 | P0 | Atomic login failure counter (staff + platform) | authentication/auth.service.js login; platform/index.js login | UPDATE ... SET failed_login_count = failed_login_count + 1 RETURNING; same 401 while locked | Concurrency: 10 parallel bad passwords -> counter 10, locked | FR-05 |
| P0A-09 | P1 | OTP issue cooldown race | apps/api/src/modules/otp/index.js issue(); patient-accounts phone-change attempts | Lock employee row (FOR UPDATE) / account row before counting; increment attempts atomically | Concurrency: 5 parallel requests -> 1 code sent | FR-05 |
| P0A-10 | P1 | Employee-only account role promotion | apps/api/src/modules/staff-access/users.routes.js PUT /:id/roles | Require email + password set (invite) before non-employee roles; revoke sessions on role change | Integration: promotion without credentials -> 409; sessions revoked | FR-05 |
| P0A-11 | P1 | Branch scope for sent messages and branchless tasks | apps/api/src/modules/messages/index.js:283-320; tasks/service.js:14-15 | Filter sent list by branch scope; treat branch_id NULL as org-wide (requires org-wide scope) | Isolation matrix rows | FR-02 |
| P0A-12 | P1 | Webhook raw body on /ops path | apps/api/src/app.js:66 | Capture rawBody when originalUrl matches /api/v1/(ops/)?webhooks/ | Integration: signed webhook accepted on both paths | FR-06 |
| P0A-13 | P1 | Patient bundle must not import staff code | apps/web/src/patient/PatientApp.jsx:24; features/clinic/QueuePages.jsx | Move TrackPage to a patient-safe shared module; add bundle check in CI (no staff chunks in dist-patient) | Build test greps dist-patient for staff modules | FR-06 |
| P0A-14 | P2 | Platform standalone build default export | apps/web/src/platform/PlatformApp.jsx; app/Root.jsx | Add default export (or lazy(() => import().then(m => ({default: m.PlatformApp})))) | Smoke test of build:platform in CI | FR-06 |
| P0A-15 | P2 | Patient detail refresh after status change | apps/web/src/features/patients/PatientsPages.jsx:389 | Use returned data or invalidate ['patient', id] | Screen test | FR-06 |

## Phase 0b

| ID | Pri | Title | Files | Fix | Test / acceptance | Risk |
|---|---|---|---|---|---|---|
| P0B-01 | P0 | Port demo2 product fixes to main | commits 0cf21a9 79ef54b 57b871f c7f6ff0 7f44c44 + web part of 9557b61 (see demo2:CHANGES-FOR-MAIN.md) | Cherry-pick on branch from main; keep main's demo-only files; PR into qa then main | Tests listed in CHANGES-FOR-MAIN.md; admin-cannot-reset-admin; un-purchased product 404 | FR-01 |
| P0B-02 | P0 | Missing product row fails closed | apps/api/src/modules/subscriptions/gate.js | Treat null access as not visible + alert | Integration | FR-01 |
| P0B-03 | P1 | Branch protection and demo policy | GitHub settings; docs | Require QA gate on main/qa; PR-only on demo2; plan demo overlay (Q-1) | Manual check | FR-19 |
| P0B-04 | P2 | Mark superseded docs | docs/architecture/target-deployment-topology.md, suntek-ecosystem-phase-0-audit.md, integration-contracts.md | Add banner linking to final blueprint and ADRs | - | FR-19 |

## Phase 1

| ID | Pri | Title | Files | Fix | Test / acceptance | Risk |
|---|---|---|---|---|---|---|
| P1-01 | P0 | PITR with WAL archiving | deploy/oracle (postgres config, scripts, systemd) | pgBackRest or WAL-G to object storage; monthly PITR drill | Restore to chosen minute on staging <= 4 h | FR-07 |
| P1-02 | P0 | MFA for privileged roles; console on own origin | platform/index.js, authentication/*, web platform + auth, Caddyfile | TOTP + recovery codes; step-up for payroll approve, role changes, suspensions | Unit/integration/E2E incl. bypass attempts | FR-08 |
| P1-03 | P1 | Per-purpose keys with kid; session-bound platform/patient tokens | authentication/tokens.js, patient-accounts, platform, otp | HKDF derivation, kid header, current+previous key; sid check | Key rotation test without sign-out | FR-09 |
| P1-04 | P1 | OTP send after commit; fail-closed OTP limits; SMS budget | otp/index.js, patient-accounts/*, core/rate-limit.js | pending/sent status; DB fallback limiter; daily budget alert | Redis-down test; slow-provider pool test | FR-10/FR-11 |
| P1-05 | P1 | Build once, sign, deploy by digest | ci.yml, new release.yml, deploy/oracle/scripts/update.sh | Registry push + cosign; update.sh pulls digest | Deploy-kit verifies digest | FR-12 |
| P1-06 | P1 | Observability baseline | core/logger.js, server.js, deploy/oracle | OTel traces + RED metrics + central logs + alert rules | Dashboards show p95 and 5xx per product | FR-12 |

## Phase 2

| ID | Pri | Title | Files | Fix | Test / acceptance | Risk |
|---|---|---|---|---|---|---|
| P2-01 | P1 | Worker process + PostgreSQL job queue | new apps/api/src/worker.js, core/messaging, api/v1/index.js | Move 4 interval jobs; advisory-locked schedules | 2 workers -> each job once | FR-10 |
| P2-02 | P1 | Outbox/inbox with aggregate versions | messaging schema migration, notifications, messages | Durable appointment notifications and bulk SMS | Duplicate x5 -> 1 effect; out-of-order ignored | FR-10/FR-20 |
| P2-03 | P1 | Two API replicas + rolling deploy; expand/contract policy | deploy/oracle compose + Caddy | lb_policy + health checks | Zero failed requests during deploy (k6) | FR-12 |
| P2-04 | P1 | Load tests + index review | starter-kit k6, migrations | Add indexes with CONCURRENTLY | k6 thresholds met | FR-13 |

## Phase 3

| ID | Pri | Title | Files | Fix | Test / acceptance | Risk |
|---|---|---|---|---|---|---|
| P3-01 | P2 | Module layout, repositories, boundary lint, cycles | apps/api/src/modules/* -> modules/* | One module per PR | 0 violations, tests unchanged | FR-14 |

## Phase 4

| ID | Pri | Title | Files | Fix | Test / acceptance | Risk |
|---|---|---|---|---|---|---|
| P4-01 | P2 | Schemas + per-module roles; remove doctors->departments FK | migrations, knexfile, repositories | Expand/contract; owner decision Q-6 | pgTAP grants tests | FR-14 |

## Phase 5

| ID | Pri | Title | Files | Fix | Test / acceptance | Risk |
|---|---|---|---|---|---|---|
| P5-01 | P3 | Global identity + memberships + JWKS + entitlement snapshot | identity module, platform module, web auth | Expand/contract backfill; dual tokens | Two-org user isolation; lifecycle matrix | FR-15/FR-16/FR-17/FR-18 |

## Phase 6

| ID | Pri | Title | Files | Fix | Test / acceptance | Risk |
|---|---|---|---|---|---|---|
| P6-01 | P2 | Shell + product UI packages | apps/web -> apps/web-*, packages/* | Extract ui, then product packages | HRS-only org loads no OPR JS | FR-14 |

## Phase 7

| ID | Pri | Title | Files | Fix | Test / acceptance | Risk |
|---|---|---|---|---|---|---|
| P7-01 | P3 | Per-product processes (on evidence gate) | compose, Caddy | PRODUCT_MODE per process | Stop HRS -> OPR journeys pass | §5.3 |
