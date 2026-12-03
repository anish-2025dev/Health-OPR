---
title: "Suntek (HealthOS) Platform — Architecture Audit and Target Architecture Specification"
subtitle: "Repository anish-2025dev/Health-OPR · audited at main f4c738e and demo2 ac22214"
date: "30 November 2026"
---

# Document control

| Item | Value |
|---|---|
| Repository | `github.com/anish-2025dev/Health-OPR` (private) |
| Commits audited | `main` `f4c738e` (2026-11-24), `demo2` `ac22214`, `qa` `a40dc82`, `main-before-qa` `60e924b` |
| Audit mode | Read-only clone. No branch, deployment, database or file was changed. `demo2` was only read. |
| Method | Code and migration reading, Git history and branch divergence, GitHub REST (pull requests, Actions run results), cross-checks against the repository's own documentation |
| Not done | No tests were run by the auditor (the session had no package-install network access and no database). Live servers, databases, DNS, secrets and the Render demo were not accessed. CI results quoted below come from GitHub Actions, not from the auditor. |
| Audience | The owner and a senior engineering team implementing the next generation of the platform |
| Status | Detailed reference. The **Final Consolidated Blueprint** (same package) reconciles this document with two other AI reviews, adds defects verified afterwards, and **takes precedence where they differ**. |

## How to read the evidence labels

Every factual statement in this document carries one of four labels where the distinction matters:

| Label | Meaning |
|---|---|
| **[Verified]** | Read in the code, migrations, workflows or Git history at the commits above. File paths and line numbers are given. |
| **[Doc claim]** | Stated in the repository's documentation (`docs/…`, `README.md`, `AGENTS.md`) and not independently re-verified by running anything. |
| **[Proposed]** | A recommendation of this audit. |
| **[Assumption]** | An infrastructure or business fact the auditor could not see and has assumed. Each one is repeated in §24 as an open question. |

Severity scale used in the risk register: **Critical** (exploitable now with severe impact, or certain data loss), **High** (serious impact, plausible), **Medium** (real weakness, limited impact or likelihood), **Low** (hygiene, future cost).

\newpage

# 1. Executive summary

**What the system is.** Suntek (internally "HealthOS") is a multi-tenant SaaS for Indian hospitals and clinics with two products in one codebase: **Suntek-HRS** (HR: employees, geofenced attendance with OTP, leave, payroll with effective-dated statutory rules, loans, claims, tasks, messages) and **Suntek-OPR** (hospital operations: patients with consent and DPDP data requests, doctors, appointments, live queue, patient website, WhatsApp bot), plus a **platform console** for the operator. It is a Node 22 / Express 5 / Knex / PostgreSQL 17 API and a React 19 / Vite web app in one npm-workspace monorepo. **[Verified]**

**Overall verdict.** The codebase is in markedly better shape than a typical pre-launch SaaS. Tenant isolation is designed in two layers (explicit `organization_id` filters plus forced PostgreSQL RLS), money is handled as `numeric`/BigInt paise, payroll is immutable after approval at the database level, refresh tokens rotate with reuse detection, every route's permission is checked by an automated matrix, and the CI pipeline is unusually complete (unit, integration on real PostgreSQL, pgTAP schema tests, concurrency tests, Playwright E2E, contract tests, ZAP, Trivy, Semgrep, gitleaks, a production-stack backup/restore drill). **[Verified in workflows and tests; results per GitHub Actions: `main` CI green at `f4c738e`.]**

The weaknesses are not in day-to-day coding discipline. They are in four structural areas that will limit commercial scale:

1. **Branch drift and release safety.** `demo2` contains product fixes that `main` does not have, including a role change that stops one organization admin from resetting another admin's password (peer account takeover) and the rule that an un-purchased product's API is invisible rather than readable. These were written up in `CHANGES-FOR-MAIN.md` on `demo2` but none of the five commits is on `main`. A previous accidental merge of `demo2` into `main` (PR #32) had to be reverted (PR #33). (Findings F-01, F-02, F-10, F-27.)
2. **Identity is tenant-scoped and coupled to HR.** A user row belongs to exactly one organization and email is globally unique, so one person cannot belong to two hospitals, and there is no basis for SSO across products or companies. Every authenticated request also reads HR `employees` rows. (F-07, F-08.)
3. **Everything runs in one process on one VM.** Background jobs run on `setInterval` inside every API process, provider calls (SMS/WhatsApp) happen inside database transactions or inside the HTTP request, appointment notifications are fire-and-forget in memory, and the planned production is one Oracle Always Free VM with PostgreSQL on the same machine and nightly `pg_dump` only (recovery point up to 24 hours). (F-12 to F-16, F-21 to F-24.)
4. **Product boundaries exist in routing only.** `PRODUCT_MODE` and the `/mgt` and `/ops` routers are a good start, but both products share one schema, one migration stream, one error/log pipeline and cross-product foreign keys (OPR `doctors.department_id` → HRS `departments`). Integration contracts between HRS and OPR are documented but not implemented. (F-11, F-17 to F-20, F-26.)

**Recommended target.** Not microservices. A **modular monolith with enforced module boundaries**, one PostgreSQL cluster with **one schema per bounded context** (platform, identity, hrs, opr, messaging), a **transactional outbox and a PostgreSQL-backed job queue** run by a **separate worker process**, a **global identity with organization memberships**, and the ability to run each product as its own process from the same codebase (the existing `PRODUCT_MODE` switch) when there is a measured reason. Kubernetes, Kafka and a service mesh are explicitly not recommended at this stage (ADR-A, ADR-B, ADR-F in §23).

**Top actions, in order.**

| # | Action | Why now | Effort |
|---|---|---|---|
| 1 | Port the five `demo2` product commits to `main` through a reviewed PR (F-01/F-02/F-10) | Security fix and entitlement rule already decided by the owner | 2–4 days |
| 2 | Add point-in-time recovery (WAL archiving to object storage) before real patient data (F-21) | Up to 24 h of clinical/payroll data loss otherwise | 3–5 days |
| 3 | MFA for platform admins and organization owners; move the console to its own origin (F-04) | One stolen password = every hospital | 1–2 weeks |
| 4 | Separate worker process, PostgreSQL job queue, outbox for notifications; no provider calls inside transactions (F-12–F-15) | Removes the main scale and reliability limits | 2–3 weeks |
| 5 | Build images once in CI and promote by digest; add metrics and central logs (F-22, F-24) | Production must run what CI tested | 1–2 weeks |
| 6 | Global identity + memberships, token v2 with key IDs (F-05, F-07, F-08) | Prerequisite for SSO and multi-company users | 4–6 weeks |
| 7 | Schema-per-context and boundary lint (F-17–F-20) | Lets products evolve and deploy independently | 4–8 weeks, incremental |

The full prioritized roadmap is in §19; acceptance criteria are in §20.

\newpage

# 2. Current system overview

| Aspect | Current state | Label |
|---|---|---|
| Business scope | Hospital operations (OPR) + HR/payroll (HRS) + operator console | [Verified] |
| Tenancy | Shared database, shared schema, `organization_id` on every tenant table, RLS enabled and forced | [Verified] migrations `…0001` and later |
| API | One Express 5 app, `/api/v1`, ~251 route handlers in 27 module folders | [Verified] `grep router.(get|post|…)` |
| Size | API `src` ≈ 24.7k lines JS (incl. migrations), web `src` ≈ 34.1k lines JSX/JS | [Verified] `wc -l` |
| Database | PostgreSQL 17, 32 Knex migrations, 73 tables (67 raw `CREATE TABLE` + 6 `createTable`) | [Verified] |
| Cache/queue | Redis 7 used **only** for rate-limit counters (fails open) | [Verified] `core/rate-limit.js` |
| Web | One React codebase, three deployed surfaces (staff app incl. `/platform`, patient website) plus unused `mgt`/`ops`/`platform` builds | [Verified] `deploy/oracle/web.Dockerfile`, `apps/web/package.json` |
| Hosting (planned) | One Oracle Cloud Always Free VM per environment, Docker Compose: Caddy, API, one-shot migrate, PostgreSQL 17 (TLS), Redis | [Verified kit] / [Doc claim] VMs not yet created |
| Hosting (live) | Only the `demo2` client demo on Render + Neon | [Doc claim] not accessed |
| Status | "Build complete, not yet live", synthetic data only | [Doc claim] `docs/PROJECT_CONTEXT.md` §1 |

## 2.1 Functional inventory (by product)

**Suntek-HRS** (product code `SUNTEK_MGT`): organization structure (departments, designations, shifts, holidays), employees and bulk import, device registration (informational), attendance (geofence radius + GPS accuracy + OTP), regularizations, leave with per-type approvers and "ask for information", payroll engine in BigInt paise with immutable approved runs, effective-dated statutory rules (EPF/ESI/PT/LWF/gratuity), payslip PDF/ZIP/CSV, loans and salary advances with Finance payout and payroll deductions, claims with object-storage evidence and retention, tasks with review and reminders, shift and profile change requests, employee messages with read tracking, workforce and owner analytics. **[Verified]** module list under `apps/api/src/modules/hr-*`, `tasks`, `messages`, `device`, `org-structure`, `analytics`.

**Suntek-OPR** (product code `SUNTEK_OPS`): patients with contact ↔ patient links (phone is a contact, not an identity), duplicate detection by normalised-name bigram similarity, merge and inactivation, versioned privacy notices and append-only consent, DPDP data principal requests, doctors with weekly sessions and time off, booking with row locks and idempotency keys, walk-ins and tokens, live queue and tracking link, patient accounts on a separate website with phone OTP and multi-hospital join, WhatsApp bot with in-chat registration, appointment notifications. **[Verified]** `modules/patients`, `clinic`, `patient-accounts`, `whatsapp`, `notifications`.

**Platform**: operator login (separate audience and cookie), hospital onboarding with one-time owner invite link, suspend/reactivate, products and subscriptions, agreements with versioned acceptance, 3-day expiry warnings, platform audit log. **[Verified]** `modules/platform`, `subscriptions`, `agreements`.

# 3. Repository and branch analysis

## 3.1 Branches

| Branch | Head | Role | Relation to `main` | Label |
|---|---|---|---|---|
| `main` | `f4c738e` 2026-11-24 | Product. Production deploys from release tags on it. | — | [Verified] |
| `qa` | `a40dc82` 2026-11-24 | QA pipeline work; staging deploys from it | Fully merged into `main`; `main` is 3 merge commits ahead, `qa` has 0 unique commits | [Verified] `git rev-list --left-right` |
| `main-before-qa` | `60e924b` 2026-11-23 | Snapshot of `main` before the QA merge | Ancestor of `main` (0 unique commits) | [Verified] |
| `demo2` | `ac22214` 2026-11-24 | Client demo on Render + Neon. Never merged into `main`; never modified by this audit. | Forked from `60e924b`: **26 commits only on `demo2`, 65 only on `main`** | [Verified] |
| `docs/handoff-pause-2026-11-24` | — | Handoff notes | — | [Verified exists] |
| 2 Dependabot branches | — | Open PRs #66, #67 into `qa`; PR #67 CI is failing | — | [Verified] GitHub REST |
| `demo` | — | Described as obsolete in docs; **no longer on the remote** | — | [Verified absent] |

```mermaid
gitGraph
  commit id: "Phase 0 (11-10)"
  commit id: "Phases 2-13"
  commit id: "PR #1-#31 Suntek P0-P10"
  commit id: "60e924b revert #32"
  branch demo2
  checkout demo2
  commit id: "demo2 Render single service"
  commit id: "demo2 seed + nightly reset"
  commit id: "0cf21a9 invisible products"
  commit id: "79ef54b tighter roles"
  commit id: "ac22214 CI green"
  checkout main
  branch qa
  checkout qa
  commit id: "Q0-Q2 tests/CI"
  commit id: "Q3-Q9 security, contract, gate"
  checkout main
  merge qa id: "f4c738e (#65)"
```

## 3.2 History

* 188 commits on `main` from 2026-11-10 ("Phase 0: monorepo foundation") to 2026-11-24. **[Verified]**
* Development was compressed: phases 0–13 in about four days (2026-11-10 to 11-13), the Suntek restructuring as PRs #1–#31 on 2026-11-22, the QA pipeline Q0–Q9 on 2026-11-23/24. **[Verified]** first-parent log.
* 67 pull requests in total: 35 merged into `main`, 18 into `qa`, 4 into `demo2`, 6 closed unmerged (Dependabot), 2 open. **[Verified]** GitHub REST.
* **Incident in history:** PR #32 merged `demo2` into `main` on 2026-11-23 and PR #33 reverted it the same day (`60e924b`). The `demo2` branch then recorded the revert without applying it (`dded1a2`). This is the concrete reason the docs forbid `git merge main` into `demo2` and vice versa. **[Verified]**

## 3.3 `demo2` versus `main`

`git diff --stat main demo2`: 262 files, +6,348 / −23,449 lines. Most of the deletion is because `demo2` predates the QA work (recorded web test fixtures, contract tests, concurrency tests, `qa.yml`, Semgrep rules are absent on `demo2`). **[Verified]**

| Category | Files on `demo2` only / changed | Port to `main`? | Source |
|---|---|---|---|
| Render deployment | `render.yaml`, `render.decoupled.yaml`, `DEMO.md` (deleted on `main` since PR #42; a test fails if they return) | No (demo only) | [Verified] |
| Demo data and reset | `apps/api/src/demo/daily-reset.js`, `scripts/seed-demo.js`, `demo-seed-more.js`, `demo-check-pages.js`, `tests/demo-reset.test.js` | No | [Verified] |
| **Invisible products** (`0cf21a9`) | `subscriptions/access.js`, `subscriptions/gate.js` (`next('router')`), `patient-accounts/index.js`, web `App.jsx`, `ProductsCard.jsx` | **Yes** — owner decision | `CHANGES-FOR-MAIN.md` §2 |
| **Tighter roles** (`79ef54b`) | `permissions.js` (owner-only `owner.dashboard`, `agreements.manage`, `payroll.approve`; admin cannot create admins), `users.routes.js` (admin cannot disable/reset another admin), claims/loans owner approval above HR limit | **Yes** — security | `CHANGES-FOR-MAIN.md` §3 |
| Navigation and mobile layout (`57b871f`) | `navigation.js`, `AppLayout.jsx`, approvals page, check-in button | Yes | §4 |
| Data/date fixes (`c7f6ff0`, `7f44c44`) | tasks dates in org time zone, owner dashboard figures, payroll waiting for approval | Yes | §5 |
| Session resilience (part of `9557b61`) | `api-client.js` retry with back-off on 502/503/504 instead of signing out | Yes (web part only) | §1 |
| gitleaks false positive | `.gitleaksignore` | Re-evaluate on `main` | §5b |

Check performed: none of the subjects of `0cf21a9`, `79ef54b`, `57b871f`, `c7f6ff0`, `7f44c44`, `9557b61` appears in `main`'s history, and `main`'s `OWNER_ONLY_ROLES` is still `['organization_owner']` (`modules/staff-access/permissions.js:187`). **[Verified]**

## 3.4 Repository layout (current)

```text
Health-OPR/
├── AGENTS.md, README.md, Makefile, package.json (npm workspaces), eslint.config.js, redocly.yaml
├── apps/
│   ├── api/            Express API: src/{api/v1, config, core, db/migrations, integrations, modules},
│   │                   scripts (seed, org:create, platform:admin), tests (unit, integration, db/pgTAP)
│   └── web/            React app: src/{app, components, features/*, lib, mgt, ops, patient, platform, styles, test}
├── deploy/oracle/      Production/staging kit: Compose, Caddyfile, web.Dockerfile, postgres-init, scripts, systemd
├── infrastructure/     Local Docker helpers
├── e2e/                Playwright journeys (11 spec files)
├── qa/                 Newman collection, ZAP plans and accepted-alerts list
├── scripts/            ops (smoke, incident, remote) and qa (gate, sonar)
├── docs/               PROJECT_CONTEXT, spec JSON, 11 ADRs, architecture, audit (15 files), deployment,
│                       operations, openapi, qa, requirements, roadmap
└── .github/workflows/  ci.yml, qa.yml, deploy-production.yml, monitor.yml (+ Dependabot config)
```

# 4. Complete existing architecture

```mermaid
flowchart LR
  subgraph Clients
    S[Staff and employee browser]
    P[Patient browser]
    O[Operator browser /platform]
    WA[WhatsApp user]
  end
  subgraph VM["Oracle VM (one per environment) — Docker Compose"]
    C[Caddy: TLS, static sites, /api proxy]
    subgraph API["API container (Node 22, Express 5) — one process"]
      AUTH[auth, staff-access, organizations, branches, audit]
      HRS[HRS router /mgt and root]
      OPR[OPR router /ops and root]
      PLAT[platform router /platform]
      JOBS[setInterval jobs: WhatsApp sweep, expiry warnings, file retention, task reminders]
    end
    MIG[migrate one-shot]
    PG[(PostgreSQL 17, one schema, RLS forced)]
    R[(Redis: rate limits only)]
  end
  MSG91[MSG91 SMS]
  META[Meta WhatsApp Cloud API]
  S3[(S3-compatible object storage: claim files, backups)]
  S --> C
  P --> C
  O --> C
  C --> API
  WA --> META --> OPR
  API --> PG
  API --> R
  MIG --> PG
  API --> MSG91
  API --> META
  API --> S3
```

**[Verified]** `deploy/oracle/docker-compose.yml`, `Caddyfile`, `apps/api/src/api/v1/index.js`. The VM itself is **[Assumption]** (not yet created per docs).

Key structural facts **[Verified]**:

* **Composition root** `apps/api/src/api/v1/index.js` builds every service (tokens, auth, OTP, notifier, WhatsApp processor, storage), starts four interval jobs (unless `APP_ENV=test`), mounts shared routers, then mounts the HRS router at **both** `/mgt` and the root, the OPR router at **both** `/ops` and the root, and the platform router at `/platform`, according to `PRODUCT_MODE` (`all` by default).
* **Request pipeline**: request/correlation IDs → pino-http (path only, no bodies) → helmet → CORS allow-list → JSON 1 MB (raw body kept for webhook signatures) → cookie parser → `Cache-Control: no-store` → router → 404 → error envelope `{error:{code,message,product,requestId,correlationId}}`.
* **Per-request authentication** (`authentication/middleware.js`) verifies an HS256 JWT, then `loadAuthContext` re-reads session, user, organization, role assignments, the linked employee and the direct-report count, so revocation and suspension apply immediately.
* **Product gate** (`subscriptions/gate.js`) wraps `authenticate` for HRS and OPR routes and computes product access from `products`, `organization_subscriptions`, `product_agreements` and `agreement_acceptances` on every gated request.

## 4.1 Current module dependency graph (API)

Edges are `import` statements across module folders (excluding `core/` and `integrations/`). **[Verified]** by scanning `apps/api/src/modules`.

```mermaid
flowchart TB
  subgraph Shared["Shared kernel (de facto)"]
    audit
    staffaccess[staff-access]
    authentication
    subscriptions
    agreements
    organizations
  end
  subgraph HRSmod["HRS"]
    att[hr-attendance]
    leave[hr-leave]
    pay[hr-payroll]
    stat[hr-statutory]
    claims[hr-claims]
    emp[hr-employees]
    org[org-structure]
    tasks
    messages
    reminders
  end
  subgraph OPRmod["OPR"]
    patients
    clinic
    pacc[patient-accounts]
    wa[whatsapp]
    notif[notifications]
  end
  platform
  analytics
  att <--> leave
  att <--> pay
  leave --> pay
  pay --> claims
  stat --> pay
  org --> att
  leave --> messages
  pay --> messages
  tasks --> messages
  reminders --> messages
  patients --> clinic
  patients <--> pacc
  wa --> clinic
  wa --> patients
  wa --> notif
  notif --> patients
  authentication <--> staffaccess
  authentication --> subscriptions
  platform --> authentication
  platform --> subscriptions
  platform --> agreements
  platform --> organizations
  analytics -. SQL reads both products .-> HRSmod
  analytics -. SQL reads both products .-> OPRmod
  authentication -. SQL reads employees .-> HRSmod
  clinic -. SQL reads departments .-> HRSmod
```

Observations: there is **no import** from OPR into HRS or the reverse (good; the earlier "Ops imports HR date helpers" item D-1 appears resolved). The cross-product coupling is in **SQL** (shared tables), not imports: `authentication` reads `employees`, `clinic` reads `departments`, `analytics` reads both products' tables, and a foreign key ties `doctors` to `departments`. Module-level cycles exist inside HRS (`hr-attendance` ↔ `hr-leave`, `hr-attendance` ↔ `hr-payroll`) and inside OPR (`patients` ↔ `patient-accounts`), and between `authentication` and `staff-access`.

# 5. Backend architecture

## 5.1 Layering

`apps/api/src/modules/README.md` prescribes `routes → service → repository` with `*.repository.js` files "always scoped by organization_id". **[Verified]** that **no `*.repository.js` or `*.schemas.js` file exists**; SQL (Knex query builder) lives in route files and services. The largest files are `hr-payroll/routes.js` (1,174 lines), `clinic/routes.js` (974), `hr-leave/routes.js` (912), `hr-attendance/routes.js` (820). Pure calculation code is well separated (`*/calc.js`, `hr-payroll/engine.js`, `hr-statutory/calc.js`) and unit-tested.

## 5.2 API routing and versioning

* Single version `/api/v1`. No deprecation or version negotiation mechanism. **[Verified]**
* Domain prefixes `/api/v1/mgt/*` and `/api/v1/ops/*` exist **and** the same handlers are mounted at the root for backward compatibility, so every HRS/OPR route has two URLs. `/branches` is mounted three times at the root (shared ungated, inside HRS, inside OPR); the first (ungated) one always wins in `all` mode. **[Verified]** `api/v1/index.js`, `mgt.routes.js`, `ops.routes.js`.
* OpenAPI 3.1 covers 24 critical operations (`docs/openapi/healthos.yaml`) and is contract-tested. **[Doc claim + Verified file exists]**

## 5.3 Authentication and sessions

| Principal | Credential | Access token | Refresh | Revocation of access token | Label |
|---|---|---|---|---|---|
| Staff | email + password (argon2), lockout after 5 failures for 15 min | HS256 JWT, aud `healthos`, 15 min, claims `sub`, `org`, `sid` | Opaque 256-bit, SHA-256 stored, rotating, reuse detection with 10 s race grace; cookie `hos_refresh` path-scoped | **Immediate**: session row checked on every request | [Verified] |
| Employee | company code + mobile + OTP (WhatsApp, SMS fallback) | Same as staff | Same; max 2 active sessions (third revokes oldest, under user-row lock) | Immediate | [Verified] |
| Patient | phone + OTP | HS256, aud `healthos-patient`, 15 min, `sub` only | Rotating, 30 days | **Not bound to session**: logout ends refresh but an issued access token works until expiry | [Verified] |
| Platform admin | email + password, forced change | HS256, aud `healthos-platform`, 15 min, `sub` only | 7 days | Not bound to session (admin status is checked) | [Verified] |
| Tracking link | 16-char code | none | none | n/a | [Doc claim] |

All signing keys derive from the single `APP_SECRET_KEY` by string concatenation (`${secret}:patient-account`, `${secret}:platform-admin`); OTP hashes use HMAC with the same secret. There is no `kid` header and no rotation path. **[Verified]** `authentication/tokens.js`, `patient-accounts/index.js:39-41`, `platform/index.js:42-45`, `otp/index.js:84`.

CSRF: cookie endpoints require `X-Requested-With: healthos-web`; cookies are `httpOnly`, `sameSite=strict`, `secure` in production/staging. The web client keeps the access token in memory only. **[Verified]** `authentication/middleware.js`, `apps/web/src/lib/api-client.js:17-28`.

## 5.4 Multi-tenancy and RLS

* Every tenant table has `organization_id`; RLS is enabled **and forced**; the canonical policy is `rls_bypass = 'on' OR organization_id = current_organization_id` for both `USING` and `WITH CHECK`. **[Verified]** `…0001_tenancy_foundation.js:21,132-141`, `…0020_canonical_tenant_policies.js`.
* `withTenant(db, orgId, fn)` opens a transaction and sets the two settings transaction-locally (safe with transaction poolers). `withSystem(db, fn)` sets `app.rls_bypass = on`. **[Verified]** `core/db.js`.
* The API refuses to start in production/staging as a superuser or `BYPASSRLS` role. **[Verified]** `server.js`.
* `withSystem` call sites: 58 across 13 files — platform (21), patient-accounts (11), agreements (6), authentication (5), whatsapp (3), subscriptions (3+2 jobs), reminders (2), retention, organizations, portal, clinic, employee-login. **[Verified]**
* Composite tenant foreign keys `(organization_id, id)` were added for newer tables (migration 18). **[Verified]**
* Doc claim: 55 of 57 tenant tables forced; two platform-level exceptions by design; pgTAP checks this in CI. **[Doc claim]**

## 5.5 Authorization (RBAC)

Roles are code-defined (`staff-access/permissions.js`): `organization_owner`, `organization_admin` (all permissions), `clinic_manager`, `hr_manager`, `payroll_manager`, `department_manager`, `team_leader`, `finance_manager`, `receptionist`, `doctor`, `nurse`, `employee`. Role assignments can be organization-wide (`branch_id NULL`) or per branch. Object-level rules (own department, own reports, own queue, own requests) are in handlers; `route-authorization.test.js` asserts that every route has a guard. **[Verified]** Permissions are global across products (one flat permission set); there is no product namespace and no attribute-based policy engine. **[Verified]**

## 5.6 Business logic, transactions and idempotency

* Booking locks the doctor row; one active booking per patient/doctor/day; `Idempotency-Key` re-checked under the lock (bug fixed in Q5). **[Doc claim + Verified tests exist]**
* Claims and loans: row locks, `ON CONFLICT DO NOTHING` for parallel retries, `409 IDEMPOTENCY_KEY_REUSED` across employees. **[Doc claim]**
* Payroll: engine in BigInt paise; approved runs immutable by triggers; separate prepare/approve/pay permissions. **[Verified]** `hr-payroll/engine.js`, migration 5.

## 5.7 Errors and validation

zod v4 at route boundaries (`core/validate.js`), `AppError(status, CODE, message)`, uniform envelope, no stack traces to clients, SQLSTATE logged as `sqlState` because `*.code` is redacted. **[Verified]** `core/middleware.js`, `core/errors.js`.

## 5.8 Background jobs

| Job | Interval | Scope | Where |
|---|---|---|---|
| `whatsapp_retry_sweep` | 1 min | all tenants (`withSystem`) | in every API process |
| `subscription_expiry_warnings` | 15 min | all tenants | in every API process |
| `claim_attachment_retention` | 60 min | all tenants, deletes object-storage files | in every API process |
| `task_deadline_reminders` | 60 min | all tenants | in every API process |

All four start whenever `APP_ENV !== 'test'`, **regardless of `PRODUCT_MODE`**, with no distributed lock; correctness relies on each job being idempotent. Failures are counted and logged at `fatal` with `alert: 'background_job_failing'` after 3 consecutive failures; `/health/ready` reports `backgroundJobs: failing`. **[Verified]** `api/v1/index.js`, `core/jobs.js`.

## 5.9 Integrations

Adapters under `integrations/`: SMS (`msg91`, `console`, `memory`), WhatsApp (`meta`, `console`, `memory`), storage (S3-compatible, `local`). Outbound HTTP calls use a 10 s `AbortSignal.timeout`. Inbound WhatsApp is durable (event rows deduplicated by message ID, processed after acknowledgement, retried by the sweep). Outbound appointment notifications are **not** durable (in-memory promise set, drained on shutdown). **[Verified]** `integrations/*/index.js`, `notifications/index.js:40-50`, `whatsapp/routes.js:23,103-111`.

## 5.10 Logging and observability

pino JSON logs with redaction paths, request and correlation IDs, minimal request serialization (method, path, status). No metrics endpoint, no tracing, no error-tracking service, no central log store; in production logs go to Docker's `json-file` driver on the VM. An external GitHub Actions `Monitor` workflow polls smoke checks twice an hour and opens an issue/Telegram alert on failure. **[Verified]** `core/logger.js`, `app.js`, `deploy/oracle/docker-compose.yml`, `.github/workflows/monitor.yml` (cron `7,37 * * * *`).

# 6. Frontend architecture

* **One codebase, several shells** **[Verified]**: `app/` (combined staff/employee app, also hosts `/platform` and `/invite`), `mgt/` and `ops/` (product-only shells), `patient/` (patient website), `platform/` (console). `Root.jsx` lazy-loads the surface; Vite modes produce `dist`, `dist-mgt`, `dist-ops`, `dist-patient`, `dist-platform`.
* **Deployed**: only `dist` (staff) and `dist-patient` are copied into the Caddy image; the `mgt`, `ops` and `platform` builds are built in CI but not deployed. **[Verified]** `deploy/oracle/web.Dockerfile:15-29`.
* **Routing**: react-router; features organized under `src/features/<feature>`; largest page modules 700–1,336 lines (`PayrollPages.jsx`). **[Verified]**
* **Data**: TanStack Query through `src/lib/api-client.js`; access token in memory, refresh via cookie with the CSRF header; on main a failed refresh (including 502/503/504) signs the user out — fixed on `demo2` only. **[Verified]**
* **Product separation**: navigation hides products that were never subscribed (based on `/auth/me` product access); the API still answers reads for them on `main` (F-10).
* **Design system**: Tailwind 4 tokens in `styles/index.css` ("Sunset Arcade"), shared primitives in `components/ui.jsx`; no separate package. **[Verified]**
* **Security headers**: strict CSP (`script-src 'self'`), HSTS, frame DENY, per-site Permissions-Policy (geolocation only on the staff site). **[Verified]** `Caddyfile`.
* **Tests**: Vitest screen tests replaying recorded API responses (82 % line coverage claimed), 35 Playwright journeys with axe checks. **[Doc claim]**

# 7. Database architecture

* **One database, one schema (`public`), 32 migrations, 73 tables.** **[Verified]**
* Conventions: UUID keys (`gen_random_uuid()`), `timestamptz`, `numeric` money returned as strings, `date` returned as `YYYY-MM-DD` strings (type parser override). **[Verified]** `core/db.js`.
* Append-only/immutability triggers: audit logs, consents, agreement acceptances, subscription history, claim repayments, approved payroll and statutory rules (nine guards per docs). **[Verified in migrations / Doc claim for count]**
* Ownership today is implicit. Table groups by owning module (proposed owner in brackets):

| Group | Tables (examples) | Proposed owner |
|---|---|---|
| Tenancy and identity | organizations, branches, users, user_role_assignments, auth_sessions, user_invites, audit_logs | platform / identity |
| Platform | platform_admins, platform_sessions, platform_audit_logs, products, product_modules, organization_subscriptions, subscription_history, product_agreements, agreement_acceptances, subscription_notifications | platform |
| HRS | departments, designations, shifts, holidays, employees, otp_challenges, attendance_*, leave_*, payroll_*, salary_*, pay_policies, statutory_rules, employee_statutory, employee_messages*, tasks, task_*, employee_claims, claim_repayments, claim_attachments, employee_device_registrations, shift_change_requests, profile_update_requests | hrs |
| OPR | patient_settings, privacy_notice_versions, contacts, patients, contact_patient_links, consents, patient_duplicate_flags, data_principal_requests, doctors, doctor_schedules, doctor_time_off, appointments, queue_counters, queue_entries, patient_accounts*, whatsapp_*, notification_log | opr |

* **Cross-product references** **[Verified]**: `doctors.department_id → departments (organization_id, id)` (migrations 17/18); `doctors.user_id` and many `*_by_user_id` columns → `users`; `employees.user_id` → `users`; `authentication` reads `employees`.
* Transactions: `withTenant` always opens a transaction, so every request is at least one transaction; the product gate adds a second one. Default isolation is READ COMMITTED with explicit row locks where invariants matter. **[Verified]**
* Pool: Knex `pool: { min: 0, max: 10 }` for the API. **[Verified]** `apps/api/knexfile.js`.
* Performance tuning, `EXPLAIN` evidence and load tests: none yet (QA phase Q7 postponed until staging exists). **[Doc claim]**

# 8. Security architecture

Strengths **[Verified]**: argon2 password hashing with timing equalization for unknown emails; per-account lockout; rotating refresh tokens with reuse detection; per-request session check for staff; strict cookies and CSRF header; tenant isolation in two layers; startup refusal of superuser roles; database TLS with `verify-full` on the Oracle kit; no secrets in `VITE_*`; redaction of OTPs, passwords, tokens and statutory identifiers in logs; webhook signature verification over the raw body; rate limiting for logins, OTP and public routes; strict CSP. CI runs gitleaks, Trivy (digest-pinned image), npm audit, Semgrep project rules, ZAP active scan on throwaway stacks. **[Verified workflows]**

Gaps are listed with evidence in §11 (F-02 to F-06, F-10, F-16, F-29, F-30).

# 9. Integration architecture

| Integration | Direction | Pattern | Durability | Label |
|---|---|---|---|---|
| MSG91 SMS (OTP, appointment, message alert, expiry) | out | Adapter, synchronous HTTP, 10 s timeout | OTP inside DB transaction (rolled back on failure); others best-effort | [Verified] |
| Meta WhatsApp Cloud API | out | Adapter; templates and text | Best-effort | [Verified] |
| Meta WhatsApp webhook | in | Signature check, store event, ack, process with `setImmediate`, retry sweep each minute | Durable (inbox) | [Verified] |
| S3-compatible storage | out | Adapter, presigned URLs, retention job | Metadata in DB, files in bucket | [Verified] |
| HRS ↔ OPR "integration contracts" (employee sync, branch sync, leave → doctor time-off) | internal | Documented in `docs/architecture/integration-contracts.md` | **Not implemented** (no outbox, no event code) | [Verified absent] |
| Billing / payment provider | — | Not built | — | [Verified absent] |

# 10. Infrastructure architecture

* **Local**: `docker-compose.yml` (PostgreSQL, Redis bound to 127.0.0.1), `make up/migrate/dev`. **[Verified]**
* **Production/staging kit** `deploy/oracle`: Caddy (automatic HTTPS for `APP_DOMAIN` and `PATIENT_DOMAIN`), `api`, one-shot `migrate` (the only migration runner), PostgreSQL 17 with TLS (private CA from `make-db-certs.sh`), Redis 7.4; only Caddy publishes ports; app DB role `NOSUPERUSER NOCREATEDB NOBYPASSRLS`. **[Verified]**
* **Backups**: nightly `pg_dump --format=custom` at 02:15 IST via systemd timer, local copy plus an `age`-encrypted off-server copy; monthly restore drill compares tables, row counts, RLS policies and latest migration. No WAL archiving, no replica. **[Verified]** `scripts/backup.sh`, `restore-drill.sh`, `systemd/`.
* **Deploy**: `deploy-production.yml` (manual, tag on `main`, confirm input, allow-listed deployers) runs `update.sh` remotely, which backs up, **checks out the tag and builds the images on the server**, starts the stack, waits for HTTPS health and rolls back automatically unless migrations changed. Staging deploys from `qa` after CI. **[Verified]**
* **CI** (`ci.yml` + reusable `qa.yml`): lint/format, unit tests per product, builds of all surfaces, services job (migrations, integration tests on PostgreSQL 17 + Redis 7), Playwright, npm audit, Trivy, Semgrep, gitleaks, `deploy-kit` (production stack + backup + restore drill + image scan), `staging-kit`, contract tests, Newman, ZAP, SonarQube, final `QA gate`. **[Verified]**
* **Monitoring**: GitHub Actions `Monitor` smoke checks every 30 minutes; `healthos-health.timer` on the VM; Telegram/GitHub email alerts. **[Verified]**
* **Hosting facts not visible to the audit**: VM shape, region, OCI networking, DNS, bucket, budget alerts. **[Assumption]**

\newpage

# 11. Architecture weaknesses and risk register

## 11.1 Summary register

| ID | Finding | Area | Severity | Likelihood | Immediate? | Migration difficulty |
|---|---|---|---|---|---|---|
| F-01 | `demo2` product and security fixes not on `main` | Release | High | Certain | **Yes** | Low |
| F-02 | An organization admin can reset another admin's password or disable them | Security | High | Medium | **Yes** | Low |
| F-03 | RLS bypass is a session setting the application role can set itself | Tenancy | Medium | Low | No | Medium |
| F-04 | No MFA for platform admins or owners; console on the tenant app's origin | Security | High | Medium | **Yes** (before go-live) | Medium |
| F-05 | One root secret for all tokens and OTP HMACs; no key ID or rotation | Security | Medium | Low | Before go-live | Medium |
| F-06 | Patient and platform access tokens survive logout for up to 15 min | Security | Low | Medium | No | Low |
| F-07 | Identity is per-tenant; email globally unique; no multi-organization membership | Identity | High (strategic) | Certain | No | High |
| F-08 | Authentication reads HRS `employees` on every request | Coupling | Medium | Certain | No | Medium |
| F-09 | 8+ queries and 2 transactions per gated request for auth and entitlement | Performance | Medium | Medium at scale | No | Low |
| F-10 | Entitlement gate allows reads of never-purchased products and fails open if the product row is missing | Entitlement | Medium | Medium | **Yes** (via F-01) | Low |
| F-11 | Every HRS/OPR route mounted twice; `/branches` three times | API design | Low | Certain | No | Low |
| F-12 | Background jobs run in every API process, in every `PRODUCT_MODE`, without locks | Reliability | Medium | Medium | Before scale-out | Medium |
| F-13 | SMS/WhatsApp calls inside DB transactions with a 10-connection pool | Reliability | Medium | Medium | Before go-live | Low |
| F-14 | Bulk SMS alerts sent sequentially inside the HTTP request | Reliability | Medium | Medium | Before go-live | Low |
| F-15 | Appointment notifications are in-memory fire-and-forget (no outbox) | Reliability | Medium | Medium | Before go-live | Medium |
| F-16 | Rate limiter fails open; no global cap on patient OTP SMS | Security/cost | Medium | Medium | Before go-live | Low |
| F-17 | Cross-product FK `doctors → departments`; broken "decoupled DB" fallback | Coupling | Low | Low | No | Medium |
| F-18 | Module dependency cycles inside HRS, OPR and auth | Maintainability | Low | Certain | No | Medium |
| F-19 | Documented repository layer not implemented; SQL in 1,000-line route files | Maintainability | Medium | Certain | No | Medium |
| F-20 | `analytics` module spans both products | Coupling | Low | Certain | No | Low |
| F-21 | Single VM with co-located DB; nightly dump only (RPO ≤ 24 h, no PITR) | Data safety | **High** | Medium | **Yes** (before real data) | Medium |
| F-22 | Production images are built on the server, not promoted from CI | Release | Medium | Medium | Before go-live | Low |
| F-23 | Deploys restart the only API container; migration rollback is manual | Availability | Medium | Medium | No | Medium |
| F-24 | No metrics, tracing, central logs or error tracking | Observability | Medium | Certain | Before go-live | Low |
| F-25 | No load or capacity testing; live screens poll every 5 s | Performance | Medium | Medium | Before scale-up | Low |
| F-26 | Architecture docs contradict the code and each other | Documentation | Low | Certain | No | Low |
| F-27 | Demo maintained as a long-lived fork; accidental merge already happened once | Process | Medium | Medium | **Yes** | Low |
| F-28 | `mgt`/`ops`/`platform` web builds built but never deployed | Build | Low | Certain | No | Low |
| F-29 | Patients visible to all branches of a hospital | Privacy | Low–Medium | Certain | Owner decision | Medium |
| F-30 | Login failure counter race; lockout reveals that an email exists | Security | Low | Low | No | Low |

Severities are the auditor's judgement for a healthcare SaaS holding patient and payroll data in India (DPDP Act 2023). None of the findings shows a working cross-tenant data leak; the two-layer isolation design held up under review.

## 11.2 Detailed findings

### F-01 — `demo2` contains product and security fixes that `main` lacks

1. **Location**: branches `demo2` vs `main`; `CHANGES-FOR-MAIN.md` (on `demo2` only).
2. **Evidence [Verified]**: `CHANGES-FOR-MAIN.md` lists commits `0cf21a9`, `79ef54b`, `57b871f`, `c7f6ff0`, `7f44c44` and the web part of `9557b61` as "port to main". None of their subjects appears in `git log origin/main`. `main` still has `OWNER_ONLY_ROLES = ['organization_owner']` (`modules/staff-access/permissions.js:187`) and the old gate without `next('router')` (`modules/subscriptions/gate.js`).
3. **Why it matters**: owner-approved behaviour (invisible products, tighter roles, owner approval of large loans) and a security fix exist only in a demo deployment. The production branch would ship without them.
4. **Severity / likelihood**: High / certain (it is the current state).
5. **Recommendation**: follow the procedure already written in `CHANGES-FOR-MAIN.md`: branch from `main`, cherry-pick the five commits, port the web part of `9557b61` by hand, keep `main`'s copies of demo-only files, run the full pre-merge checks, open a PR into `qa`, then release to `main`. Do not merge `demo2`.
6. **Difficulty**: Low (2–4 days including conflict resolution with the QA-era test changes on `main`).
7. **Immediate**: Yes.

### F-02 — Organization admin can take over another admin account

1. **Location**: `apps/api/src/modules/staff-access/users.routes.js:167-200` (PATCH status) and `:264-300` (reset-password); `permissions.js:187-199`.
2. **Evidence [Verified]**: only an owner target is protected (`ownerTarget && … !roleKeys.includes('organization_owner')` → 403; "Only an organization owner can reset an owner's password"). An `organization_admin` holds `users.manage`, so it can reset another admin's password (receiving the temporary password) or disable them, and `canAssignRole` lets an admin grant `organization_admin` to anyone.
3. **Why**: a compromised or malicious admin can impersonate a peer, which defeats audit attribution and the four-eyes separation of payroll approval.
4. **Severity / likelihood**: High / medium (insider or one stolen admin password).
5. **Recommendation**: port `79ef54b` (admins cannot create admins; admins cannot disable or reset other admins). Longer term: privileged actions on privileged accounts require owner approval plus re-authentication (step-up MFA, §18).
6. **Difficulty**: Low.
7. **Immediate**: Yes.

### F-03 — The RLS bypass is controlled by the same role it protects against

1. **Location**: `…0001_tenancy_foundation.js:21` (`BYPASS = coalesce(current_setting('app.rls_bypass', true), '') = 'on'`), `core/db.js` (`withSystem`).
2. **Evidence [Verified]**: every tenant policy is `BYPASS OR organization_id = current_setting(...)`. The application role can run `set_config('app.rls_bypass','on', true)` itself.
3. **Why**: RLS protects against forgotten `WHERE organization_id` filters (its stated purpose in ADR 0004), but not against any SQL the application role can be made to run (a future injection bug, a compromised dependency). With 58 `withSystem` call sites, including the platform console and cross-tenant jobs, the bypass path is wide. The repository has no string-interpolated `raw()` SQL today (checked), so the current exposure is low.
4. **Severity / likelihood**: Medium / low.
5. **Recommendation [Proposed]**: (a) a second database role `healthos_system` with `BYPASSRLS`, used only by a dedicated small pool for pre-tenant lookups, jobs and the console; (b) change policies to `organization_id = current_setting(...)` only, so the application role cannot bypass at all; (c) replace the most common pre-tenant lookups (login by email, refresh-token hash, organization by code) with narrow `SECURITY DEFINER` functions owned by the system role. Do it per table family with pgTAP tests.
6. **Difficulty**: Medium (touches every policy; expand/contract per migration).
7. **Immediate**: No — schedule in Phase 5.

### F-04 — No multi-factor authentication for the most powerful accounts

1. **Location**: `modules/platform/index.js` (login, tokens), `modules/authentication/auth.service.js` (staff login).
2. **Evidence [Verified]**: no TOTP/WebAuthn/MFA code in the repository (`grep -i "mfa|totp|webauthn"` finds nothing relevant). The console is served from the staff site under `/platform` (`Caddyfile`, `deploy/oracle/web.Dockerfile`), sharing an origin with the tenant app.
3. **Why**: a platform admin can onboard, suspend and see every hospital; an owner can approve payroll and read every patient. Password-only access to these roles in a healthcare SaaS is the most likely path to a serious breach. Sharing an origin means any future XSS in the large staff app runs in the console's origin (the strict CSP reduces but does not remove this).
4. **Severity / likelihood**: High / medium.
5. **Recommendation**: TOTP (RFC 6238) or WebAuthn for platform admins (mandatory), owners and admins (mandatory), others optional; recovery codes; step-up re-authentication for payroll approval, role changes and console suspensions. Serve the console on its own host (`console.<domain>`), optionally IP-restricted in Caddy.
6. **Difficulty**: Medium.
7. **Immediate**: before real customer data.

### F-05 — Single root secret, no key identifiers

1. **Location**: `authentication/tokens.js`, `patient-accounts/index.js:39-41,109`, `platform/index.js:42-45`, `otp/index.js:84`.
2. **Evidence [Verified]**: all HS256 keys and OTP HMAC keys are `APP_SECRET_KEY` or `APP_SECRET_KEY + ':suffix'`; tokens carry no `kid`.
3. **Why**: rotating the secret signs out every user of every kind at once and invalidates outstanding OTPs; a leak of one value compromises every token type; symmetric keys cannot be handed to a separately deployed product without giving it the power to mint tokens.
4. **Severity**: Medium / low.
5. **Recommendation**: derive per-purpose keys with HKDF; add `kid`; keep a current and a previous key; when products deploy separately (Phase 8), move access tokens to EdDSA (Ed25519) with a JWKS endpoint so verifiers cannot sign (ADR-E).
6. **Difficulty**: Medium.
7. **Immediate**: before go-live (cheap to do before there are users).

### F-06 — Patient and platform access tokens are not bound to a session

1. **Location**: `patient-accounts/index.js:68-90`, `platform/index.js:216-233`.
2. **Evidence [Verified]**: tokens carry only `sub`; middleware checks the account/admin status but not a session row, unlike staff tokens (`sid` checked per request).
3. **Why**: after logout or a "sign out everywhere", an exfiltrated access token keeps working until expiry (15 min).
4. **Severity**: Low / medium.
5. **Recommendation**: include `sid` and check `revoked_at`, as for staff.
6. **Difficulty**: Low.

### F-07 — Identity is tenant-scoped

1. **Location**: `…0001_tenancy_foundation.js:53-67` (`users.organization_id NOT NULL`, `CREATE UNIQUE INDEX users_email_unique ON users (lower(email))` with the comment "Staff email is globally unique so login needs no organization picker (pilot decision)").
2. **Evidence [Verified]**: a user row has one organization; the global unique email prevents a second row in another organization.
3. **Why**: a consultant doctor who works in two hospitals, a group of hospitals with shared HR, an accountant serving several clients, Suntek support staff — none can be modelled. SSO across products and companies (a stated goal) needs a person-level identity with memberships.
4. **Severity**: High (strategic) / certain.
5. **Recommendation**: §18 identity model (global `identities`, `memberships`, organization switcher), introduced by expand/contract with a backfill of one identity and one membership per existing user (Phase 5).
6. **Difficulty**: High.
7. **Immediate**: No; design now, before the first multi-hospital customer.

### F-08 — Authentication depends on HRS tables

1. **Location**: `auth.service.js:384-399` (`trx('employees')… reporting_manager_id … count`), `employee-login.js:33,153`.
2. **Evidence [Verified]**: every authenticated request loads the linked employee and counts direct reports; `departmentScope` and `isManager` are computed in the identity layer.
3. **Why**: an OPR-only hospital still depends on HRS schema; identity cannot be deployed or changed independently; the per-request cost grows with HR data.
4. **Severity**: Medium.
5. **Recommendation**: identity returns identity, membership and roles only; HRS resolves its own "employee context" (employee id, department scope, manager flag) in an HRS middleware, cached per request.
6. **Difficulty**: Medium.

### F-09 — Per-request authentication and entitlement cost

1. **Location**: `auth.service.js` `loadAuthContext` (session+user+org join, role assignments, employee, report count), `subscriptions/access.js` `organizationAccess` (products, subscriptions, published agreements, acceptances), each in its own `withTenant` transaction.
2. **Evidence [Verified]**: at least 8 queries and 2 transactions before any business query on a gated route; the Knex pool is 10 connections.
3. **Why**: at a few hundred concurrent users with 5-second polling screens, this overhead dominates database load.
4. **Severity**: Medium / medium at scale.
5. **Recommendation**: compute entitlements once per request from a cached snapshot (in-process LRU with 30–60 s TTL plus invalidation on `subscription.changed`), fold the auth queries into one round trip, measure with the load tests in §20.
6. **Difficulty**: Low.

### F-10 — Entitlement gate reads and fail-open

1. **Location**: `subscriptions/gate.js` (`if (!access || access.writable || SAFE_METHODS.has(req.method)) return next();`).
2. **Evidence [Verified]**: `GET` requests pass for `no_subscription`, and any request passes when `productAccess` returns `null` (product row missing or renamed).
3. **Why**: an HRS-only customer can read OPR endpoints (normally empty, but not after a cancelled subscription), and a data error in `products` silently opens the product. The owner already decided "not purchased = does not exist" (implemented on `demo2`).
4. **Severity**: Medium.
5. **Recommendation**: port `0cf21a9`; make a missing product row fail closed (403/404) and alert.
6. **Difficulty**: Low.
7. **Immediate**: Yes, with F-01.

### F-11 — Duplicate route mounting

1. **Location**: `api/v1/index.js` (`router.use('/mgt', mgtRouter); router.use(mgtRouter);` and the same for OPR), `mgt.routes.js` and `ops.routes.js` each mount `/branches`.
2. **Evidence [Verified]**. 3. **Why**: two URLs per operation, a third ungated `/branches` that shadows the product-gated ones, error `product` tagging that depends on the URL used, and double the surface for authorization tests and API consumers.
4. **Severity**: Low.
5. **Recommendation**: pick the canonical form (recommended: `/api/v1/hrs/...`, `/api/v1/opr/...`, `/api/v1/platform/...`, `/api/v1/identity/...`), keep root aliases behind a `Deprecation` header for one release, update the web client, then remove. Mount shared routers once.
6. **Difficulty**: Low.

### F-12 — In-process interval jobs

1. **Location**: `api/v1/index.js` (`startIntervalJob` ×4), `core/jobs.js`.
2. **Evidence [Verified]**: every API process starts all four jobs; no advisory lock or leader election; they start even when `PRODUCT_MODE=mgt` (the WhatsApp sweep) or `ops` (task reminders).
3. **Why**: horizontal scaling multiplies job runs; long jobs share the event loop and the 10-connection pool with requests; a crash loop of the API stops all jobs; jobs cannot be deployed or scaled separately.
4. **Severity**: Medium.
5. **Recommendation**: a separate `worker` process (same image, different command) using a PostgreSQL job queue (ADR-B) with `SELECT … FOR UPDATE SKIP LOCKED`, scheduled jobs guarded by `pg_try_advisory_lock`, per-product job registration.
6. **Difficulty**: Medium.

### F-13 — Provider calls inside database transactions

1. **Location**: `otp/index.js:93-147` (`issue()` runs inside the caller's tenant transaction and calls `delivery.send` → SMS/WhatsApp), `patient-accounts/index.js:153-200` (SMS inside `withSystem`), `patient-accounts/phone-change.js:143`.
2. **Evidence [Verified]**: comments state the design intent ("Throwing rolls back the challenge"); provider timeouts are 10 s; pool max 10.
3. **Why**: if MSG91 or Meta slows down, ten concurrent sign-ins hold every connection for up to 10 s and the whole API (both products) stalls.
4. **Severity**: Medium / medium (morning check-in peaks).
5. **Recommendation**: commit the challenge as `pending`, call the provider outside the transaction, mark `sent`/`failed`; or enqueue the send and return immediately.
6. **Difficulty**: Low.

### F-14 — Bulk SMS inside the request

1. **Location**: `messages/index.js:239-260`.
2. **Evidence [Verified]**: `for (const r of result.recipients) await sms.sendMessageAlert(...)` then a second transaction to store statuses.
3. **Why**: a message to 800 employees means up to 800 sequential HTTP calls before the response; proxies time out; a retry re-sends; partial results are lost if the process dies.
4. **Severity**: Medium.
5. **Recommendation**: one outbox row per recipient, delivered by the worker with rate limiting and retries; the API returns `202` with a delivery-status endpoint.
6. **Difficulty**: Low.

### F-15 — Non-durable appointment notifications

1. **Location**: `notifications/index.js:40-50` (`inFlight` Set, `drain()`), called after the booking commits.
2. **Evidence [Verified]**. 3. **Why**: a restart or crash between commit and send loses the confirmation; there is no retry for transient provider errors.
4. **Severity**: Medium.
5. **Recommendation**: transactional outbox (§16.3): the booking transaction inserts `appointment.booked.v1` into `messaging.outbox`; the worker delivers, with idempotency on `(event_id, channel)`.
6. **Difficulty**: Medium.

### F-16 — Rate limiting fails open; SMS pumping

1. **Location**: `core/rate-limit.js` (catch → `next()`), `patient-accounts/index.js:118-136,153-180`.
2. **Evidence [Verified]**: when Redis is unavailable every limit is skipped; patient OTP has a per-phone throttle in the database but no per-IP or global cap in the database.
3. **Why**: SMS pumping to many numbers (cost and DLT reputation) during a Redis outage.
4. **Severity**: Medium.
5. **Recommendation**: fail closed for OTP-sending routes; add a database or in-process fallback limiter; a global daily SMS budget per organization and for the patient site, with an alert.
6. **Difficulty**: Low.

### F-17 — Cross-product foreign key and a broken fallback

1. **Location**: migrations 17/18 (`doctors (organization_id, department_id) REFERENCES departments`), `clinic/routes.js:104-115`.
2. **Evidence [Verified]**: the code catches `42P01` ("table does not exist") inside a Knex transaction and continues; in PostgreSQL the transaction is already aborted at that point, so the next query (`users`) fails with `25P02`.
3. **Why**: OPR cannot run without HRS tables; the fallback suggests a decoupling that does not work.
4. **Severity**: Low.
5. **Recommendation**: owner decision (§24 Q-6): either OPR owns "clinical departments", or OPR stores an HRS department reference without FK, kept in sync by `hrs.department.*` events. Remove the try/catch.
6. **Difficulty**: Medium.

### F-18 — Module cycles

1. **Location**: `hr-attendance → hr-leave/service.js` and `hr-leave → hr-attendance/calc.js`; `hr-attendance → hr-payroll/lock.js` and `hr-payroll → hr-attendance/service.js`; `patients ↔ patient-accounts`; `authentication ↔ staff-access`.
2. **Evidence [Verified]** import scan. 3. **Why**: modules cannot be tested, owned or extracted separately; changes ripple.
4. **Severity**: Low.
5. **Recommendation**: extract a `period-lock` capability (payroll-owned interface that attendance and leave call), move `passwords.js` into identity, invert `patients → patient-accounts` via an interface; enforce with dependency-cruiser in CI.
6. **Difficulty**: Medium.

### F-19 — Layering convention not implemented

1. **Location**: `apps/api/src/modules/README.md` vs actual files.
2. **Evidence [Verified]**: zero `*.repository.js`; SQL in route files of 800–1,174 lines.
3. **Why**: tenant filters are applied by hand in hundreds of places; business rules and HTTP concerns are mixed; reuse from workers/events means calling route-file functions.
4. **Severity**: Medium.
5. **Recommendation**: migrate module by module, starting with payroll and clinic: `api/` (routes, schemas), `application/` (use cases, transactions), `domain/` (calc, engine), `infrastructure/` (repositories receiving a tenant-scoped `trx`).
6. **Difficulty**: Medium (mechanical, high test coverage helps).

### F-20 — Analytics spans products

1. **Location**: `modules/analytics/index.js` (573 lines; `sections = ['workforce','clinic','owner']`, mounted once in each product router with a section filter).
2. **Evidence [Verified]**. 3. **Why**: the owner dashboard couples both products' schemas; no read model.
4. **Severity**: Low.
5. **Recommendation**: per-product analytics queries; the owner dashboard becomes a composition (BFF) that calls each product's summary query, or reads a reporting schema fed by events.
6. **Difficulty**: Low.

### F-21 — Single VM, nightly dumps only

1. **Location**: `deploy/oracle/docker-compose.yml` (DB on the same host), `scripts/backup.sh` (`pg_dump` nightly), `docs/PROJECT_CONTEXT.md` §12 (owner decision 2026-11-22).
2. **Evidence [Verified]**: no WAL archiving, no streaming replica, no second VM.
3. **Why**: the recovery point is up to 24 hours of appointments, attendance and payroll; a disk or VM loss is a full outage until a new VM is built and a dump restored (recovery time not measured on real hardware yet). Oracle Always Free capacity is also subject to provider reclamation/availability policies **[Assumption — verify with Oracle terms]**.
4. **Severity**: High / medium.
5. **Recommendation**: (now) continuous WAL archiving with pgBackRest or WAL-G to the off-server bucket, encrypted, PITR tested monthly; RPO ≤ 5 min. (Scale-up) separate DB VM or managed PostgreSQL in an Indian region, and a warm standby.
6. **Difficulty**: Medium.
7. **Immediate**: before real data.

### F-22 — Build on the server

1. **Location**: `deploy/oracle/scripts/update.sh` ("check out the commit, build images tagged with it"), `deploy-production.yml:69`.
2. **Evidence [Verified]**. 3. **Why**: the running image is not the one scanned and tested in CI (base images and `npm ci` can resolve differently); builds consume the production VM's CPU/RAM during deploy.
4. **Severity**: Medium.
5. **Recommendation**: build once in CI, push to a registry (GHCR or OCI Registry), sign (cosign) and record the digest; deploy by digest; Trivy-scan that digest.
6. **Difficulty**: Low.

### F-23 — Deploy downtime and migration rollback

1. **Location**: `update.sh`, `rollback.sh`; one `api` service in Compose.
2. **Evidence [Verified]**: recreating the single API container drops in-flight requests; automatic rollback is disabled when migrations changed.
3. **Why**: every release is a short outage; a bad migration needs manual intervention at the worst time.
4. **Severity**: Medium.
5. **Recommendation**: two API replicas behind Caddy with health-based load balancing and a rolling restart; expand/contract migrations only (no destructive change in the same release as the code that stops using a column), so the previous release always runs on the new schema.
6. **Difficulty**: Medium.

### F-24 — Observability

1. **Location**: `core/logger.js`, Compose logging driver, `monitor.yml`.
2. **Evidence [Verified]**: logs only on the VM; no metrics/tracing/error tracking.
3. **Why**: no latency or error-rate visibility per product, no alert on rising 5xx, no way to follow a request across API → worker → provider.
4. **Severity**: Medium.
5. **Recommendation**: OpenTelemetry SDK (traces + RED metrics), a `/metrics` endpoint, logs shipped by Grafana Alloy or Vector to a hosted backend with an India/acceptable data region, or a small self-hosted Prometheus + Loki + Grafana on a second VM; Sentry-compatible error tracking without request bodies.
6. **Difficulty**: Low.

### F-25 — Capacity unknown

1. **Location**: QA Q7 postponed (`docs/PROJECT_CONTEXT.md`); web live screens poll every 5 s (queue) and 15 s (dashboard).
2. **Evidence [Doc claim / Verified polling in web]**. 3. **Why**: no number exists for how many hospitals one VM supports.
4. **Severity**: Medium.
5. **Recommendation**: k6 scenarios in §20 against staging; add `ETag`/`If-None-Match` to polling endpoints; Server-Sent Events later if polling dominates.
6. **Difficulty**: Low.

### F-26 — Documentation drift

1. **Location**: `docs/architecture/target-deployment-topology.md` and `suntek-ecosystem-phase-0-audit.md` (Render services), `integration-contracts.md` (contracts not implemented), `docs/PROJECT_CONTEXT.md` (states both "No staging environment exists" and that a staging VM is decided), `modules/README.md` (repository layer).
2. **Evidence [Verified]**. 3. **Why**: a new team will be misled; AGENTS.md tells agents to trust these files.
4. **Severity**: Low.
5. **Recommendation**: mark superseded documents with a banner pointing to this specification and the ADRs; keep `PROJECT_CONTEXT.md` as the single status file.
6. **Difficulty**: Low.

### F-27 — Demo as a long-lived fork

1. **Location**: `demo2` (26 unique commits), PR #32/#33.
2. **Evidence [Verified]**. 3. **Why**: every demo fix must be ported by hand (F-01); the demo drifts from the product the customer will get; an accidental merge already happened.
4. **Severity**: Medium.
5. **Recommendation**: turn the demo into configuration of `main`: a `deploy/demo` overlay (hosting files), `DEMO_MODE` feature flags (on-screen codes, nightly reset) and a demo seed package; deploy a release tag of `main` to the demo. Protect `main` (required `QA gate`, no direct pushes, linear history) and `demo2` (PR only). Retire `demo2` once the overlay exists — owner decision (§24 Q-1).
6. **Difficulty**: Low–Medium.

### F-28 — Unused web builds

1. **Location**: `apps/web/package.json` (`build:mgt`, `build:ops`, `build:platform`), `web.Dockerfile` (copies `dist` and `dist-patient` only).
2. **Evidence [Verified]**. 3. **Why**: CI time and code paths that nobody runs in production.
4. **Severity**: Low.
5. **Recommendation**: either deploy the console build on its own host (F-04) and drop `mgt`/`ops` shells in favour of the product packages in the unified shell (§14), or document them as future.
6. **Difficulty**: Low.

### F-29 — Patients are organization-wide

1. **Location**: `docs/PROJECT_CONTEXT.md` §13 ("Patients are visible to all branches of a hospital"); patient queries scope by organization, not branch.
2. **Evidence [Doc claim, consistent with code reviewed]**. 3. **Why**: multi-branch hospital groups may need branch-level confidentiality under DPDP purpose limitation.
4. **Severity**: Low–Medium.
5. **Recommendation**: owner/legal decision (§24 Q-7); if needed, an ABAC rule "patient registered at branch X or has an appointment at a branch in scope".
6. **Difficulty**: Medium.

### F-30 — Login counter race and enumeration

1. **Location**: `auth.service.js` `login()` (`failed = user.failed_login_count + 1` from the earlier read; `423 ACCOUNT_LOCKED` returned before the password check).
2. **Evidence [Verified]**. 3. **Why**: parallel guesses can under-count failures; a locked response shows that an email exists. Both are minor because of per-IP rate limits.
4. **Severity**: Low.
5. **Recommendation**: `UPDATE … SET failed_login_count = failed_login_count + 1 RETURNING`; return the same 401 while locked and send a notification email instead.
6. **Difficulty**: Low.

## 11.3 Things checked and found sound

* No string-interpolated SQL in `raw()` calls in modules (checked with a pattern scan). **[Verified]**
* Refresh-token rotation, reuse detection and session limits run under row locks. **[Verified]**
* Webhook signature uses the raw request body; JSON body limit 1 MB. **[Verified]**
* Startup refuses superuser/BYPASSRLS roles in production and staging. **[Verified]**
* Access tokens are not stored in `localStorage`. **[Verified]**
* Statutory values are data (effective-dated, approved), not constants. **[Verified]** module layout and ADR 0007.
* No HRS ↔ OPR code imports. **[Verified]**

\newpage

# 12. Recommended target architecture

## 12.1 Options compared

| Criterion | Modular monolith (enforced boundaries) | Microservices | Hybrid: modular monolith + separately deployable product processes | Service-oriented (few coarse services + shared DB) |
|---|---|---|---|---|
| Fit for current team and stage (pre-revenue, one owner, AI-assisted development) | **Best** | Poor | Good | Fair |
| Operational cost on 1–3 VMs | Lowest | High (N deployables, broker, tracing mandatory) | Low | Medium |
| Failure isolation between HRS and OPR | Process-level only if run as separate processes | Strong | **Strong enough** (separate processes, shared DB cluster with per-schema roles and pool limits) | Weak (shared DB) |
| Independent deployment per product | No (one artifact) | Yes | **Yes** (same image, different `PRODUCT_MODE`, rolling per product) | Partial |
| Data consistency (payroll, booking) | Local ACID | Sagas everywhere | Local ACID inside a product; events between products | Local ACID, hidden coupling |
| Refactoring cost from today | Low | Very high | Low–medium | Medium |
| Risk of a distributed monolith | Low | **High** at this size | Low if contracts enforced | High |

**Decision [Proposed, ADR-A]**: adopt the **hybrid**: a modular monolith whose modules (Platform, Identity, HRS, OPR) are separated in code, schema and runtime configuration, built as one image, and **runnable as separate processes per product** when a trigger is met. Triggers for running products as separate processes: (a) one product's load or incidents measurably affect the other, (b) different release cadences are blocking, (c) a team of more than ~6 engineers per product. Triggers for a separate **database** per product: a customer contract requires physical separation, or one product's database needs a different scaling/availability tier. Until then, schema separation gives most of the benefit at a fraction of the cost.

Why not microservices now: the system has ~250 endpoints, two products that share organizations, branches, people and permissions, synchronous needs (a doctor is a user; a leave approval should block bookings), and no team boundaries yet. Splitting into network services would turn today's local transactions (booking, payroll approval with loan deductions) into sagas without any current benefit.

## 12.2 Target logical architecture

```mermaid
flowchart TB
  subgraph Edge
    CADDY[Caddy reverse proxy: TLS, static sites, path routing, rate-limit backstop]
  end
  subgraph Frontends
    SHELL[Staff shell app: shared nav + HRS and OPR product packages]
    PAT[Patient website]
    CON[Operator console - own origin]
  end
  subgraph Runtime["API runtime (one image, per-process PRODUCT_MODE)"]
    GW[HTTP composition: /identity /platform /hrs /opr /patient]
    subgraph CP[Platform control plane]
      TEN[Tenants and onboarding]
      CAT[Product catalog]
      SUB[Subscriptions and entitlements]
      BILL[Billing adapter]
      PAUD[Central audit]
    end
    subgraph ID[Identity]
      IDN[Identities and credentials]
      MEM[Memberships and roles]
      SES[Sessions and tokens - JWKS]
      MFA[MFA and step-up]
    end
    subgraph HRSB[HRS bounded context]
      HAPI[HRS API]
    end
    subgraph OPRB[OPR bounded context]
      OAPI[OPR API]
    end
  end
  subgraph Workers["Worker processes"]
    REL[Outbox relay]
    JOB[Job runner: per-product queues, schedules]
    NOT[Notification delivery: SMS, WhatsApp]
  end
  subgraph Data["PostgreSQL cluster"]
    S1[(schema platform)]
    S2[(schema identity)]
    S3[(schema hrs)]
    S4[(schema opr)]
    S5[(schema messaging: outbox, inbox, jobs)]
  end
  OBJ[(Object storage: files, WAL archive, backups)]
  OBS[Telemetry backend: metrics, logs, traces]
  SHELL --> CADDY
  PAT --> CADDY
  CON --> CADDY
  CADDY --> GW
  GW --> CP
  GW --> ID
  GW --> HAPI
  GW --> OAPI
  CP --> S1
  ID --> S2
  HAPI --> S3
  OAPI --> S4
  CP --> S5
  HAPI --> S5
  OAPI --> S5
  ID --> S5
  REL --> S5
  JOB --> S5
  NOT --> S5
  NOT --> PROV[MSG91, Meta WhatsApp]
  HAPI --> OBJ
  Runtime --> OBS
  Workers --> OBS
```

Rules **[Proposed]**:

1. A module reads and writes only its own schema. Reading another module's data is done through that module's **published query interface** (in-process function today, HTTP later) or through a **local read model** fed by events.
2. Cross-module side effects go through the **outbox**, never through direct writes.
3. Identity owns *who you are and which organizations you belong to*; each product owns *what you may do in it* (product permissions) and *your business record in it* (employee, doctor).
4. The control plane owns organizations, branches (as the organization's sites), products, subscriptions and entitlements, and publishes changes as events.
5. Every product route requires: valid token → active membership → product entitlement → product permission → object-level rule.

## 12.3 A. Platform control plane

| Capability | Design | Notes |
|---|---|---|
| Organization onboarding | Console creates organization (+ first branch) and an owner **invitation addressed to an identity email**; on acceptance a membership with role `owner` is created | Existing invite flow is kept; it now targets identities |
| Tenant management | `platform.organizations` (status: active, suspended, closing, closed), `platform.branches` | Suspension emits `platform.organization.suspended.v1`; identity revokes sessions for that organization |
| Product catalog | `platform.products`, `platform.product_modules`, `platform.plans` (bundle of modules + limits) | Seeded today with `SUNTEK_MGT`, `SUNTEK_OPS`, `SUNTEK_TRANSPORT` |
| Subscriptions | `platform.subscriptions` (organization × product × plan, status trial/active/grace/suspended/expired/cancelled, dates), append-only history | Existing tables move here |
| Entitlements | Derived, cached view: `{product, writable, visible, modules[], limits{employees, doctors, branches}}`; served by `GET /platform/entitlements/me` and embedded in the session context | Fixes F-09/F-10 |
| Billing | Adapter interface (`createCustomer`, `createSubscription`, `handleWebhook`) with a Razorpay implementation **[Proposed — owner decision Q-4]**; GST invoices out of scope until decided | Billing webhooks land in the inbox table, idempotent |
| Platform administration | Console on its own origin; platform admins are identities with a `platform_role`; MFA mandatory | F-04 |
| Central audit | Each module writes its own audit table; the outbox relays `audit.recorded.v1` to `platform.audit_events` (append-only, partitioned by month) for cross-tenant search by Suntek | Per-tenant audit stays in the tenant's view |
| Provisioning / deprovisioning | `organization.provisioned` → products create their defaults (HRS: leave types, payroll settings; OPR: patient settings, privacy notice draft); `subscription.cancelled` → product becomes invisible; `organization.closing` → export, retention clock, then purge job | Purge must respect statutory record-retention periods for payroll and medical-administrative records; the periods are **not set here** and must come from the payroll adviser and lawyer (Q-9) |

## 12.4 B. Shared identity platform

See §18 for the data model and token design. Summary:

* **Global identity**: one `identity.identities` row per person (email and/or verified mobile), credentials (password hash, TOTP secret, WebAuthn credentials), status.
* **Multiple memberships**: `identity.memberships(identity_id, organization_id, status, roles…)`; a person can belong to many organizations; the active organization is chosen at sign-in or switched in the shell (new access token per organization).
* **SSO**: one identity session for all Suntek staff surfaces on the same parent domain (`id.<domain>` issues the session cookie; product surfaces get access tokens via a refresh exchange). Enterprise SSO (OIDC/SAML for hospital groups) is a later adapter on the same identity.
* **RBAC + ABAC**: roles are per membership and per product (`hrs:hr_manager`, `opr:receptionist`); permissions are product-namespaced (`hrs.payroll.approve`); attribute rules (branch scope, department scope, own reports, own queue) are evaluated by the product using attributes from identity (membership branch scope) and from the product (employee's department).
* **Session management**: sessions per identity with device info; "sign out everywhere"; per-organization revocation when a membership is removed or an organization suspended.
* **Account lifecycle**: invited → active → locked/suspended → deactivated (memberships end, identity persists) → erased on request (DPDP), with audit.
* **Employees and patients**: employees keep company code + mobile + OTP sign-in, which resolves to an identity with a membership role `employee`. Patients stay a **separate identity realm** (`patient_accounts`) with their own audience — patients must never become staff identities by accident.

## 12.5 C. Independent products

| Ownership area | Suntek-HRS | Suntek-OPR | Future (e.g. Transport) |
|---|---|---|---|
| Business logic | employees, structure, attendance, leave, payroll, statutory, claims/loans, tasks, messages, workforce analytics | patients, privacy/consent, doctors, scheduling, queue, patient portal, WhatsApp bot, clinic analytics | own module |
| API prefix | `/api/v1/hrs/*` | `/api/v1/opr/*`, `/api/v1/patient/*`, `/api/v1/public/*` | `/api/v1/<code>/*` |
| Database | schema `hrs` | schema `opr` (+ `opr_patient` for patient accounts if separated) | own schema |
| Workers | queue `hrs.*` (reminders, retention, payroll exports) | queue `opr.*` (notifications, WhatsApp processing, sweep) | own queue |
| Deployment | `PRODUCT_MODE=hrs` process (optional) | `PRODUCT_MODE=opr` process (optional) | own process |
| Integrations | storage (claims) | SMS, WhatsApp, storage (later reports) | own adapters |
| Product permissions | `hrs.*` catalog | `opr.*` catalog | own catalog |

## 12.6 D. Communication architecture

| Need | Mechanism | Why this one |
|---|---|---|
| Browser → API | One edge (Caddy) with path routing; a thin **BFF** only for the owner dashboard composition | A full API gateway product (Kong, etc.) adds operations without a current need; Caddy already terminates TLS and routes |
| Module → module (query) | In-process published interface (`hrs.public.getEmployeeSummary(orgId, ids)`) | Keeps transactions local; swappable for HTTP when processes split |
| Module → module (side effect) | **Transactional outbox** in `messaging.outbox`, relayed by the worker | Atomic with the business change; no dual-write |
| Message transport | **PostgreSQL-backed queue** (`messaging.jobs`, `SKIP LOCKED`) — e.g. pg-boss or a small in-house runner | No new infrastructure; transactional enqueue; volumes are thousands/day, far below PostgreSQL limits. Revisit (RabbitMQ or NATS JetStream) when cross-process fan-out exceeds ~100 msg/s sustained or a second data store appears (ADR-B) |
| Idempotency | Every consumer records `(consumer, event_id)` in `messaging.inbox` in the same transaction as its effect; HTTP mutating endpoints keep `Idempotency-Key` | "Duplicate events must not create duplicate business operations" |
| Retries | Exponential backoff with full jitter: base 5 s, factor 2, cap 30 min, max 12 attempts (configurable per job type) | Provider-friendly; bounded |
| Dead letters | After max attempts → status `dead` with last error; console list; replay action; alert when count > 0 | Visible, recoverable |
| Event versioning | Envelope `{id, type: "hrs.leave.approved", version: 1, occurredAt, organizationId, producer, correlationId, causationId, payload}`; additive changes keep the version; breaking changes publish `v2` alongside `v1` for one deprecation window | Consumers upgrade independently |
| Distributed transactions | Avoided. Use: local transactions inside a product; outbox + idempotent consumers; **compensating actions** for the rare cross-product flow (e.g. leave approved → doctor time-off created → conflicting bookings flagged for staff, not auto-cancelled) | Two-phase commit is unavailable across processes and unnecessary here |

```mermaid
sequenceDiagram
  participant U as HR manager
  participant H as HRS API
  participant DB as PostgreSQL
  participant W as Worker relay
  participant O as OPR consumer
  U->>H: POST /hrs/leave/{id}/approve (Idempotency-Key)
  H->>DB: BEGIN, update leave_requests, insert outbox hrs.leave.approved.v1, COMMIT
  H-->>U: 200 approved
  loop every second or on NOTIFY
    W->>DB: SELECT … FROM outbox WHERE published_at IS NULL FOR UPDATE SKIP LOCKED
    W->>DB: insert messaging.jobs per subscriber, mark published
  end
  W->>O: deliver job (event id e1)
  O->>DB: BEGIN, insert inbox (opr, e1) on conflict do nothing, if new create doctor_time_off and flag clashing bookings, COMMIT
  O-->>W: done (or error → backoff → dead letter after N)
```

## 12.7 E. Frontend architecture

* **Unified staff shell** (`apps/web-staff`): sign-in, organization switcher, shared navigation built from entitlements and permissions (the `navigation.js` approach from `demo2`), notifications, approvals inbox, account menu.
* **Product packages** (`packages/product-hrs-ui`, `packages/product-opr-ui`): route trees and pages, lazy-loaded by the shell only when the organization is entitled. Each package owns its API hooks generated from its OpenAPI contract.
* **Shared design system** (`packages/ui`): tokens, primitives, tables, forms, accessibility checks (axe in tests), dark mode. Versioned inside the monorepo.
* **Independent deployment**: by default one shell build (simplest, consistent UX). If a product team needs independent release, switch to build-time-independent packages loaded at runtime from versioned asset paths (`/assets/hrs/<version>/…`) with an import map — *not* Module Federation initially, because it couples bundler versions and complicates CSP. Decide only when the trigger in ADR-A is met.
* **Authentication across products**: the shell holds one access token for the active organization (in memory) and refreshes through the identity cookie; product packages never handle credentials. Patient website and console stay separate apps on separate origins.

## 12.8 F. Infrastructure

| Concern | Now (go-live, ≤ ~20 hospitals) | Scale-up (≈ 20–200 hospitals) | Why not more |
|---|---|---|---|
| Compute | 1 VM per environment: Caddy, **2** API replicas, 1 worker, Redis | 2 app VMs (or OCI Container Instances) behind an OCI load balancer; per-product processes if triggered | Kubernetes needs a platform team and solves problems not present (ADR-F) |
| Database | PostgreSQL 17 on the VM, **WAL archiving + PITR**, nightly logical dump, monthly restore drill | Dedicated DB VM or managed PostgreSQL in India, streaming standby, PgBouncer (transaction mode — compatible with `set_config(..., true)`) | — |
| Database isolation | Schemas + per-module DB roles (`app_hrs`, `app_opr`, …) with grants only on their schema + `messaging` | Same; dedicated DB per product only on contractual need | — |
| Caching | In-process LRU for entitlements and permission catalogs; Redis for rate limits | Redis for shared caches and rate limits; still not the source of truth | — |
| Object storage | OCI Object Storage (S3-compatible), private buckets: `claims`, `backups`, `wal` with lifecycle rules | Same, + per-tenant prefixes and KMS keys | — |
| Secrets | `.env` on VM, root-only, from a template; GitHub environment secrets for CI | OCI Vault; short-lived credentials for CI (OIDC) | — |
| Monitoring | OpenTelemetry → hosted Grafana stack or self-hosted Prometheus/Loki/Tempo on a small VM; uptime checks; alert rules in §22 | Same with SLOs | — |
| Tracing | OTel traces with `traceparent` propagated through outbox events (`correlationId`/`causationId`) | Same | — |
| Backups and DR | RPO ≤ 5 min, RTO ≤ 4 h (one region, rebuild from runbook + PITR) | RPO ≤ 1 min, RTO ≤ 1 h (standby promotion), cross-region copy of backups | — |
| Horizontal scaling | Stateless API replicas (sessions in DB, rate limits in Redis) — already true | More replicas; worker per queue | — |
| Failure isolation | Separate pools per product process; worker separate from API; provider calls never inside transactions; circuit breaker on providers | Per-product processes and DB roles with connection limits | — |

```mermaid
flowchart LR
  subgraph Internet
    USERS[Staff, patients, operators]
    META[Meta webhooks]
  end
  subgraph OCI["Oracle Cloud India region"]
    subgraph VM1["App VM"]
      CADDY[Caddy]
      API1[api replica 1]
      API2[api replica 2]
      WRK[worker]
      RED[(Redis)]
      PG[(PostgreSQL 17 primary)]
    end
    BKT[(Object Storage: claims, wal, backups)]
  end
  OBS[Telemetry backend]
  USERS --> CADDY
  META --> CADDY
  CADDY --> API1
  CADDY --> API2
  API1 --> PG
  API2 --> PG
  WRK --> PG
  API1 --> RED
  API2 --> RED
  PG -- WAL archive --> BKT
  API1 --> BKT
  WRK --> BKT
  API1 -.-> OBS
  WRK -.-> OBS
```

\newpage

# 13. Architecture diagrams (index)

All diagrams are embedded where they are discussed and exported as images in the delivery package:

| # | Diagram | Section |
|---|---|---|
| D1 | Branch history and divergence (gitGraph) | §3.1 |
| D2 | Current container architecture | §4 |
| D3 | Current module dependency graph | §4.1 |
| D4 | Target logical architecture | §12.2 |
| D5 | Outbox and idempotent consumer sequence | §12.6 |
| D6 | Target deployment topology (go-live) | §12.8 |
| D7 | Target identity data model | §18.1 |
| D8 | Staff sign-in and organization switch sequence | §18.2 |
| D9 | Request authorization pipeline | §18.3 |
| D10 | Migration roadmap timeline | §19 |

# 14. Detailed target folder structure

```text
suntek/                                   (monorepo, npm workspaces; Node 22 LTS)
├── apps/                                 deployable entry points only; no business logic
│   ├── server/                           HTTP composition root
│   │   ├── src/main.js                   loads config, telemetry, mounts modules by PRODUCT_MODE
│   │   ├── src/http/                     express app, middleware chain, error envelope, health
│   │   └── Dockerfile                    one image for server and worker
│   ├── worker/                           outbox relay, job runner, schedules (same image, other CMD)
│   │   └── src/main.js
│   ├── web-staff/                        unified shell (sign-in, org switcher, nav, approvals)
│   ├── web-patient/                      patient website (separate origin)
│   ├── web-console/                      operator console (separate origin, MFA)
│   └── cli/                              platform:admin, org:create, data export, replay-dead-letters
├── modules/                              bounded contexts; each is a workspace package
│   ├── platform/
│   │   ├── src/api/                      routes + zod schemas (console, entitlements, catalog)
│   │   ├── src/application/              use cases: onboard, suspend, subscribe, publish agreement
│   │   ├── src/domain/                   entitlement rules (decideAccess), subscription calc
│   │   ├── src/infrastructure/           repositories (schema platform), billing adapter
│   │   ├── src/public.js                 the ONLY import surface for other modules
│   │   ├── src/events.js                 events produced and consumed
│   │   ├── migrations/                   Knex migrations for schema platform
│   │   └── tests/{unit,integration}
│   ├── identity/                         identities, credentials, MFA, memberships, sessions, JWKS
│   │   └── (same layout)
│   ├── hrs/
│   │   ├── src/workforce/                employees, org structure, devices, profile/shift requests
│   │   ├── src/attendance/
│   │   ├── src/leave/
│   │   ├── src/payroll/                  engine, runs, payslips, period-lock (breaks cycles)
│   │   ├── src/statutory/
│   │   ├── src/claims/                   claims, loans, attachments
│   │   ├── src/tasks/
│   │   ├── src/messages/
│   │   ├── src/analytics/                workforce + HRS part of owner dashboard
│   │   ├── src/permissions.js            hrs.* permission and role catalog
│   │   ├── src/public.js, src/events.js
│   │   ├── migrations/                   schema hrs
│   │   └── tests/
│   └── opr/
│       ├── src/patients/  src/privacy/  src/scheduling/  src/queue/
│       ├── src/patient-portal/           patient accounts and public clinic routes
│       ├── src/whatsapp/  src/notifications/  src/analytics/
│       ├── src/permissions.js  src/public.js  src/events.js
│       ├── migrations/                   schema opr
│       └── tests/
├── packages/                             shared libraries; no business rules of any product
│   ├── kernel/                           AppError, logger+redaction, config loader, money, time, phone,
│   │                                     validate, csv guard, tenancy (withTenant/withSystem), ids
│   ├── authz/                            token verification (JWKS), request auth context, guards
│   ├── messaging/                        outbox writer, relay, inbox/idempotency, job runner, backoff
│   ├── integrations/                     sms, whatsapp, storage, billing adapters + fakes
│   ├── contracts/
│   │   ├── openapi/                      platform.yaml, identity.yaml, hrs.yaml, opr.yaml, patient.yaml
│   │   ├── events/                       JSON Schemas: <producer>/<type>.v<N>.json
│   │   └── generated/                    typed clients for web packages (generated in CI)
│   ├── ui/                               design system (tokens, primitives, a11y helpers)
│   ├── api-client/                       fetch wrapper, refresh flow, retry/back-off
│   ├── product-hrs-ui/                   HRS pages and hooks, lazy-loaded by web-staff
│   ├── product-opr-ui/                   OPR pages and hooks
│   └── test-kit/                         test DB, tenant factories, fake providers, contract helpers
├── db/
│   ├── bootstrap/                        roles, schemas, grants, extensions (run by migrate)
│   ├── migrate.js                        runs module migrations in dependency order
│   └── pgtap/                            schema and RLS assertions per schema
├── infrastructure/
│   ├── compose/                          base.yml, production.yml, staging.yml, demo.yml (overlay), local.yml
│   ├── caddy/                            Caddyfiles per environment
│   ├── postgres/                         config, TLS, pgBackRest/WAL-G config
│   ├── observability/                    OTel collector, alert rules, dashboards
│   ├── scripts/                          backup, restore, restore-drill, update, rollback, health
│   └── systemd/
├── tests/
│   ├── e2e/                              Playwright journeys (per product + cross-product)
│   ├── contract/                         OpenAPI response validation, event schema compatibility
│   ├── isolation/                        cross-tenant and cross-product matrix
│   ├── concurrency/                      parallel booking, payroll, loans, sessions
│   ├── load/                             k6 scenarios and thresholds
│   ├── security/                         ZAP plans, accepted alerts, authz fuzzing
│   └── chaos/                            provider failure, DB failover, worker kill
├── tools/
│   ├── depcruise.config.cjs              module boundary rules (fails CI)
│   └── codegen/                          OpenAPI and event-schema code generation
├── docs/
│   ├── architecture/                     this specification, C4 diagrams
│   ├── adr/                              0001-… existing + new ADRs
│   ├── runbooks/                         incident, restore, rotate keys, replay dead letters
│   ├── requirements/                     existing requirement documents
│   └── PROJECT_CONTEXT.md
├── .github/workflows/                    ci.yml, qa.yml, release.yml (build+sign+push), deploy-*.yml
└── AGENTS.md, README.md, package.json, Makefile
```

**Directory responsibilities (major)**:

* `apps/*` — processes and their wiring only. If a file contains a business rule, it is in the wrong place.
* `modules/*` — one bounded context each, owning its schema, migrations, permissions, events and tests. Only `src/public.js` and `src/events.js` may be imported by another module (enforced by `tools/depcruise.config.cjs`).
* `packages/kernel` — framework-level code every module may use; must not import any module.
* `packages/messaging` — the only way to publish or consume cross-module events and to run jobs.
* `packages/contracts` — the source of truth for HTTP and event contracts; CI fails on breaking changes without a version bump.
* `db/` — cluster-level bootstrap (roles, schemas, grants) and the ordered migration runner.
* `infrastructure/` — every environment, including the demo, is an overlay of the same base (removes the need for a `demo2` fork).

# 15. Current-to-target mapping

| Current path | Target path | Change type |
|---|---|---|
| `apps/api/src/server.js`, `app.js`, `api/v1/index.js` | `apps/server/src/main.js`, `apps/server/src/http/*` | Move + split job startup out |
| `apps/api/src/core/*` (db, errors, logger, middleware, money, phone, time, validate, csv, rate-limit, redis) | `packages/kernel/*` | Move |
| `apps/api/src/core/jobs.js` | `packages/messaging/job-runner.js` + `apps/worker` | Rewrite (queue-based) |
| `apps/api/src/core/demo.js` | `modules/identity` feature flag `DEMO_CODES` + `infrastructure/compose/demo.yml` | Move |
| `apps/api/src/integrations/*` | `packages/integrations/*` | Move |
| `modules/authentication/*`, `modules/staff-access/*` | `modules/identity/*` (credentials, sessions, memberships) + `modules/hrs/src/permissions.js`, `modules/opr/src/permissions.js` (product roles) | Split |
| `modules/organizations`, `branches`, `subscriptions`, `agreements`, `platform`, `audit` (platform part) | `modules/platform/*` | Move + merge |
| `modules/audit` (tenant audit writer) | `packages/kernel/audit.js` (writer) + per-schema audit tables | Split |
| `modules/org-structure`, `hr-employees`, `device` | `modules/hrs/src/workforce` | Move |
| `modules/hr-attendance`, `hr-leave`, `hr-payroll`, `hr-statutory`, `hr-claims`, `tasks`, `messages`, `reminders`, `retention` | `modules/hrs/src/{attendance,leave,payroll,statutory,claims,tasks,messages}`; reminders/retention become HRS jobs | Move |
| `modules/patients`, `clinic`, `patient-accounts`, `whatsapp`, `notifications` | `modules/opr/src/{patients,privacy,scheduling,queue,patient-portal,whatsapp,notifications}` | Move |
| `modules/analytics` | `modules/hrs/src/analytics` + `modules/opr/src/analytics` + owner dashboard BFF in `apps/server` | Split |
| `modules/mgt.routes.js`, `ops.routes.js`, `platform.routes.js` | `modules/hrs/src/api/router.js`, `modules/opr/src/api/router.js`, `modules/platform/src/api/router.js` | Move |
| `apps/api/src/db/migrations/0001–0032` | Kept as the **baseline** in `db/legacy/`; new migrations per module; a one-time migration moves tables into schemas | Keep + extend |
| `apps/api/tests/*` | `modules/*/tests`, `tests/{isolation,concurrency,contract}` | Move |
| `apps/web/src/app`, `components`, `lib` | `apps/web-staff`, `packages/ui`, `packages/api-client` | Split |
| `apps/web/src/features/{employees,attendance,leave,payroll,claims,tasks,messages,requests,org-structure}` | `packages/product-hrs-ui` | Move |
| `apps/web/src/features/{patients,clinic,integrations}` | `packages/product-opr-ui` | Move |
| `apps/web/src/patient` | `apps/web-patient` | Move |
| `apps/web/src/platform` | `apps/web-console` | Move |
| `apps/web/src/mgt`, `apps/web/src/ops` | Removed (replaced by product packages in the shell) | Delete after migration |
| `deploy/oracle/*` | `infrastructure/{compose,caddy,postgres,scripts,systemd}` | Move |
| `e2e/`, `qa/` | `tests/e2e`, `tests/security`, `tests/contract` | Move |
| `docs/openapi/healthos.yaml` | `packages/contracts/openapi/*.yaml` (split per module) | Split |
| `demo2` branch | `infrastructure/compose/demo.yml` + demo seed package, deployed from a `main` tag | Replace |

# 16. API and event contracts

## 16.1 HTTP conventions

* Base: `/api/v1/{context}/…` with `context ∈ {identity, platform, hrs, opr, patient, public}`. Root aliases kept for one release with `Deprecation: true` and `Link: <…>; rel="successor-version"`.
* Auth: `Authorization: Bearer <access token>` (JWT, EdDSA, `kid`); cookies only on identity refresh endpoints with the CSRF header.
* Errors: keep the existing envelope `{ "error": { "code", "message", "product", "requestId", "correlationId", "details?" } }`.
* Idempotency: `Idempotency-Key` required on booking, token creation, claim submission, payroll approval and every billing call; stored per `(organization_id, route, key)` with request hash; same key + different body → `409 IDEMPOTENCY_KEY_REUSED`.
* Pagination: keyset (`?after=<cursor>&limit=50`), not offset, on large lists (patients, audit, attendance).
* Money: decimal strings in rupees with two decimals (`"80000.00"`), as today.
* Versioning: additive changes only within v1; breaking change → new path version for that resource, both served for ≥ 90 days.

## 16.2 Key new endpoints (identity and platform)

| Method & path | Purpose |
|---|---|
| `POST /identity/sessions` | Password (+ MFA) sign-in → identity session cookie + list of memberships |
| `POST /identity/sessions/mfa` | Verify TOTP/WebAuthn challenge |
| `POST /identity/tokens` | Exchange identity session for an access token for `{organizationId}` (membership must be active) |
| `POST /identity/tokens/refresh` | Rotate refresh token (reuse detection) |
| `DELETE /identity/sessions/{id}` / `DELETE /identity/sessions` | Sign out one / all |
| `GET /identity/.well-known/jwks.json` | Public keys with `kid` |
| `GET /identity/me` | Identity, memberships, active organization roles |
| `POST /platform/organizations` | Onboard (console, MFA + step-up) |
| `POST /platform/organizations/{id}/suspend` | Suspend (emits event) |
| `PUT /platform/organizations/{id}/subscriptions/{product}` | Create/change subscription |
| `GET /platform/entitlements/me` | Entitlements for the active organization (cached) |

## 16.3 Event envelope and catalog

```json
{
  "id": "0193b7f0-6c1e-7c1a-9d1e-2b4f5a6c7d8e",
  "type": "hrs.leave.approved",
  "version": 1,
  "occurredAt": "2026-12-01T09:12:44.120Z",
  "organizationId": "8f3c…",
  "producer": "hrs",
  "correlationId": "req-…",
  "causationId": "cmd-…",
  "payload": { "leaveRequestId": "…", "employeeId": "…", "userId": "…", "from": "2026-12-03", "to": "2026-12-04", "halfDay": null }
}
```

Payload rule: identifiers and business facts only — **never** patient medical details, OTPs, bank details, PAN/Aadhaar/UAN, or free-text notes.

| Event | Producer | Consumers | Purpose |
|---|---|---|---|
| `platform.organization.provisioned.v1` | platform | identity, hrs, opr | Create defaults |
| `platform.organization.suspended.v1` / `.reactivated.v1` | platform | identity (revoke sessions), products | Access control |
| `platform.subscription.changed.v1` | platform | identity (entitlement cache), hrs, opr | Enable/read-only/hide |
| `platform.agreement.accepted.v1` | platform | products | Unlock writes |
| `identity.membership.created.v1` / `.ended.v1` | identity | hrs, opr | Link/unlink employee or doctor |
| `identity.identity.disabled.v1` | identity | all | Revoke |
| `hrs.employee.hired.v1` / `.updated.v1` / `.exited.v1` | hrs | opr (doctor/staff sync, contract 1) | Keep clinical staff list current |
| `hrs.department.changed.v1` | hrs | opr (if OPR references HRS departments; Q-6) | Replace FK |
| `hrs.leave.approved.v1` / `.cancelled.v1` | hrs | opr (doctor time-off, contract 3) | Block bookings |
| `hrs.payroll.approved.v1` | hrs | hrs.messages, platform (usage metering) | Payslip notifications, billing usage |
| `opr.appointment.booked.v1` / `.cancelled.v1` | opr | opr.notifications | Durable confirmations (F-15) |
| `opr.patient.registered.v1` | opr | platform (usage metering) | Billing usage, analytics |
| `audit.recorded.v1` | every module | platform central audit | Cross-tenant audit search |

Compatibility tests: each event schema in `packages/contracts/events` is checked in CI; a change that removes or retypes a field without a new version fails.

# 17. Database ownership model

## 17.1 Principles

1. One schema per bounded context: `platform`, `identity`, `hrs`, `opr`, `messaging`. `public` keeps only Knex bookkeeping during transition.
2. One database role per module process: `app_platform`, `app_identity`, `app_hrs`, `app_opr` (all `NOBYPASSRLS`), plus `app_system` (`BYPASSRLS`, small pool, used only by identity pre-tenant lookups, platform console aggregates and cross-tenant jobs). Grants: each role has DML on its own schema and `INSERT` on `messaging.outbox`; `messaging` tables are read by the worker role.
3. No foreign keys across schemas. Cross-context references are UUID columns plus events (or a validated lookup through the owner's public interface at write time).
4. Every tenant table keeps `organization_id`, composite `(organization_id, id)` keys for tenant FKs, and forced RLS **without** the bypass flag (F-03).
5. Migrations live with their module; the runner applies `db/bootstrap` then modules in dependency order (platform → identity → hrs → opr → messaging consumers). Expand/contract only.

## 17.2 Ownership table

| Schema | Owns | Reads from others via |
|---|---|---|
| `platform` | organizations, branches, products, product_modules, plans, subscriptions, subscription_history, agreements, agreement_acceptances, subscription_notifications, platform_audit_events | — |
| `identity` | identities, credentials, mfa_factors, memberships, membership_roles, sessions, invites, platform_admin grants, patient_accounts* (separate realm, could be `patient_identity`) | platform events (organization status, entitlements) |
| `hrs` | everything in §7 "HRS" group + `hrs.audit_logs` | identity membership events; platform branches via public interface/cache |
| `opr` | everything in §7 "OPR" group + `opr.audit_logs`; `opr.staff_directory` read model (doctors' department/employee status from HRS events) | hrs events, identity events |
| `messaging` | outbox, inbox, jobs, dead letters, schedules | — |

## 17.3 Moving existing tables (non-breaking)

`ALTER TABLE public.x SET SCHEMA hrs` is a catalog-only change (fast, but takes an `ACCESS EXCLUSIVE` lock briefly). Sequence per table group: (1) create schema and roles; (2) set `search_path = hrs, opr, platform, identity, public` for the application role so unqualified queries keep working; (3) move tables in a maintenance window of seconds; (4) switch repositories to schema-qualified names; (5) narrow each role's `search_path` and grants; (6) drop cross-schema FKs (`doctors → departments`) after the replacement (event-fed `opr.staff_directory` or OPR-owned clinical departments) is live.

# 18. Authentication and tenancy model

## 18.1 Identity data model

```mermaid
erDiagram
  IDENTITIES ||--o{ CREDENTIALS : has
  IDENTITIES ||--o{ MFA_FACTORS : has
  IDENTITIES ||--o{ SESSIONS : opens
  IDENTITIES ||--o{ MEMBERSHIPS : holds
  ORGANIZATIONS ||--o{ MEMBERSHIPS : grants
  MEMBERSHIPS ||--o{ MEMBERSHIP_ROLES : has
  MEMBERSHIPS ||--o| HRS_EMPLOYEES : "linked by membership_id"
  MEMBERSHIPS ||--o| OPR_DOCTORS : "linked by membership_id"
  IDENTITIES {
    uuid id PK
    citext email "unique, nullable"
    text mobile_e164 "unique when verified, nullable"
    text status "active, locked, disabled, erased"
    timestamptz created_at
  }
  MEMBERSHIPS {
    uuid id PK
    uuid identity_id FK
    uuid organization_id
    text status "invited, active, suspended, ended"
    uuid[] branch_scope "null = all branches"
  }
  MEMBERSHIP_ROLES {
    uuid membership_id FK
    text product "platform, hrs, opr"
    text role_key "owner, hr_manager, receptionist"
    uuid branch_id "nullable"
  }
  SESSIONS {
    uuid id PK
    uuid identity_id FK
    uuid family_id
    text token_hash
    timestamptz expires_at
    timestamptz revoked_at
  }
```

Migration from today (expand/contract, Phase 5): create the tables; backfill one identity per `users` row (same id for traceability), one membership per user, and roles from `user_role_assignments` mapped to product-namespaced role keys; dual-write on user changes; switch reads; keep `users` as a view for one release; then drop. Global email uniqueness becomes uniqueness on `identities.email` — the data already satisfies it.

## 18.2 Sign-in and organization switch

```mermaid
sequenceDiagram
  participant B as Browser (staff shell)
  participant I as Identity
  participant P as Platform (entitlements)
  participant H as HRS API
  B->>I: POST /identity/sessions {email, password}
  I-->>B: 200 mfa_required + challenge (owners, admins, platform)
  B->>I: POST /identity/sessions/mfa {code}
  I-->>B: Set-Cookie id_session (HttpOnly, Secure, SameSite=Strict) and memberships list
  B->>I: POST /identity/tokens {organizationId}
  I->>P: entitlements(org) (cached)
  I-->>B: access JWT {sub=identity, org, mid=membership, sid, ent_v, kid} 10 min
  B->>H: GET /hrs/employees (Bearer)
  H->>H: verify JWT via JWKS, check session not revoked (cached 30 s), load HRS context
  H-->>B: 200
  Note over B,I: Switching organization = POST /identity/tokens with another org, no new password
```

## 18.3 Authorization pipeline (every product request)

```mermaid
flowchart TB
  A[JWT valid, kid known, aud matches product] --> B[Session not revoked]
  B --> C[Membership active in token org]
  C --> D[Organization active]
  D --> E[Product entitlement visible and writable for method]
  E --> F[Product permission from membership roles]
  F --> G[ABAC: branch scope, department scope, own record, own queue]
  G --> H[withTenant org: RLS forced]
  H --> I[Handler]
```

Token design **[Proposed]**: access token 10 minutes, EdDSA (Ed25519), `kid`, claims `sub` (identity), `org`, `mid`, `sid`, `aud` (`suntek-staff`), `ent_v` (entitlement version, to detect stale caches); refresh token opaque, rotating, 7–30 days by principal type, reuse → revoke family (keep today's logic). Keys rotated every 90 days with overlap; previous key kept until the longest access TTL passes. Patient realm: separate keys and audience; platform admins: separate audience and mandatory MFA.

Tenancy model: unchanged foundation (shared schema per context, `organization_id`, forced RLS, `withTenant`), with three changes: no app-settable bypass (F-03), `branch_scope` from membership feeding ABAC, and per-context roles.

\newpage

# 19. Migration roadmap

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

# 20. Testing and acceptance criteria

The existing suite is the foundation (unit, integration on real PostgreSQL, pgTAP, concurrency, contract, Playwright, Newman, ZAP). The additions below target the new architecture. **No test in this section was executed by the auditor.**

| # | Layer | What | Tooling | Measurable acceptance |
|---|---|---|---|---|
| 20.1 | Unit | Domain rules (payroll, statutory, leave, booking, entitlements, backoff) | Vitest | ≥ 90 % branch coverage on `domain/`; mutation score ≥ 70 % on payroll and entitlement code (Stryker) |
| 20.2 | Integration | Each module against real PostgreSQL with RLS, using its own DB role | Vitest + test-kit | Suite runs with only that module's schema granted |
| 20.3 | API contract | Responses validated against per-module OpenAPI; breaking-change detection | ajv, oasdiff, Redocly | 100 % of operations documented; CI fails on breaking diff without version bump |
| 20.4 | Event contract | Producer payloads validated against JSON Schema; consumer fixtures per version | ajv | Every published event type has a schema and a consumer test |
| 20.5 | E2E | Journeys per product + cross-product (leave approved → doctor time-off) | Playwright + axe | 0 serious/critical axe violations; journeys green on staging after each deploy |
| 20.6 | Tenant/product isolation | Matrix: every route × {other tenant, un-entitled product, read-only product, revoked membership} | Generated from route inventory | **Tenant A never receives Tenant B data (0 leaks over the full matrix); un-purchased product → 404; read-only product → 403 on writes; revoked membership → 401 within 30 s** |
| 20.7 | Database isolation | pgTAP: RLS forced; no bypass by app roles; role grants per schema | pgTAP | `set_config('app.rls_bypass','on')` by app role returns 0 foreign rows |
| 20.8 | Concurrency | Parallel booking, token issue, payroll approval, loan repayment, session limit, job claiming | Vitest on real DB | 100 parallel bookings for one slot → exactly capacity succeed; 2 workers → each job once; 3rd employee session ends the oldest |
| 20.9 | Idempotency | Duplicate HTTP requests and duplicate events | Integration | **Duplicate event delivered 5× → 1 business effect; same Idempotency-Key 10× → 1 booking** |
| 20.10 | Failure injection | Provider timeouts, Redis down, worker killed, HRS process stopped, DB restart | Toxiproxy, Compose stop | **OPR booking p95 unaffected (±20 %) while HRS is stopped (Phase 8); SMS provider 10 s latency never exhausts the pool; Redis down → OTP request 503, logins still work; worker kill → no lost or duplicated notifications** |
| 20.11 | Backup/restore | PITR to timestamp; full restore; row counts and RLS policies compared | restore-drill.sh extended | Monthly; RPO measured ≤ 5 min; RTO ≤ 4 h; drill record kept |
| 20.12 | Load and stress | Morning check-in peak, OPD booking peak, queue screens polling, payroll run for 2,000 employees | k6 | At target load (proposal: 50 hospitals × 300 employees, 200 concurrent staff, 100 queue screens): p95 < 300 ms reads, < 800 ms writes, error rate < 0.1 %, DB CPU < 60 %; stress: graceful 429/503, no 5xx storms |
| 20.13 | Security | SAST (Semgrep), deps (npm audit, Trivy), secrets (gitleaks), DAST (ZAP), authz fuzzing, MFA bypass tests, token tampering | existing + new | 0 High/Critical open > 7 days; **revoked sessions stop working on the next request (staff) and within 15 min → 0 after F-06**; external penetration test before scale-up |
| 20.14 | Deployment verification | Post-deploy smoke, image digest check, migration status, synthetic journeys | scripts/ops/smoke.sh + Playwright | Deploy aborted and rolled back automatically when smoke fails (no migration change) |
| 20.15 | Entitlement policy | Subscription state × method × surface (staff, patient site, WhatsApp) | Integration | **Product subscription changes enforce the correct access policy within 60 s, verified for all 7 states** |

# 21. Deployment strategy

* **Environments**: local (Compose), CI ephemeral stacks, staging VM (from `qa`), production VM (from tags on `main`), demo (overlay deployed from a `main` tag with `DEMO_MODE`, replacing `demo2`).
* **Release flow [Proposed]**: PR → CI + `QA gate` → merge to `qa` → `release.yml` builds images once (`api`, `web`), scans, signs, pushes `sha-<commit>` → staging deploys digest → tag `vYYYY.MM.DD` on `main` → production deploys the **same digest** (manual approval by `PRODUCTION_DEPLOYERS`).
* **Zero-downtime**: two API replicas; Caddy `lb_policy` with active health checks; rolling restart one at a time; worker restarted last; migrations run first and must be backward compatible with the running release.
* **Migration policy**: expand/contract; destructive steps only in a later release after the code no longer uses the object; `lock_timeout` and `statement_timeout` set in migrations; long backfills as resumable jobs, not migrations.
* **Rollback**: application rollback = redeploy previous digest (always possible under expand/contract); data rollback = PITR (last resort, documented decision tree in the runbook).
* **Feature flags**: environment-level flags exist (`ENTITLEMENT_MODE`, `PRODUCT_MODE`); add per-organization flags in `platform.feature_flags` for gradual enablement (MFA enforcement, new navigation).

# 22. Operational strategy

| Area | Proposal |
|---|---|
| SLOs | Staff API availability 99.5 % monthly (go-live), 99.9 % (scale-up); p95 latency < 400 ms; notification delivery 99 % within 2 min |
| Alerts | 5xx rate > 1 % for 5 min; p95 > 1 s for 10 min; job dead letters > 0; outbox lag > 2 min; WAL archive failures; disk > 80 %; backup missing > 26 h; certificate expiry < 14 days; SMS spend > daily budget; login failure spike |
| On-call | Owner + one engineer; Telegram + email (existing); runbooks per alert in `docs/runbooks` |
| Incidents | Severity levels, status message template for hospitals, post-incident review within 5 working days |
| Capacity reviews | Monthly: DB size/growth, slow queries (`pg_stat_statements`), VM CPU/RAM, pool waits |
| Security operations | Quarterly access review of platform admins and production deployers; key rotation every 90 days; dependency updates weekly (Dependabot, already in place); annual external pen test |
| Data protection (DPDP) | Data inventory per schema, purpose and retention per table (owner + lawyer), breach-notification runbook, data principal request SLAs (tracked today in `data_principal_requests`) |
| Cost | Oracle budget alert (decided); SMS/WhatsApp spend dashboard per organization |

# 23. Architecture decision records

Existing ADRs 0001–0011 remain valid unless superseded below. New ADRs proposed:

| ADR | Title | Decision | Status |
|---|---|---|---|
| ADR-A (0012) | Hybrid modular monolith over microservices | Keep one codebase and image; enforce module boundaries; run per-product processes only on measured triggers | Proposed |
| ADR-B (0013) | PostgreSQL queue + transactional outbox over a message broker | Use `messaging` schema with `SKIP LOCKED` jobs and an outbox relay; revisit at sustained > 100 msg/s cross-process or second datastore | Proposed |
| ADR-C (0014) | Schema per bounded context in one cluster | `platform`, `identity`, `hrs`, `opr`, `messaging` schemas with per-module roles; no cross-schema FKs | Proposed |
| ADR-D (0015) | Global identity with organization memberships | Supersedes the pilot decision "staff email globally unique, one organization per user" (ADR 0008 context) | Proposed |
| ADR-E (0016) | Asymmetric access tokens with key IDs | EdDSA + JWKS + 90-day rotation; HKDF per-purpose keys immediately | Proposed |
| ADR-F (0017) | No Kubernetes at this stage | Docker Compose on VMs; revisit with > 10 services or > 5 app hosts | Proposed |
| ADR-G (0018) | Build once, promote by digest | Images built and signed in CI; servers never build | Proposed |
| ADR-H (0019) | Point-in-time recovery | WAL archiving to object storage; RPO ≤ 5 min | Proposed |
| ADR-I (0020) | Demo as a configuration overlay | Replace the `demo2` fork with `DEMO_MODE` + compose overlay + demo seed | Proposed (owner decision Q-1) |
| ADR-J (0021) | MFA for privileged roles | Mandatory for platform admins, owners, admins; step-up for sensitive actions | Proposed |
| ADR-K (0022) | RLS without an application-settable bypass | Separate `app_system` role; policies check tenant only | Proposed |

Each ADR file should follow the existing template in `docs/adr` (Context, Decision, Consequences, Alternatives).

# 24. Outstanding questions and owner decisions

| # | Question | Why it matters | Default if no answer |
|---|---|---|---|
| Q-1 | Retire `demo2` in favour of a demo overlay deployed from `main` tags? When? | Ends manual porting (F-01, F-27) | Keep `demo2` untouched until the overlay is ready and the owner approves the switch |
| Q-2 | Confirm: HRS and OPR both live only in this repository (no separate HRS repo)? | Scope of this audit | Assumed yes |
| Q-3 | Target scale for the next 12 months (hospitals, employees per hospital, patients/day)? | Sets load-test targets and when to leave one VM | 50 hospitals × 300 employees × 200 OPD visits/day |
| Q-4 | Billing: which provider (e.g. Razorpay), GST invoicing in scope, prepaid or postpaid? | Control-plane design (Phase 6) | Adapter interface only; no provider wired |
| Q-5 | Is paid infrastructure acceptable for PITR storage, a registry and telemetry (small monthly cost)? | F-21, F-22, F-24 | Use Oracle free-tier object storage and GHCR (free for private within limits) — **verify limits** |
| Q-6 | Doctors' departments: should OPR own clinical departments, or reference HRS departments? | Removes cross-product FK (F-17) | OPR owns clinical departments; optional link to HRS department id |
| Q-7 | Must patient records be limited to the branch where the patient is registered? | Privacy/DPDP (F-29) | Organization-wide (today) |
| Q-8 | Which roles must use MFA, and is SMS OTP acceptable as a second factor for owners? | F-04 | TOTP mandatory for platform admins, owners, admins; SMS not accepted as a second factor |
| Q-9 | Retention periods per data class (payroll, attendance, patients, audit, backups) | Deprovisioning and purge jobs | Keep everything; no automatic purge except the claim-file rules already decided |
| Q-10 | Backup retention in the bucket (open in `PROJECT_CONTEXT.md`) | Storage cost and DPDP | 35 days of PITR + 12 monthly dumps |
| Q-11 | Is a multi-organization person (doctor in two hospitals, group HR) a near-term requirement? | Priority of Phase 5 | Plan for it; start after Phases 0–3 |
| Q-12 | Production data region and any customer requirement for physically separate databases | Database isolation choice | One cluster in an Indian region, schemas per context |
| Q-13 | Who can deploy to production and approve releases (names for `PRODUCTION_DEPLOYERS`)? | Release control | Owner only |

Credentials or access that would let a follow-up audit verify the "[Assumption]" items: read-only OCI console access (VM, networking, buckets), DNS records, the staging VM once created, and Render/Neon read access for the demo. None is needed to start Phases 0–3.

---

*End of specification.*
