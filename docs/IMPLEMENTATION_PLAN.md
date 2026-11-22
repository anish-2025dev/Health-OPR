# Implementation plan (Suntek restructuring)

Date 2026-11-22. Governing requirements: Suntek Master Project Documentation Parts 1–2 and the owner
decisions of 2026-11-22 (`docs/audit/OWNER_DECISIONS_RECONCILIATION.md`, OD-1…OD-10). Baseline:
`docs/audit/*`. Progress: `docs/audit/REMEDIATION_LOG.md`.

**Rules for every item:** existing code first (no rewrites); one feature slice at a time (UI, API,
authorization, data, audit, tests, docs together); a Knex migration for every schema change, forward
only for anything that may be applied; tests that fail before and pass after; statuses tracked as
IMPLEMENTED → TESTED → VERIFIED (PR review accepted) → STAGED → PRODUCTION-VALIDATED. No push to
`main`, merge, deploy, production migration, paid service or provider change without the owner's
explicit approval; work arrives as pull requests into `main` for review.

## §0. Migration history check on Neon (read-only, before any deploy)

Not done: the build environment has no access to either Neon database. Run this **read-only** query
on the **pilot** and the **demo** databases (Neon SQL editor, any role that can read
`knex_migrations`), and send back the output:

```sql
SELECT id, name, batch, migration_time
FROM knex_migrations
ORDER BY id;
```

Interpretation:

| Result                                                | Meaning                                         | Action                                                                                                                                                                              |
| ----------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Last row is `20261113000013_whatsapp_registration.js` | 14–19 never applied (expected from Git history) | Normal deploy runs 14 → 19 in order                                                                                                                                                 |
| Rows for 14–17 present                                | Applied by hand from a branch                   | Do **not** edit 14–17 (they were never edited in this work). Migration 18 first checks for cross-organization rows and stops without changing data if any exist; then adds the keys |
| Any unknown name                                      | Someone ran an unpublished migration            | Stop and investigate before deploying                                                                                                                                               |

Optional second read-only check when 14–16 are present:

```sql
SELECT 'tasks.assigned_to_employee_id' AS ref, count(*) FROM tasks t JOIN employees e ON e.id = t.assigned_to_employee_id WHERE e.organization_id <> t.organization_id
UNION ALL SELECT 'employee_claims.employee_id', count(*) FROM employee_claims c JOIN employees e ON e.id = c.employee_id WHERE e.organization_id <> c.organization_id;
```

(RLS may hide rows from the app role; use the owner role in the Neon console.)

## Priority order and dependencies

```
P0 Fix-first security/data isolation ─┐  (done on branch; PR review)
P1 Release readiness ──────────────────┤  needs §0 + Q-15 (free staging)
P2 Sessions + decoupling cleanup ──────┤  needs Q-6
P3 Products, subscriptions, agreements ┤  needs Q-1, Q-2, Q-3, Q-17; precedes entitlement enforcement
P4 WhatsApp employee OTP ──────────────┤  TESTED (needs Meta template approval to go live)
P5 Finance handoff for loans/advances ─┤  TESTED (P5a API, P5b screens)
P6 Operations hardening ───────────────┤  TESTED
P7 HRMS SRS gaps ──────────────────────┤  some need file storage (Q-4, Q-5)
P8 Hospital gaps (patient phone change)┘  TESTED
P9 Entitlement enforcement + dynamic navigation (after P3 backfill observed in staging)
P10 Production release (owner approval)
```

## P0 — Critical security and data isolation (branch `ccr-db9bce37-2qpnkc`, 2026-11-22)

| Item                                              | Acceptance criteria                                                                                                   | Tests                            | Status               |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------- | -------------------- |
| S-1 https-only claim links                        | API rejects every non-`https:` link with 400; UI never renders a non-https link as clickable                          | integration ×5 schemes; web test | TESTED               |
| S-12 CSV injection                                | Every CSV export prefixes `= + - @ tab CR` cells (not plain numbers)                                                  | `csv.test.js`                    | TESTED               |
| S-13 self-approval                                | Requester can't decide/repay own claim, decide own shift/profile request (leave/corrections already)                  | integration ×2                   | TESTED               |
| S-4 analytics boundary                            | Ops-only API: `/analytics/workforce`, `/owner` 404; Mgt-only: `/analytics/clinic` 404; `all` mode unchanged           | blueprint tests                  | TESTED               |
| S-3 composite FKs (migration 18)                  | Cross-organization reference rejected by the DB; migration aborts without changes if bad rows exist; up/down/up works | integration; rehearsal           | TESTED               |
| Migration 17 fix (in 18)                          | Deleting a department nulls only `department_id`                                                                      | integration                      | TESTED               |
| OD-7 team leaders                                 | TL sees/assigns only own reports' tasks and shift requests                                                            | integration; unit                | TESTED               |
| Migration 19                                      | `team_leader` assignable; rollback refuses while assignments exist                                                    | rehearsal; integration           | TESTED               |
| OD-9 one migration runner, no extra paid services | `render.yaml` has no `suntek-*`; one migrating build per blueprint                                                    | blueprint tests                  | TESTED               |
| T-1, T-2, T-3                                     | Queue tests pass at any hour; CI runs all test files and builds the staff bundle                                      | clinic tests; CI on the PR       | TESTED / IMPLEMENTED |

## P1 — Release readiness (before anything reaches `main` deployments)

| Item                                                                         | Acceptance criteria                                                                                     | Tests                        | Depends on   |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------- | ------------ |
| Neon migration check (§0)                                                    | Output for both databases recorded in this file                                                         | —                            | owner/access |
| Free-tier staging (`staging` branch, Render free services, Neon free branch) | Staging runs this branch; health/readiness green; one migration runner                                  | smoke test; browser journeys | Q-15         |
| Restore drill evidence (R-8)                                                 | A dated Neon point-in-time restore to a branch with row counts recorded in `docs/operations/runbook.md` | —                            | owner        |
| Endpoint authorization review (S-6) — **TESTED 2026-11-22**                  | Each of the 114 handler-checked routes has a named check and a negative test                            | integration                  | —            |

## P2 — Sessions and decoupling cleanup

Status 2026-11-22 (branch `suntek/p2-sessions-decoupling`): OD-3 **TESTED**; D-1 **TESTED**; device
lock unchanged pending Q-6; D-5 not changed (the extra `/mgt/branches` and `/ops/branches` mounts are
harmless aliases of the shared router; removing them could break callers).

| Item                               | Acceptance criteria                                                                                                                                                                                                                                                | Tests                                                                                                                      |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| OD-3 max two employee sessions     | On a successful employee sign-in, if two active sessions exist, the oldest is revoked in the same transaction (`revoke_reason = 'session_limit'`) and audited; the revoked session's refresh fails; staff logins follow the same rule only if the owner extends it | integration: 3 logins → first refresh fails, second and third work; concurrent logins never leave more than two; audit row |
| Device lock vs two sessions (Q-6)  | As decided: either registration only (no refusal) or both sessions on the registered device                                                                                                                                                                        | integration per decision                                                                                                   |
| D-1 time helpers to `core/time.js` | No Ops module imports `hr-attendance`                                                                                                                                                                                                                              | unit + full regression                                                                                                     |
| D-5 single `branches` mount        | Same responses on all old paths                                                                                                                                                                                                                                    | blueprint tests                                                                                                            |

## P3 — Product catalog, subscriptions, agreements (no enforcement yet)

Status 2026-11-22: **P3a** (catalog, subscriptions, state machine, platform console card, history,
audit; branch `suntek/p3a-products-subscriptions`) **TESTED**. Per the owner's answers: no backfill
(demo clients register again), agreements must be re-accepted on a new version. **P3b** (agreements: platform drafts/publish, owner acceptance, re-acceptance on new versions;
branch `suntek/p3b-agreements`) **TESTED**. **P3c** (read-only enforcement for signed-in routes, `/auth/me` products, menus hidden for
products never subscribed, read-only notices, `ENTITLEMENT_MODE` rollback switch, initial agreement
drafts; branch `suntek/p3c-enforcement`) **TESTED**. **P3d** (public patient routes and WhatsApp bot read-only when not entitled; idempotent 3-day
expiry warning job with SMS + in-app notice; branch `suntek/p3d-public-gate-expiry`) **TESTED**.
P3 is complete apart from owner review.

| Item                                             | Acceptance criteria                                                                                                                                                                                                                                                                                                                                   | Tests                                                                                                   |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Catalog                                          | `products` (`SUNTEK_MGT`, `SUNTEK_OPS`, `SUNTEK_TRANSPORT` planned), `product_modules`; seeded by migration                                                                                                                                                                                                                                           | unit + migration test                                                                                   |
| Subscriptions                                    | `organization_subscriptions` + append-only history; state machine (NONE, TRIAL, ACTIVE, GRACE_PERIOD only with policy, EXPIRED computed from `expires_at`, SUSPENDED, CANCELLED); invalid transitions rejected; reason required; optimistic locking                                                                                                   | unit (every transition), integration (platform admin only; owner cannot change own), concurrency        |
| OD-1 agreements                                  | `product_agreements` (product, version, title, body, published_at, published_by, status draft/published/retired; published versions immutable) and `agreement_acceptances` (organization, product, agreement version, user, accepted_at, IP/user agent); only super admins create/publish; only an organization owner accepts; acceptance per product | unit, integration (owner accepts; admin/HR cannot; published text immutable; acceptance is per version) |
| Backfill (R-4)                                   | Every existing organization gets the products decided in Q-17; no organization loses access                                                                                                                                                                                                                                                           | migration test on a copy of demo-shaped data                                                            |
| Platform console UI                              | Assign/suspend/renew/extend with reason; publish agreements; history                                                                                                                                                                                                                                                                                  | web tests                                                                                               |
| Effective-access evaluation in **log-only** mode | `effectiveAccess(org, branch, product, now)` pure function; logs would-deny decisions, blocks nothing                                                                                                                                                                                                                                                 | unit (all branches of the decision)                                                                     |

## P4 — WhatsApp employee OTP (OD-4)

Status 2026-11-21 (branch `suntek/p4-whatsapp-employee-otp`): **TESTED**. Owner answers: codes come from
**one Suntek WhatsApp number** (Q-7); employee numbers are entered by the organization (HR), so no
extra verification step for employees; phone verification matters for **patients** adding or changing
numbers (P8) (Q-8); SMS fallback is per organization and can be switched by the **owner** and by
**Suntek** (Q-9), on by default. Going live needs an approved Meta authentication template and
`WHATSAPP_OTP_PHONE_NUMBER_ID` / `WHATSAPP_OTP_TEMPLATE`; until then codes go by SMS.

| Acceptance criteria                                                                                                                                                                                                                                                                                           | Tests                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OTP goes by WhatsApp authentication template to the employee's **verified** number; if delivery fails, sign-in/attendance is refused (no bypass); SMS is used only where the organization's SMS fallback is explicitly enabled; codes stay HMAC-hashed, purpose-bound, expiring, rate-limited; no OTP in logs | integration with memory WhatsApp/SMS adapters: success, delivery failure without fallback (refused), with fallback (SMS), unverified number refused, replay/expiry/attempt limits |

## P5 — Loans/advances Finance handoff (OD-8)

Status 2026-11-21: **P5a (API, migration 26) TESTED** on branch `suntek/p5-loans-finance`
(`tests/integration/loans-finance.test.js`, 15 tests). Owner answers: separate owner switches for loans
and advances with an HR limit each; HR approves up to the limit (owners only see analytics); single
payout recorded by a Finance role; fixed monthly payroll deductions from the month after payout, terms
fixed at approval. **P5b (screens) TESTED** on branch `suntek/p5b-loan-screens`: owner loan settings card
(Financial requests page), HR approval with months, limit check and monthly preview (owners see "decided
by HR"), Finance **Loan payouts** page (`/claims/payouts`, `claims.disburse`), employee form offers only
switched-on types and shows payout/deduction status, owner dashboard loan figures.

| Acceptance criteria                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Tests                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| On HR approval a **payment instruction** row is created in the same transaction (idempotent: unique per claim); a Finance role sees only approved instructions with the minimum fields (employee name/ID, amount, purpose type, approval date, approver); Finance records **expected payment date** and/or **paid date + reference**; Finance cannot change HR decisions or see unapproved/rejected requests or HR files; HR cannot record payment unless also given the Finance permission (and never on own request); employee sees "approved → payment expected DATE → paid (reference)"; Suntek moves no money | integration: approval creates exactly one instruction (retry safe); Finance 403 on decide; Finance 404 on unapproved; HR 403 on payment; self-payment blocked; employee status view; cross-tenant |

## P6 — Operations hardening

Status 2026-11-22 (branch `suntek/p6-ops-hardening`): S-8 and S-9 **TESTED**.

Status 2026-11-21 (branch `suntek/p6-ops-hardening-2`): **TESTED**.

- T-4: `docker-compose.yml` and CI already run PostgreSQL 17 (the integration tests run on it in CI).
- T-5: Playwright journeys in `e2e/` (employee code sign-in and loan request, HR approval within the
  limit, owner loan settings, patient sign-in + join + registration) on a throwaway database; CI job
  `e2e`.
- T-6: coverage reports (API integration 81% lines, web 32%) with floors that fail CI if coverage drops.
- CI `security` job: `npm audit --audit-level=high` and project Semgrep rules in `.semgrep/` (blocking);
  Semgrep registry rules report-only until triaged. The new rules found float arithmetic on money in the
  late-penalty calculation and the salary-structure list; both now use exact paise (`core/money.js`).
- Repeated job failures: fatal-level `alert: background_job_failing` after 3 consecutive failures and
  `backgroundJobs` in `/health/ready`.

Job failure logging/alerts (S-8), precise OTP redaction (S-9), PostgreSQL 17 locally (T-4), Playwright
E2E for the critical journeys (T-5), coverage report (T-6), `npm audit` + Semgrep in CI.

## P7 — HRMS SRS gaps (one at a time)

**P7f owner dashboard trends — TESTED** (branch `suntek/p7f-owner-trends`, no migration): six-month
trend and payroll by department. Tests: `owner-trends.test.js` (3), web dashboard test extended.
**P7 is complete** apart from review.

**P7e approved temporary shifts applied to attendance — TESTED** (branch `suntek/p7e-temporary-shifts`,
no migration, stacked on P7d). Tests: `temporary-shifts.test.js` (5).

**P7d task review + deadline reminders — TESTED** (branch `suntek/p7d-task-review`, migration 31,
stacked on P7c): optional review step (in_review → approve/return), idempotent day-before and overdue
reminders. Tests: `task-review.test.js` (7), web `TaskReview.test.jsx` (2).

**P7c leave approver per type + "request more information" — TESTED** (branch
`suntek/p7c-leave-approvers`, migration 30, stacked on P7b): approver per leave type (manager/TL, manager
then HR, HR only, owner only; existing types unchanged, R-10), ask/answer flow. Also fixed: PATCH of a
leave type or privacy notice reset unsent fields to defaults (zod `.partial()` keeps defaults) —
`patchSchema()` in `core/validate.js`. Tests: `leave-approvers.test.js` (9), web `LeaveApprovers.test.jsx` (4).

**P7b department scope + messages — TESTED** (branch `suntek/p7b-department-scope`, migration 29):
department managers limited to their own department for tasks and shift requests (Q-11); messages get
priority, department-manager department messages and per-person read status; team = same manager (Q-12).
Tests: `department-scope.test.js` (9), web `Messages.test.jsx` (3), route matrix updated.

**P7a claim evidence uploads — TESTED** (branch `suntek/p7a-claim-uploads`, migration 28): S3-compatible
storage adapter (local for development, memory for tests); upload/list/download/remove with type from
magic bytes, size and count limits, IDOR and tenant checks, audited HR views; retention job (90 days
after decision; loans 60 days after repayment). Tests: `claim-attachments.test.js` (12),
`claim-files.test.js` (5), web `ClaimFiles.test.jsx` (4), E2E upload + HR download.

Leave approver per type by role + "request more information" (R-10 keeps today's behaviour as the
default), task review workflow and deadline reminders, team/department message targeting + priority +
delivery state, applying approved temporary shifts to attendance, loan deductions into payroll (only
after payroll adviser review), owner dashboard trends. Uploads only after Q-4/Q-5, following OD-2
(images downscaled/compressed client-side, temporary storage, automatic deletion, documented retention).

## P8 — Hospital: patient phone add/change verification

As designed in `docs/audit/EXISTING_SYSTEM_AUDIT.md` §8; tests from Suntek Part 2 §12.4.

Status 2026-11-21 (branch `suntek/p8-patient-phone-verification`): **TESTED**. Migration 27 makes patient
OTPs purpose-bound (`login` / `phone_change`, with account). `tests/integration/patient-phone-change.test.js`
(17): formats, same number, no change before verification, wrong/expired/replayed code, other number,
other account (IDOR), sign-in ↔ change codes not interchangeable, brute force lock, cooldown, per-number
limit, keep vs replace (family links preserved / revoked), no patient merge, old number no longer opens
profiles, number already owned, tenant isolation, read-only hospital. Patient website: "My phone number"
card with the §12.2 states. Reception-added numbers become verified when the patient signs in with them
and joins (existing flow).

## P9 — Entitlement enforcement and dynamic navigation

After P3 has run in log-only mode on staging without unexpected denials: `requireProduct()` on product
routers, agreement acceptance gate, restricted status screen, navigation from entitlements, 3-day
expiry warnings (idempotent job). Rollback: a configuration switch returns to log-only.

## P10 — Production release

Owner approval; local production-like run; deploy `main` on Azure or Oracle Cloud (cheaper one) with a
new database; shut down the temporary Render deployment and delete `demo`; post-deploy checks; mark items PRODUCTION-VALIDATED only after real-use verification.

**Status 2026-11-22:** hosting chosen by the owner: Oracle Cloud Always Free VM, PostgreSQL on the
same server. Deployment kit in `deploy/oracle` (Compose stack, Caddy HTTPS, verified TLS to the
database, nightly encrypted backups, monthly restore drill) rehearsed locally and in CI
(`deploy-kit`). Remaining steps are the owner's: create the VM and DNS, follow
`docs/deployment/oracle-cloud.md`, run the first restore drill on the server (R-8), then shut down
Render and delete `demo`.
