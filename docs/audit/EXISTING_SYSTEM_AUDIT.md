# Existing system audit — Phase 0 report

|                         |                                                                                                                                                                                                                                                                   |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Date                    | 2026-11-21 (UTC)                                                                                                                                                                                                                                                  |
| Repository              | `anish-2025dev/Health-OPR`, monorepo (npm workspaces `apps/api`, `apps/web`), `package-lock.json`                                                                                                                                                                 |
| Audited commit          | `6789bb0` on `ccr-db9bce37-2qpnkc` (working tree clean). `main` (pilot) = `72bc277`; `demo` = `219cba9`                                                                                                                                                           |
| Inputs read             | Suntek Master Documentation Parts 1 and 2 (complete), the Employee Management & Workforce SRS (in conversation), `AGENTS.md`, `docs/PROJECT_CONTEXT.md`, `docs/roadmap.md`, ADRs 0001–0011, source, migrations, tests, CI, `render.yaml`, `render.decoupled.yaml` |
| Not available           | Render and Neon dashboards (live settings, backups, which migrations ran on Neon). The "previous HealthOS project context `.md`" mentioned in Part 1 §0 is taken to be `docs/PROJECT_CONTEXT.md`                                                                  |
| Changes made in Phase 0 | Only these documents under `docs/audit/`. No application code, schema, configuration or data changed                                                                                                                                                              |

Companion documents: FEATURE_INVENTORY · FEATURE_GAP_ANALYSIS · API_INVENTORY · DATABASE_INVENTORY ·
AUTHORIZATION_MATRIX · INTEGRATION_INVENTORY · DEPENDENCY_MAP · DEPLOYMENT_AUDIT · TEST_BASELINE ·
SECURITY_BASELINE · MIGRATION_RISK_REGISTER.

## 1. Existing system architecture

A **modular monolith** (ADR 0001): one Express 5 API (Node 22, ESM, zod 4, Knex, pino, jose, Argon2) and
one React 19/Vite 8 codebase that builds several surfaces (staff app, patient website, and undeployed
`mgt`, `ops`, `platform` shells). One PostgreSQL database (Neon 17 in production) with shared tables,
`organization_id` on every tenant table, forced RLS, and `withTenant()` in every request (ADR 0004).
Redis is used for rate limits only. Four separate login types with separate token audiences. SMS
(MSG91) and WhatsApp (Meta) go through adapters. Deployed on Render: pilot from `main` (1 Starter API, 2
static sites, Redis), demo from `demo` (free plan, own Neon project).

On the undeployed branches, the API also has product router factories (`createMgtRouter`,
`createOpsRouter`, `createPlatformDomainRouter`) selected by the `PRODUCT_MODE` environment variable,
and product-scoped error tagging and correlation IDs.

## 2. Existing feature verification matrix (summary)

Details and evidence: FEATURE_INVENTORY.

| Area                      | Working (tested)                                                                                                                                                                                      | Incomplete                                                                                                                                                                                                                            | Broken                                  | Missing                                                                     |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | --------------------------------------------------------------------------- |
| Platform/tenancy/identity | tenancy, RLS, auth (4 audiences), audit, onboarding, suspend, console, demo/pilot split                                                                                                               | platform admins via CLI only; staff invites                                                                                                                                                                                           | —                                       | products, subscriptions, entitlements                                       |
| HRMS                      | employees, import, attendance + geofence + SMS OTP, corrections, leave, payroll, statutory, payslips                                                                                                  | roles not configurable; teams; leave approvers; device rule optional; temporary shifts; tasks (no review/attachments/reminders); messages (no team/dept targeting, priority, delivery); claims (no finance step, files); owner trends | — (5 defects fixed in `6789bb0`)        | Finance workflow, overtime approval, documents, approval engine, delegation |
| Hospital                  | patients, family, consent, duplicates/merge, inactive, data requests, doctors, schedules, booking (lock + idempotency), walk-ins, queue, tokens, tracking, display, WhatsApp, patient site, analytics | patient phone add/change verification                                                                                                                                                                                                 | —                                       | —                                                                           |
| Ops/testing               | lint, format, 166 + 31 + 225 tests, 5 bundles, gitleaks in CI                                                                                                                                         | CI test lists, staff build not in CI                                                                                                                                                                                                  | queue tests flaky 23:55–00:00 IST (T-1) | E2E, load, SAST/DAST, coverage, staging                                     |

## 3. HRMS / hospital / platform ownership map

See DEPENDENCY_MAP §1 (module and table ownership) and DATABASE_INVENTORY (owner per table). Shared
foundation: organizations, branches, users, roles, sessions, audit, employee OTP.

## 4. API and database dependency map

- 222 route declarations (API_INVENTORY); every product route answers at the root and under its
  product prefix in `PRODUCT_MODE=all`.
- 63 tables (DATABASE_INVENTORY); 18 single-column tenant FKs in migrations 14–16.
- Cross-product couplings D-1…D-8 (DEPENDENCY_MAP). The two that matter: Ops imports HR date helpers
  (D-1) and one analytics router with HR and payroll data is mounted in the Ops product (D-4).

## 5. Security and test baseline

- **Tests (TEST_BASELINE):** lint and format clean; API unit 166/166; web 31/31; builds 6/6;
  integration 225/225 at 00:00 IST, 219/225 when run 23:55–23:59 IST (time-of-day flake T-1). CI skips
  9 web tests (T-2) and the staff bundle build (T-3). No E2E, load tests or coverage.
- **Security (SECURITY_BASELINE):** strong foundations (RLS, audiences, OTP controls, redaction, CSP).
  Open: **S-1 claim URL accepts `javascript:`/`data:` (High, undeployed code)**, S-12 statutory CSV
  formula injection (on `main`), S-13 self-approval of claims, S-2 optional device check, S-3
  single-column FKs, S-4 analytics boundary, S-5 owner sees everything, S-6 114 handler-checked routes
  not individually reviewed. `npm audit`: 0 production advisories.

## 6. Product decoupling proposal

Smallest safe path, keeping one repository, one database and one pilot deployment until entitlements
work:

1. **Remove code coupling** (no behaviour change, regression suite): move time helpers to `core/time.js`
   (D-1); split `analytics` into `mgt` (workforce, owner HR figures) and `ops` (clinic) routers, keeping
   the current URLs as aliases (D-4); mount `branches` once (D-5).
2. **Data coupling**: decide whether doctors keep an optional link to HR departments (D-2/D-3). Proposal:
   keep the column nullable as an optional reference, read through a narrow shared lookup.
3. **Keep `PRODUCT_MODE`** for future split deployments, but **do not** deploy separate product APIs
   yet (R-3). Product access per organization comes from entitlements (§7), not deployments.
4. Physical database split: not now (Suntek Part 2 §19.1).

## 7. Subscription / entitlement proposal

Design notes for Phase 1 approval. No code yet.

**Tables** (platform-owned, no tenant RLS for the catalog; RLS on per-organization rows):

- `products` (code `SUNTEK_MGT` | `SUNTEK_OPS` | `SUNTEK_TRANSPORT` (status `planned`), name, status, version);
  `product_modules` (code, product, name). Feature-level rows only when a real feature toggle is needed.
- `organization_subscriptions` (organization, product, status, `starts_at`, `expires_at`, `grace_until`,
  updated by platform admin, reason, `version` for optimistic locking); unique (organization, product).
- `subscription_history` (append-only: from/to status, actor, reason, effective time).
- `branch_product_restrictions` (organization, branch, product, `denied`, reason): deny-only overrides.
- `subscription_notifications` (subscription, kind `expiry_3d`, `expires_at` it refers to, status,
  attempts, sent_at); unique (subscription, kind, `expires_at`) makes warnings idempotent and resets
  naturally after a renewal changes `expires_at`.

**State machine:** NONE → TRIAL | ACTIVE; TRIAL → ACTIVE | EXPIRED | CANCELLED | SUSPENDED; ACTIVE →
SUSPENDED | EXPIRED | CANCELLED | GRACE_PERIOD (only if policy defines one); GRACE_PERIOD → ACTIVE |
EXPIRED; SUSPENDED → ACTIVE | CANCELLED; EXPIRED → ACTIVE (renewal); CANCELLED → ACTIVE (re-subscribe).
Only platform admins change state; every change needs a reason and writes history and audit.
EXPIRED is computed from `expires_at` at request time, so access stops at the exact timestamp without
waiting for a job.

**Decision function** `effectiveAccess(org, branch, product, now)` in one module, pure and unit-tested:
deny if no row, if status ∉ {TRIAL, ACTIVE, GRACE_PERIOD-with-policy}, if `now` outside the window, or
if a branch restriction exists. **Middleware** `requireProduct('SUNTEK_OPS')` mounted on each product
router (not per route) returns `403 PRODUCT_NOT_ENTITLED` with product, status and expiry only.
`/auth/me` returns the organization's entitlements so the web app builds navigation; the server still
decides. No cross-request cache (one indexed query per request), so revocation is immediate.

**Rollout (R-4)**: (1) tables + console UI; (2) backfill ACTIVE Mgt + Ops for every existing
organization with a start date and no expiry (owner to confirm); (3) evaluate-and-log only; (4) enforce.

**Expiry warning job**: a single in-process scheduler (like the WhatsApp sweep) with a database lock
(`FOR UPDATE SKIP LOCKED`) and the unique notification key. It sends an in-app message to owners and an
SMS if configured. No email provider exists today (decision).

## 8. Patient phone verification gap analysis

What exists: the contact/patient split (a phone is a contact, never an identity),
`contacts.phone_verified_at`, OTP sign-in for patient accounts (HMAC, expiry, attempts, cooldown,
rate limits). What is missing: (a) a patient-initiated "add or change my number" flow on the patient
website; (b) verifying a reception-added number; (c) an OTP purpose bound to (patient account, target
number, organization); (d) replace-on-success semantics with the old link kept until success; (e)
audit events for request, success, failure and replacement; (f) the frontend states listed in Part 2 §12.2.

Proposal: reuse the patient OTP table with a new `purpose = 'phone_change'` and a `target_phone`
column. Verify by (account, purpose, target, unexpired, attempts left). On success, in one transaction:
upsert the contact (verified), create links for the same patients and relationships, then revoke the
old links only if the patient asked to _replace_. Family members on the old number keep their links.
This needs one migration (new column + purpose) and tests for the cases in Part 2 §12.4.

## 9. Independent deployment proposal

Not yet. The pilot keeps `healthos-api` + `healthos-web` + `healthos-patient` (`main`), and the demo
keeps its own. Before any split: (1) add a **staging** Render environment from a `staging` branch
with a Neon branch database; (2) fix CI gaps T-2/T-3; (3) move the extra `suntek-*` services out of
`render.yaml` into `render.decoupled.yaml` only. Then a later phase can deploy `suntek-mgt-api` /
`suntek-ops-api` from that file, with migrations run by **one** service. Platform console stays a
separately secured surface on the staff site (`/platform`, own audience) unless the owner wants its own
domain.

## 10. Migration risks and rollback plan

MIGRATION_RISK_REGISTER R-1…R-10. The critical ones: **R-4** (entitlement enforcement before backfill
locks every hospital out → expand, backfill, observe, enforce, with a switch); **R-1** (fix migrations
14–16 to composite keys while still undeployed, after confirming Neon); **R-3** (extra paid services on
Blueprint sync); **R-2** (no staging); **R-8** (restore drill unproven).

## 11. Prioritized implementation phases

| #   | Phase                                                        | Contents                                                                                                                                         | Gate                              |
| --- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- |
| 1   | **Fix-first** (small, low risk)                              | S-1 URL scheme, S-12 statutory CSV guard, S-13 self-approval, T-1 clock in queue tests, T-2/T-3 CI gaps, correct `PROJECT_CONTEXT.md` §16 claims | Tests per fix                     |
| 2   | Pre-deploy hardening of migrations 14–16                     | Composite FKs (R-1); move `suntek-*` out of `render.yaml` (R-3)                                                                                  | Neon check; owner approval        |
| 3   | Staging environment                                          | Render staging + Neon branch; deploy current branch; run browser journeys                                                                        | Owner approval (cost)             |
| 4   | Decoupling cleanup                                           | D-1, D-4, D-5                                                                                                                                    | Regression suite                  |
| 5   | Products, subscriptions, entitlements                        | §7, steps 1–3 (no enforcement)                                                                                                                   | Owner approves model and backfill |
| 6   | Entitlement enforcement + dynamic navigation + status screen | §7 step 4                                                                                                                                        | Staging verification              |
| 7   | Patient phone verification                                   | §8                                                                                                                                               | Tests in Part 2 §12.4             |
| 8   | Expiry warnings and lifecycle                                | §7 job                                                                                                                                           | Idempotency tests                 |
| 9   | RBAC/hierarchy decisions                                     | owner permissions, TL scope, Finance role, teams; then the approval engine                                                                       | Role mapping + rollback           |
| 10  | HRMS SRS gaps                                                | leave approvers, task review + reminders, notifications, temporary shifts, Finance handoff, files (needs storage decision)                       | Per feature                       |
| 11  | E2E, load, SAST/DAST, restore drill                          | Part 2 §16–17                                                                                                                                    | —                                 |
| 12  | Production release                                           | Merge to `main`, then `demo`                                                                                                                     | Explicit owner approval           |

## 12. Decisions requiring owner approval

1. **Push/merge policy for this audit and `6789bb0`.** Suntek rule 23 forbids pushing without
   approval; the session hook asked to push the branch earlier (done; it does not deploy).
2. Approve **Phase 1 "fix-first"** (S-1, S-12, S-13, T-1, T-2, T-3, PROJECT_CONTEXT correction).
3. Confirm on both Neon projects that migrations 14–17 have **not** run, then approve amending 14–16 (R-1).
4. Remove the extra paid `suntek-*` services from `render.yaml` until a split is approved (R-3)?
5. Create a **staging** environment (extra Render/Neon cost)?
6. **Entitlement backfill**: every existing hospital gets ACTIVE Mgt + Ops? Start date, expiry, trial and
   grace-period policy (what, if anything, stays available in grace)?
7. **Expiry warnings**: in-app + SMS only, or add an email provider (new vendor, cost)?
8. **Owner default permissions** (S-5): keep "everything", or view/audit only for payroll details,
   patient records and loan approvals?
9. **TL / department manager scope** (S-7): team only?
10. **Finance role and HR → Finance payment step** (V3.9): build now? Who are the finance users?
11. **Device rule** (S-2): require a device ID at every employee sign-in?
12. **Attendance OTP channel**: keep SMS (current decision) despite SRS §3.1 WhatsApp?
13. **File storage** for claim/task/leave documents: provider and retention (needed for several SRS items).
14. **Task workflow**: adopt the V3.8 review statuses (acknowledge, submit for review, changes requested)
    or keep the simpler SRS §4.3 statuses?
15. Patient phone change: may a patient _replace_ a number that other family members also use, or only
    add a new one and ask reception to remove the old link?
