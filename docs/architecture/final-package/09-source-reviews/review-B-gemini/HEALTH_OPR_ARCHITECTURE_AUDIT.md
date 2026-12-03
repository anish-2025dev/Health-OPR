# Health-OPR / Suntek Ecosystem — Complete Technical Architecture Audit & Target Blueprint

**Repository:** `anish-2025dev/Health-OPR`  
**Audit Date:** 2026-11-30  
**Audit Scope:** Full end-to-end static architecture, security, database, frontend, integration, CI/CD, and deployment audit; target ecosystem architecture; migration roadmap.  
**Evidence Tagging Convention:**
- **`[VERIFIED IN CODE]`** — Directly observed in source files, migrations, tests, and config files in the workspace.
- **`[DOCUMENTED IN REPO]`** — Stated in `docs/`, `README.md`, `CHANGES-FOR-MAIN.md`, or `DEMO.md` (noted explicitly where code diverges).
- **`[PROPOSED TARGET]`** — Recommended target architecture, contracts, folder structure, and roadmap.
- **`[ACCESS GAP / UNVERIFIED]`** — Items requiring live Git remote, cloud infra, or credentials not available in this sandbox.

> **Workspace & Repository Access Transparency (`[ACCESS GAP / UNVERIFIED]`):**  
> The mounted workspace (`/home/ubuntu/.gemini/antigravity/scratch/Health-OPR`) is a `.git`-less file snapshot of the **`demo2`** branch, and `github.com/anish-2025dev/Health-OPR` is private (interactive credentials prompt). Consequently, **live Git commit history, PR diffs, and direct file trees of `main`, `qa`, and `main-before-qa` could not be inspected**. Branch divergence and PR history below rely on `[DOCUMENTED IN REPO]` records (`docs/PROJECT_CONTEXT.md`, `CHANGES-FOR-MAIN.md`, `docs/audit/REMEDIATION_LOG.md`), while **all code, schema, security, frontend, CI, and deployment findings are `[VERIFIED IN CODE]`** against the inspected workspace. No source files, branches, deployments, or databases were modified.

---

## 1. Executive Summary

Health-OPR (branded **Suntek**: **Suntek-HRS** / `SUNTEK_MGT` for HR & Workforce Operations, and **Suntek-OPR** / `SUNTEK_OPS` for Hospital Operations) is a multi-tenant healthcare SaaS built on **Node.js 22 + Express 5 + ESM JavaScript + PostgreSQL 17 (Knex + pg + Forced RLS) + Redis 7.4 + React 19 + Vite 8 + Tailwind 4 + TanStack Query**.

### Architectural Strengths `[VERIFIED IN CODE]`
1. **Strong Multi-Tenant Database Foundation:** All 58+ tenant-owned tables enforce PostgreSQL **enabled and forced Row-Level Security (`FORCE ROW LEVEL SECURITY`)** using canonical `NULLIF(current_setting('app.current_organization_id', true), '')::uuid` + `coalesce(current_setting('app.rls_bypass', true), '') = 'on'` policies (`migrations/20261122000020_canonical_tenant_policies.js`), paired with transaction-local `set_config` in `withTenant()` (`apps/api/src/core/db.js:35-46`), composite `(organization_id, id)` foreign keys (`M18`), and startup refusal if connected as a PostgreSQL superuser or `BYPASSRLS` role (`apps/api/src/server.js:62-77`).
2. **Exact Monetary & Statutory Discipline:** All monetary calculations use PostgreSQL `numeric` and JavaScript `BigInt` paise arithmetic (`apps/api/src/core/money.js`, `hr-payroll/engine.js`) with zero floating-point money usage (enforced by Semgrep `.semgrep/healthos.yml:22-34`). Approved payroll runs and published statutory rules/agreements are guarded by PostgreSQL immutability triggers (`M05`, `M06`, `M22`).
3. **Realms & Product Separation:** Staff/Employee (`aud: healthos`), Patient (`aud: healthos-patient`), and Platform Admin (`aud: healthos-platform`) authentication realms use isolated JWT audiences, secrets, and path-scoped `HttpOnly; SameSite=Strict` refresh cookies with CSRF header enforcement (`X-Requested-With: healthos-web`). Runtime product gates (`withProductGate`) enforce invisible (`404`) vs read-only (`403 PRODUCT_READ_ONLY`) product states (`subscriptions/gate.js`).
4. **Mature Verification Culture & Single-VM Production Kit:** The repo ships 25 API unit test suites, 39 PostgreSQL-backed API integration test suites (including cross-tenant RLS, route-authorization matrix, and concurrency tests), 20 Web component tests, Playwright E2E, Semgrep/Gitleaks/npm-audit CI gates, and a hardened Oracle Cloud Docker Compose + Caddy + TLS PostgreSQL + `age`-encrypted S3 backup/restore-drill deployment kit (`deploy/oracle/`).

### Critical Architectural & Security Weaknesses `[VERIFIED IN CODE]`
1. **Critical Runtime & Surface Defects:** Standalone `VITE_APP_SURFACE=platform` crashes on boot (`PlatformApp.jsx` lacks a `default` export required by `React.lazy` in `Root.jsx:22` and loops `/platform`); `PatientsPages.jsx:389-390` crashes the Patient Detail view upon status change (`refresh()` passes `undefined`); `PatientApp.jsx:24` imports `TrackPage` from staff `QueuePages.jsx`, leaking staff/clinic code into the `dist-patient` bundle; and `MgtApp.jsx`/`OpsApp.jsx` have drifted severely behind `App.jsx`/`navigation.js`.
2. **High-Severity Security & Concurrency Bugs:**
   - Meta WhatsApp webhook HMAC verification always returns `401` on `/api/v1/ops/webhooks/whatsapp` because `app.js:67` only captures `req.rawBody` for `/api/v1/webhooks/`.
   - Raw 256-bit invite tokens in `GET /api/v1/auth/invite/:token` are logged unredacted by `pinoHttp`'s path serializer (`app.js:38`).
   - Platform admin JWTs lack `sid` and ignore `platform_sessions.revoked_at` (broken logout/theft revocation and password-change session invalidation); staff & platform logins have a stale-read `failed_login_count` lockout bypass; `phone-change.js` and `otp.issue()` have OTP brute-force/flood races.
   - Branch-scoped payroll IDOR on org-wide runs (`hr-payroll/routes.js:125`) and statutory CSVs (`hr-statutory/routes.js:399-435`); branch-scoped HR can read all org sent messages (`messages/index.js:284-320`); task assignees with creator/manager rights can bypass `requires_review` via `PATCH /tasks/:id` (`tasks/service.js:214-258`); email-less employee OTP accounts can be promoted to staff roles without passwords (`users.routes.js:215-267`).
3. **Structural Monolith Coupling Blocking Independent Scale:**
   - **8 module-level circular dependencies** (including `hr-attendance <-> hr-leave <-> hr-payroll`, `patients <-> patient-accounts`, `audit <-> staff-access <-> authentication <-> subscriptions`).
   - **Cross-product database foreign keys & shared tables:** `doctors.department_id -> departments` (`M18`), `users` touched by 17 modules, `organizations` by 17 modules, `employees` by 13 modules, and `patient_account_clinics.contact_id` having no FK.
   - **In-process background workers** (`setInterval` in `api/v1/index.js:76-107`) sharing the API event loop and memory.

### Target Architecture Recommendation `[PROPOSED TARGET]`
**Adopt a Phased Hybrid Architecture (Extracted Shared Platform Control Plane + Shared Identity Service + Independent Domain Services/Modular Products for Suntek-HRS and Suntek-OPR over a Transactional Outbox + Redis Event Bus)** — deployed cleanly on Docker/VM nodes first without premature Kubernetes complexity, evolving via a 6-phase strangler migration (Phase 0 immediate hardening → Phase 5 gateway/observability/scale).

---

## 2. Current System Overview

Health-OPR serves three primary audiences across Indian healthcare organizations (clinics, hospitals, nursing homes):
- **Suntek-HRS (`SUNTEK_MGT`):** Organization structure (branches, departments, designations, shifts, holidays), employee directory + Excel/CSV bulk import, geofenced + OTP attendance + regularizations, configurable multi-level leave + Q&A, effective-dated Indian statutory payroll (EPF/ESI/PT/LWF/TDS/gratuity + PDF/ZIP/CSV payslips), tasks with review & deadline reminders, loans/salary advances/claims with Finance payout & payroll deductions, shift/profile change requests, internal employee messages, and workforce/owner analytics.
- **Suntek-OPR (`SUNTEK_OPS`):** Patient master directory, DPDP consent & privacy notice versioning, shared-phone family links without auto-merge, duplicate detection & merge, data principal requests, doctor schedules/time-off, appointment booking (reception/portal/WhatsApp), live queue tokens + public anonymous tracking links, WhatsApp Cloud API registration/booking bot, and clinic analytics.
- **Platform Control Plane (`/platform`):** Operator onboarding of tenant organizations via 7-day invite links, product catalog & subscription lifecycle (`trial`, `active`, `grace_period`, `suspended`, `cancelled`), versioned immutable product agreements, and platform audit logs.

---

## 3. Repository and Branch Analysis

### 3.1 Workspace Structure `[VERIFIED IN CODE]`
- Root npm workspaces monorepo (`package.json`): `apps/api` (129 source files under `src/`, 64 test files, 32 migrations, 6 scripts), `apps/web` (104 files under `src/`, 20 test files), `e2e/` (Playwright), `deploy/oracle/` (production kit), `infrastructure/` (dev DB init), `.github/workflows/ci.yml`, `.semgrep/`, `docs/`.
- Notable missing/stale artifact: `.gitleaksignore` references `scripts/qa/sonar.sh:63`, which does not exist on `demo2` (`scripts/` contains only `scripts/README.md`).

### 3.2 Branch & Divergence Analysis `[DOCUMENTED IN REPO]` + `[VERIFIED IN CODE]`
Per `docs/PROJECT_CONTEXT.md` (L1–82), `CHANGES-FOR-MAIN.md` (L1–179), and `render.yaml`:
- **`main` (`[DOCUMENTED IN REPO]`, not directly inspectable `[ACCESS GAP]`):** Primary product branch targeting Oracle Cloud Always Free VM (`deploy/oracle/`). Contains P0–P10 build phases through migration 32 (`20261122000032`). Temporary Render deployment exists until Oracle go-live.
- **`demo` (`[DOCUMENTED IN REPO]`):** Obsolete pre-Suntek client demo (migrations 1–13 only); marked for deletion, never merged into.
- **`qa` & `main-before-qa` (`[ACCESS GAP / UNVERIFIED]`):** Referenced in `CHANGES-FOR-MAIN.md` §5b (`qa` introduced `scripts/qa/sonar.sh` causing a gitleaks false positive); neither branch's tree nor commit history is accessible locally.
- **`demo2` (`[VERIFIED IN CODE]` current workspace):** Client demonstration branch created 2026-11-22, never merged into `main`. Differences from `main`:
  1. **Demo-only hosting & runtime (`render.yaml`, `apps/api/src/demo/*`, `apps/api/src/core/demo.js`):** Single free-tier Render service (`DEMO_SERVE_WEB=true`) serving API + `/` staff + `/patient/`, reading `RENDER_EXTERNAL_URL`, no Redis (in-memory rate limits), `WHATSAPP_PROVIDER=''`, `DEMO_ALL_CODES=true`, `DEMO_RESET_DAILY=true` (03:00 IST wipe & reseed in 200 MB heap-capped child process, `503 DEMO_REFRESHING`), `VITE_DEMO_MODE=true` (`DemoPanel.jsx`).
  2. **2026-11-24 `demo2` product fixes pending cherry-pick to `main` (`CHANGES-FOR-MAIN.md`):** Resilient refresh retry & `ServiceStatus`, invisible cancelled/unpurchased products (`404`), owner-only permissions (`owner.dashboard`, `agreements.manage`, `payroll.approve`), owner loan override, `clinic_manager` HR removal, grouped `navigation.js` + `AppLayout.jsx` + `/approvals` + header `CheckInButton`, IST task/dashboard dates, and `ClinicSection` on Owner Dashboard. All of these are `[VERIFIED IN CODE]` in this workspace.

---

## 4. Complete Existing Architecture

### 4.1 Runtime & Topology `[VERIFIED IN CODE]`
- **Single API Process (`apps/api/src/server.js`):** Serves Express 5 HTTP API, runs 4 in-process `setInterval` background jobs (`api/v1/index.js:76-107`), and on `demo2` also serves both compiled static Vite websites (`demo/websites.js`).
- **Dual Mount Pattern (`apps/api/src/api/v1/index.js:132-160`):** `createMgtRouter` is mounted at **both** `/api/v1/mgt` and `/api/v1`; `createOpsRouter` is mounted at **both** `/api/v1/ops` and `/api/v1`; `createPlatformDomainRouter` is mounted at `/api/v1/platform`. Controlled by `PRODUCT_MODE` (`all | mgt | ops | platform`).
- **Frontend Multi-Surface Monorepo (`apps/web/vite.config.js`, `Root.jsx`):** One Vite project builds 5 separate bundles via `VITE_APP_SURFACE`: `staff` (`dist`), `mgt` (`dist-mgt`), `ops` (`dist-ops`), `patient` (`dist-patient`), and `platform` (`dist-platform`).

```mermaid
flowchart LR
  Browser -->|staff / mgt / ops / platform / patient| CaddyOrRender
  CaddyOrRender -->|/api/v1/*| ExpressAPI["Express 5 Monolith (server.js)"]
  ExpressAPI -->|withTenant / withSystem| PG[("PostgreSQL 17 (73 tables, Forced RLS)")]
  ExpressAPI -->|rateLimit| RedisOrMem["Redis 7.4 or In-Memory Map"]
  ExpressAPI -->|in-process setInterval| Jobs["4 Background Jobs"]
```

---

## 5. Backend Architecture

### 5.1 Entry, Config, Error Handling & Validation `[VERIFIED IN CODE]`
- **`config/env.js`:** Zod-validated environment schema (`APP_ENV`, `PRODUCT_MODE`, `ENTITLEMENT_MODE`, `APP_SECRET_KEY`, `DATABASE_URL`, `REDIS_URL`, URLs, SMS/WhatsApp/S3/Demo flags). Enforces 32+ char secret, TLS `sslmode`, non-localhost DB, and HTTPS frontend URLs in `staging`/`production`.
- **`core/middleware.js` & `core/errors.js`:** `requestId` normalizes `X-Request-Id` / `X-Correlation-Id`. `AppError` attaches `status`, `code`, optional `product` (`suntek-mgt | suntek-ops | platform`), and `details`. `errorHandler` maps Zod, JSON syntax, Multer/413, and DB errors (`dbDiagnostics` logs `sqlState`, `constraint`, `table`, `column`), masking 5xx internals. **Bug:** lacks `res.headersSent` check (`middleware.js:32-76`).
- **`core/validate.js`:** `validate(schema, data)` strips/rejects via `.strict()` and returns `400 VALIDATION_ERROR`. However, `DATE` regex schemas (`^\d{4}-\d{2}-\d{2}$`) across `hr-leave`, `hr-attendance`, `hr-payroll`, `hr-statutory`, `hr-claims`, and `tasks` accept calendar-invalid dates like `2026-02-31`, causing unhandled Postgres `22008` `500` errors.

### 5.2 Module Boundaries & Circular Dependencies `[VERIFIED IN CODE]`
Despite `apps/api/src/modules/README.md:24` requiring modules to import only from another module's `index.js`, direct internal imports are pervasive and create **1 file-level cycle** (`hr-employees/index.js <-> import.js`) and **8 module-level cycles**:
- `hr-attendance <-> hr-leave <-> hr-payroll` (3-way cycle via `hr-attendance/{calc,service}.js`, `hr-leave/service.js`, `hr-payroll/lock.js`, `hr-payroll/service.js`)
- `patients <-> patient-accounts` (`portal.routes.js` <-> `patient-accounts/{index,phone-change}.js` + `patients/service.js`)
- `audit <-> staff-access <-> authentication <-> subscriptions` (4-way loop via `permissions.js`, `passwords.js`, `auth.routes.js`, `subscriptions/access.js`, `audit/index.js`)

### 5.3 Business Logic & Concurrency Findings `[VERIFIED IN CODE]`
- **Payroll (`hr-payroll/`, `hr-statutory/`):**
  - **Double-run bug:** `payroll_runs` `UNIQUE NULLS NOT DISTINCT (organization_id, branch_id, period_start)` permits both a branch run (`branch_id = A`) and an org-wide run (`branch_id = NULL`) for the same month; `calculateRun` (`service.js:153`) does not exclude employees in branch runs.
  - **Mid-period LOP over-deduction:** `engine.js:82-85, 237-248` counts `not_employed` days (including week offs/holidays) as full `lopDays` and divides by `fixed_days` (e.g. 26) or `working_days`, zeroing out pay for partial-month joiners/exiters.
  - **Half-day paid leave + incomplete/reduced day:** `engine.js:90-101` ignores `leave?.isPaid` on `incomplete` and `reduced_hours` days.
  - **Unapproved multi-month policy double-count:** `service.js:114-124` only counts `installmentsUsed` from `'approved'` runs, double-applying `one_time` policies if two runs are calculated before approval.
  - **Statutory mismatch:** `hr-statutory/calc.js:125-130` prorates all earnings in `earnedGross`, ignoring `includeInDayRate`.
- **Leave (`hr-leave/`):**
  - **TOCTOU race:** `decide` (`routes.js:516-604`) and `request-info` (`L616-652`) read `r` *before* acquiring `.forUpdate()` and evaluate pre-lock state; HR `cancel` (`L656-690`) takes no lock at all.
  - **Self-cancel payroll bypass:** `POST /me/leave/requests/:id/cancel` (`L326-363`) skips `assertRangeNotPayrollLocked`.
  - **Exit date gaps:** `validateApplication` ignores `exit_date`, and `PATCH /hr/employees/:id` does not clear `exit_date` upon reactivation.
- **Tasks & Shift Requests (`tasks/`, `org-structure/`):**
  - `taskAccess` (`tasks/service.js:13-31`) allows creator/manager assignees to close `requires_review` tasks via `PATCH /tasks/:id` (`updateTask`), bypassing `reviewTask`; `!task.branch_id` grants cross-branch access to unassigned tasks; reassignment omits updating `tasks.branch_id`.
  - `shift-requests.js:188-226`: `swap` silently no-ops if `current_shift_id` is `null`, applies stale `current_shift_id`, and allows `swap_with_employee_id` to approve their own swap.
- **Clinic & Patient Portal (`clinic/`, `patients/`, `patient-accounts/`):**
  - `bookAppointment` and `addWalkIn` (`clinic/service.js:74-89, 162-168`) check `idempotency_key` *before* `loadDoctor(..., { lock: true })`, throwing uncaught `23505` `500`s on concurrent retries.
  - `portal.routes.js:424-455` reads `mine.status` (`.limit(100)` truncated) without locking before cancelling, allowing online cancellation after check-in/call.
  - `patients/service.js:251-323`: `selfRegister` lacks `contacts` lock, allowing duplicate patients / multiple authorized `'self'` links under concurrency.
  - `queue` `requeue` (`clinic/service.js:212-255`) lacks today-only guard, crashes `500` on same-day `queue_one_active_per_day` conflict, and omits `checked_in_at` when requeueing never-checked-in `no_show`s.
- **Background Jobs (`core/jobs.js`, `api/v1/index.js`):**
  - `runTaskReminders` (`reminders/task-deadlines.js:17-20`) runs for all `active` orgs regardless of `SUNTEK_MGT` subscription status.
  - `runAttachmentRetention` (`retention/claim-files.js:22-43`) holds DB `FOR UPDATE` row locks across S3/local `storage.remove()` HTTP calls; one failing object blocks the entire batch.
  - All 4 jobs run inside the API Node process via `setInterval` — scaling API horizontally will run `subscription_expiry_warnings`, `claim_attachment_retention`, `task_deadline_reminders`, and `whatsapp_retry_sweep` concurrently across every API replica (mitigated partially by DB unique keys/row locks, except `claim_attachment_retention` contends on the first 100 rows).

---

## 6. Frontend Architecture

### 6.1 Routing, State & API Client `[VERIFIED IN CODE]`
- **State & Caching:** TanStack Query (`staleTime: 30_000`, `refetchOnWindowFocus: false`) + 3 isolated in-memory token stores (`api-client.js`, `patient-api.js`, `platform-api.js`). Staff `api-client.js` implements single-flight refresh mutex, `REFRESH_RACE` retry, and ~2-minute backoff for `502`/`503`/`504`/network failures with `ServiceStatus` banner (`DEMO_REFRESHING`).
- **Critical & High Frontend Bugs:**
  1. **`PlatformApp.jsx` standalone crash & redirect loop:** Missing `export default` breaks `React.lazy` in `Root.jsx:22`; hardcoded `/platform` links loop on `* -> /platform`.
  2. **`PatientsPages.jsx:389-390` crash:** `setStatus.onSuccess` calls `refresh()` with no argument (`setQueryData(['patient', id], undefined)`), immediately crashing at `p.fullName` (`L411`).
  3. **`PatientApp.jsx:24` bundle leak:** Imports `{ TrackPage }` from staff `QueuePages.jsx`, bundling staff auth/API/clinic modules into `dist-patient`.
  4. **`MgtApp.jsx` & `OpsApp.jsx` drift:** Broken route `/attendance/requests` vs `attendance/regularizations`, wrong guards (`users.read`/`branches.read` vs `.manage`, `payroll.manage` on read views, `attendance.read` blocking managers on `attendance/employees/:id`, `employees.manage` blocking `employees.read`), missing `/approvals`, missing `CheckInButton`, and `OwnerDashboardPage` rendering clinic KPIs + broken `/clinic` link inside `MgtApp`.
  5. **`App.jsx:184` unguarded route:** `attendance/employees/:id` lacks `<RequirePermission>`.
  6. **Product/Role placement defects:** `MessagingPage` (`SignInCodesCard` for employee OTP fallback) gated under `SUNTEK_OPS` instead of `SUNTEK_MGT`; `ClaimsAdminPage` & `navigation.js:266` expose loan settings/approvals UI to `organization_admin` despite HR/Owner-only backend rules; `navigation.js` hides `Patient privacy` from receptionists and `Analytics` from doctors/nurses/receptionists while `OpsLayout` shows them; `PayrollPages` shows payment checkboxes without `payroll.pay`; `OwnerDashboardPage` shows `"null%"` and `"null min"`; UTC/browser-local dates in `attendance/format.js`, `PayrollPages`, `OwnerDashboardPage`, `HolidaysPage`.

---

## 7. Database Architecture

### 7.1 Schema & Ownership Summary `[VERIFIED IN CODE]`
- **Total Tables:** **73 tables** across migrations `M01`–`M32` (`apps/api/src/db/migrations/`), all inside a single PostgreSQL `public` schema:
  - **Shared / Tenancy Core (6):** `organizations`, `branches`, `users`, `user_role_assignments`, `auth_sessions`, `audit_logs`.
  - **Platform Control Plane (11):** `platform_admins`, `platform_sessions`, `platform_audit_logs`, `user_invites`, `products`, `product_modules`, `organization_subscriptions`, `subscription_history`, `product_agreements`, `agreement_acceptances`, `subscription_notifications`.
  - **Suntek-HRS (`SUNTEK_MGT`, 34):** `departments`, `designations`, `shifts`, `holidays`, `employees`, `otp_challenges`, `attendance_policies`, `attendance_punches`, `attendance_days`, `attendance_regularizations`, `leave_types`, `leave_balance_adjustments`, `leave_requests`, `payroll_settings`, `salary_components`, `salary_structures`, `salary_structure_lines`, `pay_policies`, `payroll_runs`, `payroll_items`, `payroll_adjustments`, `statutory_rules`, `employee_statutory`, `employee_messages`, `employee_message_recipients`, `tasks`, `task_comments`, `task_reminders`, `employee_claims`, `claim_repayments`, `claim_attachments`, `employee_device_registrations`, `shift_change_requests`, `profile_update_requests`.
  - **Suntek-OPR (`SUNTEK_OPS`, 22):** `patient_settings`, `privacy_notice_versions`, `contacts`, `patients`, `contact_patient_links`, `consents`, `patient_duplicate_flags`, `data_principal_requests`, `doctors`, `doctor_schedules`, `doctor_time_off`, `appointments`, `queue_counters`, `queue_entries`, `patient_accounts`, `patient_account_otps`, `patient_account_sessions`, `patient_account_clinics`, `whatsapp_channels`, `whatsapp_inbound_events`, `whatsapp_conversations`, `notification_log`.

### 7.2 RLS, Triggers, FKs & Migration Risks `[VERIFIED IN CODE]`
- **RLS:** All tenant-owned tables enable and force RLS (`ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`) with canonical `NULLIF`/`COALESCE` policies (`M20` fixed `M14–16` empty-string UUID bugs on reused pooled connections). Platform-level tables (`platform_admins`, `platform_sessions`, `platform_audit_logs`, `products`, `product_modules`, `product_agreements`, `patient_accounts`, `patient_account_otps`, `patient_account_sessions`, `patient_account_clinics`, root `organizations`) have no RLS.
- **Triggers:** Append-only enforcement (`prevent_audit_mutation`) on `audit_logs`, `platform_audit_logs`, `subscription_history`, `agreement_acceptances`, `claim_repayments`; immutability guards on approved `payroll_runs`/`payroll_items`/`payroll_adjustments` (`M05`), approved `statutory_rules` (`M06` — gap: does not block `retired -> approved` transitions), and published/retired `product_agreements` (`M22`).
- **Missing Constraints & Indexes:**
  - `patient_account_clinics.contact_id` has **no FK constraint** (`M09`).
  - No partial unique index enforces 1 active `'self'` link per `(organization_id, contact_id)` in `contact_patient_links` or 1 active device per `(organization_id, employee_id)` in `employee_device_registrations`.
  - Missing indexes on high-traffic filter/join columns: `tasks (organization_id, assigned_to_employee_id, status)`, `tasks (organization_id, deadline) WHERE status NOT IN ('completed','cancelled')`, `appointments (organization_id, branch_id, appointment_date)`, `employee_claims (organization_id, status, claim_type)`, `claim_attachments (delete_after) WHERE deleted_at IS NULL`, `user_invites (organization_id, user_id)`.
- **Migration Risks:** Zero `CREATE INDEX CONCURRENTLY` or `NOT VALID` FK/CHECK patterns (causing `ACCESS EXCLUSIVE` table locks during deploy); `M03`/`M13`/`M18`/`M20`/`M23` have destructive or broken `down()` paths (and `M05` payroll guard functions query `payroll_runs` without `SECURITY DEFINER`).

---

## 8. Security Architecture

| Layer | Implemented Control `[VERIFIED IN CODE]` | Verified Gaps / Weaknesses `[VERIFIED IN CODE]` |
|---|---|---|
| **AuthN & Passwords** | Argon2id (`passwords.js`), 3 isolated JWT audiences/secrets (`healthos`, `healthos-patient`, `healthos-platform`), rotating `HttpOnly; SameSite=Strict` refresh cookies with family reuse revocation, `CSRF` header `X-Requested-With`. | Platform JWT lacks `sid` (unrevocable on logout/theft/password change); staff & platform login lockout `failed_login_count + 1` race bypass; no rate limit on `/change-password` or `/refresh`; `auth/refresh` clears cookie on 5xx DB errors; `PATIENT_REFRESH_COOKIE` path breaks on `/ops/patient-auth/*`. |
| **OTP & Invites** | HMAC-SHA256 hashed 6-digit OTPs, 5-min TTL, 5 attempts, `timingSafeEqual`, purpose/account-bound `patient_account_otps` (`M27`), SHA-256 hashed 7-day invite tokens. | Raw invite token logged in URL path (`GET /auth/invite/:token`); `phone-change.js` OTP attempt counter race; `otp.issue()` missing employee row lock (flood race); `verify-otp` error parity leak (`400` vs `429`) + unauthenticated OTP exhaustion; concurrent first-time employee OTP creates duplicate `users`. |
| **AuthZ & RBAC** | 37 permissions, 12 roles (`permissions.js`), owner-only separation (`OWNER_ONLY`), branch scoping (`req.auth.branchIds`), department scoping (`departmentScope`), route-authorization matrix test. | Branch IDOR on org-wide payroll runs & statutory CSV (`hr-payroll`, `hr-statutory`); branch HR reads all org sent messages; task creator/manager assignee bypasses `requires_review` via `PATCH`; email-less employee role promotion; swap partner self-approval; `/branches` bypasses `withProductGate`. |
| **Tenancy & DB** | `FORCE ROW LEVEL SECURITY`, composite tenant FKs (`M18`), `rolsuper`/`rolbypassrls` startup refusal, Semgrep `no-withsystem-in-tenant-modules`. | Semgrep rule omits `clinic`, `patients`, `agreements`, `audit`, `retention`, `reminders`; `GET /public/clinics/:slug` discloses HRMS-only/cancelled-OPS orgs; `/auth/me`, `/subscriptions`, `/agreements` leak invisible/planned product catalog state. |
| **Webhooks & Transport** | Helmet, CORS allowlist, `no-store` Cache-Control, HMAC-SHA256 `x-hub-signature-256` verification on raw JSON bytes, Caddy strict CSP & TLS. | `req.rawBody` missing on `/api/v1/ops/webhooks/whatsapp` (`401` on all Meta webhooks); CORS exact origin breaks on trailing slashes; `createMemoryStore` unbounded leak; `createRedisStore` ignores `MULTI` command errors; `REDACT_PATHS` misses `*.temporaryPassword`, `*.currentPassword`, `*.newPassword`, `*.demoCode`. |

---

## 9. Integration Architecture `[VERIFIED IN CODE]`

- **Adapter Pattern (`apps/api/src/integrations/*`):**
  1. **Meta WhatsApp Cloud API (`integrations/whatsapp/index.js`):** Graph API sender (`meta` | `console` | `none`), authentication OTP template + appointment template + interactive/text bot (`modules/whatsapp/bot.js`, `registration.js`), inbound event persistence (`whatsapp_inbound_events`), and 60-second retry sweep. *Issues:* webhook `rawBody` missing on `/ops` mount, `whatsapp_conversations` read without `.forUpdate()`, `bot.js` crashes in `choose_time` if patient link revoked mid-flow, hardcoded `'Asia/Kolkata'` instead of branch timezone.
  2. **MSG91 SMS (`integrations/sms/index.js`):** Flow v5 API (`msg91` | `console` | `none`) for OTPs, appointment confirmations, message alerts, and 3-day subscription expiry warnings. *Issues:* zero unit tests for `createMsg91Sms`; `APP_ENV=production` on `demo2` rejects `SMS_PROVIDER=console` for non-OTP alerts.
  3. **S3-Compatible Object Storage (`integrations/storage/index.js`):** AWS SDK v3 (`@aws-sdk/client-s3`) for claim attachments (`s3` | `local` | `none`), magic-byte MIME verification + 5 MB / 3-file limits + 60d/90d retention deletion job. *Issues:* zero unit tests for `createS3Storage`; `demo2` `APP_ENV=production` rejects `STORAGE_PROVIDER=local` (`503`); unused `downloadUrl` uses `inline` disposition without filename escaping.

---

## 10. Infrastructure Architecture `[VERIFIED IN CODE]` + `[DOCUMENTED IN REPO]`

- **CI/CD (`.github/workflows/ci.yml`):** 10 automated jobs covering lint/format, all unit tests + web coverage, domain subsets (`mgt`, `ops`, `platform`), 5 surface builds, Postgres 17 + Redis 7 integration tests + coverage, 7-weekday `demo-seed` verification, Gitleaks, npm audit + Semgrep, Playwright E2E, and an end-to-end Oracle `deploy-kit` test (ShellCheck, TLS DB cert generation, Caddy HTTPS verification, backup & restore drill).
- **Target Production Stack (`deploy/oracle/docker-compose.yml`, `Caddyfile`):** Single Oracle Cloud Always Free VM running `caddy:2.8-alpine` (ports 80/443 only, auto Let's Encrypt, CSP, HSTS, `geolocation=(self)` on staff domain, `geolocation=()` on patient domain), `api` (`node:22-alpine`, non-root `USER node`), `migrate` (one-shot), `postgres:17-alpine` (mandatory TLS `scram-sha-256`, `NOBYPASSRLS` `healthos_app` role), and `redis:7.4-alpine` (`--appendonly yes`). Daily `pg_dump` -> `age` encryption -> AWS CLI S3 upload + monthly automated `restore-drill.sh` via systemd timers.
- **Key Operational Gaps:** Single-VM single point of failure (SPOF) when scaling beyond initial pilot; no Prometheus/OpenTelemetry/APM metrics or distributed tracing; background jobs coupled to API container lifecycle; `alert: "background_job_failing"` relies on unconfigured external log platform alerts; `demo2` Render free plan runs without Redis (`createMemoryStore` leak risk).

---

## 11. Architecture Weaknesses and Risk Register `[VERIFIED IN CODE]`

| ID | Category | Location & Evidence | Why Problematic | Sev / Lik | Recommended Solution | Diff | Imm? |
|---|---|---|---|---|---|---|---|
| **W-01** | Surface / Crash | `apps/web/src/platform/PlatformApp.jsx:591-606`, `Root.jsx:22` | Missing `export default` + hardcoded `/platform` redirects crash standalone `platform` build | **Crit / High** | Add `export default`, make nav/fallback paths relative to basename | Easy | **YES** |
| **W-02** | Webhook / Auth | `apps/api/src/app.js:66-68`, `ops.routes.js:54-57` | `req.rawBody` skipped on `/api/v1/ops/webhooks/whatsapp`, breaking all Meta signatures | **High / High** | Capture `rawBody` whenever path ends with `/webhooks/whatsapp` (or `/ops/webhooks/`) | Trivial | **YES** |
| **W-03** | Security / Logs | `apps/api/src/app.js:34-39`, `auth.routes.js:179-182` | Raw 256-bit invite tokens logged in HTTP path logs | **High / Med** | Switch invite inspection to `POST /auth/invite/inspect` (body token) + scrub `:token` in log serializer | Easy | **YES** |
| **W-04** | AuthZ / IDOR | `hr-payroll/routes.js:125`, `hr-statutory/routes.js:399-435` | Branch-scoped users can read/modify/pay org-wide runs (`branch_id=null`) & any statutory CSV | **High / Med** | Reject `branch_id === null` & enforce `req.auth.branchIds` across both endpoints | Easy | **YES** |
| **W-05** | AuthZ / IDOR | `messages/index.js:284-320`, `tasks/service.js:13-31,214-258` | Branch HR sees all org sent messages; task creator/manager assignee bypasses review; `!task.branch_id` leaks cross-branch | **High / Med** | Filter sent messages by branch; restrict `PATCH /tasks/:id` status transitions & `branch_id=null` access | Easy | **YES** |
| **W-06** | Auth / Session | `platform/index.js:42-69,129-155,168-278`, `auth.service.js:204-250` | Platform JWT lacks `sid`/revocation; password change doesn't revoke sessions; login lockout race bypass; `REFRESH_RACE` missing on platform | **High / Med** | Bind `sid` + Redis/DB revocation; atomic SQL `failed_login_count` or `FOR UPDATE`; add refresh grace window | Med | **YES** |
| **W-07** | Auth / Privilege | `staff-access/users.routes.js:215-308` | Employee-only OTP accounts promotable to staff roles without password/session revocation; `reset-password` throws 500 | **High / Med** | Require `email` & `password_hash` before non-employee role assignment; revoke sessions on role change | Easy | **YES** |
| **W-08** | OTP / Race | `phone-change.js:175-206,284-294`, `otp/index.js:94-126`, `employee-login.js:60-156` | Concurrent requests bypass 5-attempt phone-change OTP lock, 30s/5-cap OTP cooldown, and create duplicate users on first OTP login | **High / Med** | Increment `attempts` inside locked tx; `FOR UPDATE` on `employees` in `otp.issue` & `verify-otp` | Easy | **YES** |
| **W-09** | UI Crash | `PatientsPages.jsx:378-395,411` | `setStatus` passes `undefined` to `setQueryData`, crashing Patient Detail immediately | **High / High** | Pass `data` to `refresh(data)` or call `invalidateQueries(['patient', id])` | Trivial | **YES** |
| **W-10** | Surface Isolation | `PatientApp.jsx:24`, `MgtApp.jsx`, `OpsApp.jsx` | Patient bundle includes staff `QueuePages`; `MgtApp`/`OpsApp` have broken links, missing `/approvals` & wrong guards | **High / High** | Move `TrackPage` to shared patient-safe module; drive `MgtApp`/`OpsApp` from unified `navigation.js` | Med | **YES** |
| **W-11** | Payroll Logic | `hr-payroll/service.js:149-155`, `engine.js:82-101`, `hr-statutory/calc.js:125-130` | Duplicate org+branch monthly runs; `fixed_days`/`working_days` LOP zeros partial-month joiners; half-day paid leave ignored on incomplete days | **High / High** | Exclude branch-covered employees or enforce 1 run/emp/month; fix prorated `not_employed` LOP & `includeInDayRate` | Med | **YES** |
| **W-12** | Concurrency / Leave | `hr-leave/routes.js:326-363,516-690`, `clinic/service.js:74-89,162-168`, `portal.routes.js:424-455` | Leave decide/cancel TOCTOU; self-cancel bypasses payroll lock; booking idempotency race 500s; online cancel after check-in | **High / Med** | Acquire `forUpdate()` before reading state; check payroll lock on self-cancel; handle `23505` idempotency inside lock | Med | **YES** |
| **W-13** | Cross-Product Coupling | `M18` (`doctors.department_id -> departments`), `clinic/routes.js:92,106`, `MessagingPage.jsx` | `SUNTEK_OPS` FKs to `SUNTEK_MGT` `departments`; employee OTP fallback UI trapped in `SUNTEK_OPS` `MessagingPage` | **Med / High** | Decouple clinical specialties from HR `departments`; move `SignInCodesCard` to org/MGT settings | Med | Soon |
| **W-14** | Circular Deps & Shared DB | 8 module cycles (`hr-attendance <-> hr-leave <-> hr-payroll`, etc.); 17 modules on `users`/`organizations` | Prevents extracting independent services, hinders testing, propagates schema changes globally | **Med / High** | Break cycles via `core/time.js`, internal facades, and transactional outbox events | Hard | Roadmap |
| **W-15** | Background Workers | `api/v1/index.js:76-107`, `reminders/`, `retention/`, `rate-limit.js` | In-process `setInterval` jobs block horizontal API scaling; `runTaskReminders` ignores product status; `retention` locks across S3 I/O; memory rate-limit leaks | **Med / Med** | Extract `worker.js` with DB/Redis leases; check `SUNTEK_MGT` active status; release lock before S3 delete; add TTL sweep to memory store | Med | Soon |
| **W-16** | Observability & Testing | Missing OTel tracing, metrics, `createMsg91Sms`/`createS3Storage` tests, load tests | Blind to slow queries, pool saturation, and live provider regressions at scale | **Med / Med** | Add OTel + Prometheus `/metrics` (internal), MSG91/S3 contract tests, and k6 concurrency benchmarks | Med | Roadmap |

---

## 12. Recommended Target Architecture `[PROPOSED TARGET]`

### Architecture Pattern Comparison

| Option | Operational Cost & Complexity | Failure & Data Isolation | Team Velocity (Early-to-Growth) | Recommendation |
|---|---|---|---|---|
| **1. Keep Current Monolith (Patched)** | Lowest (1 VM) | Poor: OOM/crash in WhatsApp or payroll takes down entire hospital; shared schema blocks independent deploy | Fast initially, degrades as cycles/tables grow | Insufficient for commercial multi-product SaaS |
| **2. Pure Microservices (10+ services + Kafka + K8s)** | Very High (K8s, service mesh, distributed sagas, 3+ DevOps engineers) | High, but high network/distributed-transaction latency & complexity | Slow for small team; over-engineered for current scale | **Reject:** violates operational simplicity & budget |
| **3. Hybrid Modular Domain Architecture (Recommended)** | **Low–Moderate** (4 cohesive units: Control Plane, Identity, Suntek-HRS, Suntek-OPR + Redis + Postgres schemas/DBs on Compose/Managed VMs) | **High:** Each product owns its runtime, worker, and DB schema/instance; Identity & Control Plane isolate cross-cutting concerns | **Optimal:** Clean bounded contexts without microservice sprawl; scales vertically & horizontally per product | **ADOPT** |

### Target Component Architecture
1. **API Gateway / Edge BFF (Caddy + Lightweight Node/Fastify BFF or Caddy + JWT Auth Subrequest):** Terminates TLS, enforces HSTS/CSP, verifies `EdDSA`/`RS256` JWTs via Identity JWKS, checks Redis revocation (`sid`) & cached product entitlements, injects signed internal `X-Auth-Context`, and routes `/api/identity/*`, `/api/platform/*`, `/api/hrs/*`, `/api/ops/*`.
2. **Platform Control Plane (`services/platform` + `platform_db`):** Owns `organizations` master directory, `branches` master registry, `products`, `organization_subscriptions`, `subscription_history`, `product_agreements`, `agreement_acceptances`, billing webhook adapters (future Razorpay/Stripe), and `platform_audit_logs`. Publishes `org.*`, `branch.*`, `subscription.*`, and `agreement.*` events via Transactional Outbox.
3. **Shared Identity & Access Service (`services/identity` + `identity_db`):** Owns global `identities` (decoupled from single-tenant `users` so one clinician/staff/patient can hold memberships across multiple organizations), `organization_memberships`, `user_role_assignments`, future SSO/OIDC connectors, `sessions` (`sid`, `family_id`, rotating refresh tokens), `otp_challenges`, `invites`, and `patient_accounts`. Signs short-lived asymmetric `EdDSA` JWTs and publishes `session.revoked` / `membership.changed` to Redis for instant revocation.
4. **Independent Product: Suntek-HRS (`services/hrs-api` + `services/hrs-worker` + `hrs_db`):** Owns `departments`, `designations`, `shifts`, `holidays`, `employees`, `attendance_*`, `leave_*`, `payroll_*`, `statutory_rules`, `employee_claims`, `claim_repayments`, `claim_attachments` (metadata + S3 keys), `tasks`, `employee_messages`, plus local read-only projections of `org_snapshot` & `branch_snapshot` (including geofence coords/TZ). Runs payroll batch, retention, and task reminder workers out-of-band.
5. **Independent Product: Suntek-OPR (`services/ops-api` + `services/ops-worker` + `opr_db`):** Owns `clinic_specialties` (decoupled from HR `departments`), `doctors`, `doctor_schedules`, `doctor_time_off`, `patients`, `contacts`, `contact_patient_links`, `consents`, `privacy_notice_versions`, `patient_duplicate_flags`, `data_principal_requests`, `appointments`, `queue_counters`, `queue_entries`, `whatsapp_*`, `notification_log`, plus `org_snapshot`/`branch_snapshot`. Runs WhatsApp retry sweep and appointment reminder workers independently.
6. **Why This Tech Stack Fits (No K8s Needed Now):** PostgreSQL 17 schemas/databases + `FORCE ROW LEVEL SECURITY` provide strong ACID + tenant isolation without operational sharding overhead; Redis 7.4 Streams + Transactional Outbox give reliable at-least-once event delivery, instant JWT revocation, and shared rate limiting on a single lightweight dependency; Docker Compose across 1–3 VMs (or managed DB + app VMs) supports multi-hundred-hospital scale before Kubernetes becomes justified.


---

## 13. Architecture Diagrams `[PROPOSED TARGET]` & `[VERIFIED IN CODE]`

All full-page Mermaid diagrams are also maintained in [ARCHITECTURE_DIAGRAMS.md](file:///home/ubuntu/.gemini/antigravity/brain/69d3f4e6-89bf-4afd-be3e-337aa67a5b71/ARCHITECTURE_DIAGRAMS.md). Key flows are embedded below:

### 13.1 Target Ecosystem Overview

```mermaid
flowchart TB
  Web["Frontend Apps (Unified Shell / HRS / OPR / Patient / Platform)"] --> Caddy["Edge Proxy (Caddy TLS/HSTS/CSP)"]
  Caddy --> GW["API Gateway / BFF (JWKS Verify, Revocation & Entitlement Cache)"]
  GW --> Plat["Platform Control Plane (platform_db)"]
  GW --> Ident["Shared Identity Service (identity_db)"]
  GW --> HRS["Suntek-HRS API + Worker (hrs_db)"]
  GW --> OPR["Suntek-OPR API + Worker (opr_db)"]
  Plat -.->|Outbox Events| Redis[("Redis Streams + Cache")]
  Ident -.->|Outbox + Revocation| Redis
  Redis -.-> HRS
  Redis -.-> OPR
  HRS --> S3[("Private S3 / OCI Object Storage")]
```

### 13.2 Target Transactional Outbox + Idempotency Flow

```mermaid
sequenceDiagram
  participant Client
  participant API as Product API
  participant DB as Product PostgreSQL DB
  participant Relay as Outbox Relay Worker
  participant Bus as Redis Streams
  participant Worker as Downstream Consumer

  Client->>API: POST /hrs/v1/payroll/runs/:id/approve (Idempotency-Key)
  API->>DB: BEGIN + set_config(org_id)
  API->>DB: Lock & approve run + insert outbox_events (payroll.run_approved.v1)
  DB-->>API: COMMIT
  API-->>Client: 200 OK
  Relay->>DB: SELECT ... FROM outbox_events WHERE status='pending' FOR UPDATE SKIP LOCKED
  Relay->>Bus: XADD domain.events (event_id, traceparent, payload)
  Relay->>DB: UPDATE outbox_events SET status='published'
  Bus->>Worker: Deliver event
  Worker->>DB: INSERT INTO processed_events ON CONFLICT DO NOTHING
  Worker->>Worker: Generate payslip alerts / fail -> exponential backoff -> DLQ
```

---

## 14. Detailed Target Folder Structure `[PROPOSED TARGET]`

```text
suntek-platform/
├── package.json                       # npm/pnpm workspaces root
├── turbo.json                         # task caching (lint, test, build)
├── .github/workflows/                 # path-filtered CI per service + e2e + deploy-kit
├── .semgrep/                          # static tenant/money/XSS/secret rules across all services
├── packages/                          # shared internal libraries (pure, acyclic, zero DB state)
│   ├── contracts/                     # OpenAPI / Zod schemas, error envelopes, event schemas (v1)
│   │   ├── errors/                    # AppError, standard error codes
│   │   ├── events/                    # org.*, branch.*, subscription.*, identity.*, payroll.*, clinic.*
│   │   └── http/                      # shared Zod primitives (UUID, IST date, phone E.164, money)
│   ├── auth-sdk/                      # JWKS EdDSA/RS256 verifier, X-Auth-Context parser, RBAC/ABAC guard
│   ├── db-tenancy/                    # Knex pool factory, withTenant/withSystem, RLS migration helpers, outbox lib
│   ├── money/                         # BigInt paise arithmetic, Indian currency formatting
│   ├── time/                          # IANA timezone, IST calendar math (zero browser-local assumptions)
│   ├── observability/                 # Pino logger + REDACT_PATHS, OpenTelemetry SDK, Prometheus metrics
│   ├── integrations/                  # Provider adapters: meta-whatsapp, msg91-sms, s3-storage, email
│   └── ui/                            # Shared Tailwind 4 design system, Button, Card, Table, Form, ErrorBoundary
├── services/
│   ├── gateway/                       # BFF / API Gateway (JWKS verify, Redis revocation/entitlement check, proxy)
│   ├── platform/                      # Platform Control Plane
│   │   ├── src/
│   │   │   ├── modules/               # organizations, branches, catalog, subscriptions, agreements, admins, audit
│   │   │   ├── workers/               # expiry-warnings, outbox-relay
│   │   │   └── server.js
│   │   ├── db/migrations/             # Owns platform_db only
│   │   └── tests/
│   ├── identity/                      # Shared Identity & Access Service
│   │   ├── src/
│   │   │   ├── modules/               # identities, memberships, staff-auth, employee-otp, patient-auth, sso, invites, sessions, rbac
│   │   │   ├── workers/               # outbox-relay, session-cleanup
│   │   │   └── server.js
│   │   ├── db/migrations/             # Owns identity_db only
│   │   └── tests/
│   ├── hrs/                           # Suntek-HRS (HRMS & Payroll)
│   │   ├── src/
│   │   │   ├── api.js                 # HTTP API entrypoint
│   │   │   ├── worker.js              # Standalone worker (payroll batch, retention, reminders, outbox)
│   │   │   ├── projections/           # Read-only replicas of org_snapshot, branch_snapshot, user_snapshot
│   │   │   └── modules/               # org-structure, employees, device, attendance, leave, payroll, statutory, claims, tasks, messages, analytics
│   │   ├── db/migrations/             # Owns hrs_db only
│   │   └── tests/
│   └── opr/                           # Suntek-OPR (Hospital Operations)
│       ├── src/
│       │   ├── api.js                 # HTTP API entrypoint
│       │   ├── worker.js              # Standalone worker (WhatsApp retry, appt reminders, outbox)
│       │   ├── projections/           # org_snapshot, branch_snapshot, user_snapshot
│       │   └── modules/               # specialties, doctors, schedules, patients, privacy-consent, appointments, queue, portal, whatsapp, analytics
│       ├── db/migrations/             # Owns opr_db only
│       └── tests/
├── apps/
│   ├── shell-web/                     # Unified staff/employee shell (mounts HRS & OPR modules per entitlements)
│   ├── hrs-web/                       # Standalone Suntek-HRS web build (reuses @suntek/hrs-ui + shell nav)
│   ├── opr-web/                       # Standalone Suntek-OPR web build (reuses @suntek/opr-ui + shell nav)
│   ├── patient-web/                   # Isolated patient website (zero staff imports; own tracking component)
│   └── platform-web/                  # Isolated platform operator console
├── deploy/
│   ├── compose/                       # Production Docker Compose (Caddy, Gateway, 4 services, workers, DB, Redis)
│   ├── oracle/                        # Always Free / Multi-VM provisioning, TLS certs, systemd backups & restore drills
│   └── env/                           # Secret-free .env.example per service
├── tests/
│   ├── e2e/                           # Playwright full-stack journeys against production builds
│   ├── load/                          # k6 stress tests (queue polling, check-in burst, 1k payroll)
│   └── chaos/                         # Service outage & Redis/DB failover isolation tests
└── docs/                              # Architecture, ADRs, OpenAPI specs, runbooks
```

---

## 15. Current-to-Target Mapping `[VERIFIED IN CODE]` → `[PROPOSED TARGET]`

| Current Location (`apps/api/src`, `apps/web/src`) | Target Location | Refactoring Action |
|---|---|---|
| `apps/api/src/core/{db,errors,logger,money,time,validate}.js` | `packages/{db-tenancy,contracts,observability,money,time}` | Publish as workspace packages with strict versioned interfaces |
| `apps/api/src/integrations/{sms,whatsapp,storage}/` | `packages/integrations/` | Keep adapter interface; add MSG91 & S3 unit/contract tests |
| `apps/api/src/modules/platform/`, `organizations/`, `branches/`, `subscriptions/`, `agreements/` | `services/platform/` | Extract control plane; emit `org.*`/`branch.*`/`subscription.*` outbox events |
| `apps/api/src/modules/authentication/`, `staff-access/`, `otp/`, `patient-accounts/` | `services/identity/` | Global `identities` + `memberships`, asymmetric EdDSA JWKS, Redis revocation |
| `apps/api/src/modules/{org-structure,hr-*,device,tasks,messages,retention,reminders}` + workforce/owner `analytics` | `services/hrs/` (`api.js` + `worker.js`) | Break 8 cycles, move background jobs to `worker.js`, own `hrs_db` |
| `apps/api/src/modules/{patients,clinic,whatsapp,notifications}` + clinic `analytics` | `services/opr/` (`api.js` + `worker.js`) | Decouple `doctors.department_id` from HR `departments`, own `opr_db` |
| `apps/api/src/modules/audit/` | Distributed per service + centralized stream | Local immutable `audit_logs` per service DB + async stream to Platform Audit sink |
| `apps/web/src/components/`, `lib/` | `packages/ui/`, `packages/auth-sdk/` | Share components, tokens, IST date utils, money formatters |
| `apps/web/src/app/`, `mgt/`, `ops/` | `apps/shell-web`, `hrs-web`, `opr-web` | Unify navigation/guards from `packages/contracts` so `hrs-web`/`opr-web` never drift |
| `apps/web/src/patient/` | `apps/patient-web/` | Remove `QueuePages.jsx` import; embed standalone `TrackView` |
| `apps/web/src/platform/` | `apps/platform-web/` | Add default export, clean relative routing, isolate from hospital login UI |

---

## 16. API and Event Contracts `[PROPOSED TARGET]`

### 16.1 Standardized HTTP API Surface (via API Gateway)
- **Identity (`/api/identity/v1`):** `POST /auth/login`, `POST /auth/otp/request`, `POST /auth/otp/verify`, `POST /auth/refresh`, `POST /auth/logout`, `POST /auth/switch-org`, `GET /.well-known/jwks.json`, `POST /invites/inspect` (body token — never URL path), `POST /invites/accept`, `POST /patient-auth/*`, `POST /sso/callback` (future).
- **Platform Control Plane (`/api/platform/v1`):** `POST /organizations`, `PUT /organizations/:id/subscriptions/:productCode`, `POST /agreements`, `POST /agreements/:id/publish`, `GET /orgs/:id/branches`, `PATCH /orgs/:id/branches/:branchId`.
- **Suntek-HRS (`/api/hrs/v1`):** `/employees`, `/attendance`, `/leave`, `/payroll`, `/statutory`, `/claims`, `/tasks`, `/messages`, `/analytics/workforce`, `/analytics/owner`.
- **Suntek-OPR (`/api/ops/v1`):** `/patients`, `/privacy`, `/doctors`, `/appointments`, `/queue`, `/public/clinics/:slug`, `/public/track/:code`, `/webhooks/whatsapp`, `/analytics/clinic`.
- **Mandatory Contract Rules:** OpenAPI 3.1 generated/validated from Zod schemas in `packages/contracts`; standard error envelope `{ error: { code, message, product, requestId, traceId, details? } }`; `Idempotency-Key` header mandatory on bookings, walk-ins, claims, payouts, and payroll finalization.

### 16.2 Versioned Domain Event Envelope (Outbox → Redis Streams)
```json
{
  "eventId": "uuid-v7",
  "eventType": "subscription.changed.v1",
  "occurredAt": "2026-11-30T10:00:00.000Z",
  "organizationId": "uuid",
  "correlationId": "req-uuid",
  "producer": "platform",
  "schemaVersion": 1,
  "payload": {
    "productCode": "SUNTEK_OPS",
    "status": "suspended",
    "effectiveStatus": "suspended",
    "version": 4
  }
}
```
- **Core Events:** `org.created.v1`, `org.status_changed.v1`, `branch.upserted.v1`, `subscription.changed.v1`, `agreement.published.v1`, `agreement.accepted.v1`, `identity.user_updated.v1`, `identity.session_revoked.v1`, `hrs.payroll_approved.v1`, `hrs.leave_info_requested.v1`, `opr.appointment_booked.v1`.
- **Reliability Semantics:** At-least-once delivery via Transactional Outbox (`FOR UPDATE SKIP LOCKED`) + consumer deduplication via `processed_events (consumer, event_id)` PK + exponential backoff (`1s, 5s, 30s, 2m, 10m`) + Dead-Letter Stream (`domain.events.dlq`) with alerting and manual replay CLI.

---

## 17. Database Ownership Model `[PROPOSED TARGET]`

| Database / Schema | Owning Service | Owned Tables | Replicated Projections (Read-Only, Event-Fed) |
|---|---|---|---|
| `platform_db` | `services/platform` | `organizations`, `branches`, `products`, `product_modules`, `organization_subscriptions`, `subscription_history`, `product_agreements`, `agreement_acceptances`, `subscription_notifications`, `platform_admins`, `platform_sessions`, `platform_audit_logs`, `outbox_events` | None (source of truth for tenants & entitlements) |
| `identity_db` | `services/identity` | `identities`, `organization_memberships`, `user_role_assignments`, `auth_sessions`, `user_invites`, `otp_challenges`, `patient_accounts`, `patient_account_otps`, `patient_account_sessions`, `patient_account_clinics`, `outbox_events` | `org_snapshot`, `branch_snapshot` |
| `hrs_db` | `services/hrs` | `departments`, `designations`, `shifts`, `holidays`, `employees`, `employee_device_registrations`, `attendance_*`, `leave_*`, `payroll_*`, `statutory_rules`, `employee_statutory`, `employee_claims`, `claim_repayments`, `claim_attachments`, `tasks`, `task_comments`, `task_reminders`, `employee_messages*`, `shift_change_requests`, `profile_update_requests`, `audit_logs`, `outbox_events`, `processed_events` | `org_snapshot`, `branch_snapshot`, `identity_snapshot` |
| `opr_db` | `services/opr` | `clinic_specialties`, `doctors`, `doctor_schedules`, `doctor_time_off`, `patients`, `contacts`, `contact_patient_links`, `consents`, `privacy_notice_versions`, `patient_duplicate_flags`, `data_principal_requests`, `appointments`, `queue_counters`, `queue_entries`, `whatsapp_*`, `notification_log`, `audit_logs`, `outbox_events`, `processed_events` | `org_snapshot`, `branch_snapshot`, `identity_snapshot` |

**Cross-Service Integrity Rule:** Zero foreign keys across databases. Service-to-service references store UUIDs plus immutable snapshot fields where historical audit fidelity is needed (e.g., `approved_by_name_snapshot` on finalized payroll).

---

## 18. Authentication and Tenancy Model `[PROPOSED TARGET]`

### 18.1 Global Identity + Multi-Org Membership (Solving Current Single-Org `users` Limit)
- Currently (`M01:L67`), `users_email_unique` on `(lower(email))` ties one email globally to **one** `organization_id`. A doctor consulting at two hospitals or an HR consultant managing two clinics cannot use the same email across organizations.
- **Target Model:** Split `identities (id, email, phone_e164, password_hash, full_name, status)` from `organization_memberships (id, identity_id, organization_id, status)` and `user_role_assignments (membership_id, role_key, branch_id)`. On login, Identity returns active memberships; if >1, user selects an org (or switches via `POST /auth/switch-org`), receiving an org-scoped access token (`sub: identity_id`, `mid: membership_id`, `org: organization_id`, `roles`, `branchIds`, `sid`, `jti`).

### 18.2 Token, Revocation & ABAC Architecture
- **Asymmetric `EdDSA` (Ed25519) JWTs (5–15 min TTL):** Signed by Identity private key, verified locally in <0.2 ms by Gateway/HRS/OPR via cached JWKS public keys (eliminates shared `APP_SECRET_KEY` distribution).
- **Immediate Revocation:** `sid` is checked against Redis `revoked:sid:<sid>` (and `revoked:org:<orgId>`). Any logout, password reset, user disable, role change, or org suspension writes to Redis immediately with a 15-minute TTL.
- **RBAC + ABAC:** Coarse RBAC (`permissions`) + attribute-based scopes (`branchIds`, `departmentScope`, `reportingManagerId`, `doctorUserId`, `productEntitlement`) serialized into signed `X-Auth-Context` from the Gateway (or verified directly from JWT claims + local policy evaluator).
- **Dual-Layer Tenancy:** Application repositories ALWAYS include `WHERE organization_id = $orgId` AND execute inside `withTenant(db, orgId, ...)` setting transaction-local `app.current_organization_id` under `FORCE ROW LEVEL SECURITY`.

---

## 19. Migration Roadmap `[PROPOSED TARGET]`

Summarized below; full file-by-file breakdown, DB/API/infra diffs, risks, and rollback plans are in [IMPLEMENTATION_ROADMAP.md](file:///home/ubuntu/.gemini/antigravity/brain/69d3f4e6-89bf-4afd-be3e-337aa67a5b71/IMPLEMENTATION_ROADMAP.md):
- **Phase 0 (Weeks 1–2) — Immediate Security & Bug Hardening:** Fix W-01..W-12 (PlatformApp crash, webhook rawBody, invite token log leak, payroll/message/task IDORs, login/OTP races, PatientDetail crash, `PatientApp` bundle leak, payroll LOP/double-run bugs, `demo2` env gating).
- **Phase 1 (Weeks 3–5) — Monolith Hygiene & Worker Extraction:** Break all 8 circular dependencies, move 4 background jobs into `apps/api/src/worker.js` with distributed leases, bring `MgtApp`/`OpsApp` up to parity with unified `navigation.js`.
- **Phase 2 (Weeks 6–8) — Schema Decoupling & Transactional Outbox:** Sever `doctors.department_id -> departments` FK via `clinic_specialties`, deploy `outbox_events` + `processed_events` + Redis Streams relay.
- **Phase 3 (Weeks 9–13) — Identity & Control Plane Extraction:** Extract `services/identity` (`identity_db`, EdDSA JWKS, Redis revocation, global `identities` + `memberships`) and `services/platform` (`platform_db`).
- **Phase 4 (Weeks 14–19) — HRS & OPR Service/DB Split:** Separate `hrs_db` and `opr_db` (schema-first, then dedicated DBs), replicate `org_snapshot`/`branch_snapshot`, run `services/hrs` and `services/opr` independently.
- **Phase 5 (Weeks 20–24) — Gateway/BFF, UI Federation & Scale Proof:** Deploy API Gateway/BFF, `@suntek/ui` package, OpenTelemetry tracing, k6 load testing, and chaos isolation gates in CI.

---

## 20. Testing and Acceptance Criteria `[PROPOSED TARGET]`

| Test Tier | Current State `[VERIFIED IN CODE]` | Target Additions & Measurable Acceptance Criteria |
|---|---|---|
| **Unit** | 25 API files, 20 Web files (coverage floor 29% web, none on API unit) | Add MSG91 & S3 adapter tests, OTel/outbox tests, 13 untested web feature modules; raise web coverage floor ≥70%, API unit ≥80%. |
| **Integration** | 39 API suites (Postgres 17, 78% line floor) | Add `createRedisStore` fail-open tests with real Redis; add concurrency race tests (10 parallel logins/OTPs/bookings/leave approvals). |
| **Contract** | None | OpenAPI schema validation + event-payload JSON Schema tests in `packages/contracts`; CI fails on breaking API/event schema drift. |
| **DB Isolation** | `tenant-isolation.test.js` checks all RLS tables | Keep 100% RLS policy shape verification; add automated check that **0 FKs** cross domain schemas (`hrs`/`opr`/`identity`/`platform`). |
| **E2E** | 4 serial Playwright tests on Vite dev servers | Expand to 20 critical journeys running against **production Caddy/Nginx builds** across all 5 surfaces (`staff`, `hrs`, `opr`, `patient`, `platform`). |
| **Load & Stress** | None | k6 suite in CI/pre-release: 200 req/s queue polling + 50 concurrent check-ins + 1,000-employee payroll calc; p95 <250 ms API, 0 deadlocks, 0 duplicate tokens. |
| **Chaos / Failure Injection** | None | Kill `opr` API/DB and verify 0% error rate on `hrs`; drop Redis and verify rate limiter fail-open + DB lockout continuity; replay outbox events 5x and verify exactly-once business effect. |
| **Backup & Restore** | Automated `restore-drill.sh` in CI `deploy-kit` | Verify monthly automated encrypted S3 backup + restore drill on live Oracle VM with RPO ≤ 24h (or PITR WAL archiving for ≤ 5m RPO) and RTO ≤ 30 min. |

---

## 21. Deployment Strategy `[VERIFIED IN CODE]` → `[PROPOSED TARGET]`

- **Pilot Go-Live (Current `main` -> Oracle Cloud):** Keep the single-VM `deploy/oracle/docker-compose.yml` stack (Caddy + API + Worker + Postgres 17 TLS + Redis 7.4) with Phase 0 + Phase 1 applied. Avoid Kubernetes until multi-node horizontal scaling is required (>30–50 concurrent clinics or HA SLA >99.9%).
- **Growth Evolution (Phase 3–5):**
  1. Separate **Database Server / Managed PostgreSQL** (with PgBouncer transaction pooling on app traffic + direct URL for migrations + WAL archiving for 5-minute RPO).
  2. Run `gateway`, `identity`, `platform`, `hrs-api`, `hrs-worker`, `opr-api`, `opr-worker` as independent Docker Compose / Nomad / ECS containers behind Caddy/ALB with blue-green or rolling health-checked deploys (`/health/ready`).
  3. Serve static frontend bundles via CDN/Caddy with strict `CSP`, `Permissions-Policy`, and zero cross-surface code leakage.

---

## 22. Operational Strategy `[PROPOSED TARGET]`

- **Observability:** Standardize Pino JSON logs + W3C `traceparent` + OpenTelemetry Collector exporting traces and Prometheus metrics (`http_request_duration_seconds`, `db_pool_waiting_count`, `outbox_lag_seconds`, `dlq_size`, `job_consecutive_failures`) to Grafana/Alertmanager (or lightweight Grafana Cloud/self-hosted stack).
- **Alerting SLAs:** Page immediately on `dlq_size > 0`, `outbox_lag_seconds > 60`, `background_job_failing` (`>=3` failures), Postgres TLS/disk >80%, or 5xx spike >1%.
- **Secrets Management:** Never store secrets in `.env` files on developer laptops or Render UI manually where avoidable; use KMS/OCI Vault/SOPS or encrypted runtime injection, rotate `EdDSA` JWKS keys quarterly (`kid` overlap), and maintain zero-secret CI via Gitleaks + Semgrep.
- **Disaster Recovery:** Daily `age`-encrypted off-site S3 backups + continuous WAL archiving (target RPO ≤ 5 min at commercial scale, RTO ≤ 30 min) + automated monthly restore drill verification.

---

## 23. Architecture Decision Records (Recommended New ADRs for Target State) `[PROPOSED TARGET]`

*(Complementing existing `docs/adr/0001`–`0011`)*:
- **ADR 0012 — Hybrid Domain Architecture Over Pure Microservices / Kubernetes:** Adopt 4 coarse-grained services (`platform`, `identity`, `hrs`, `opr`) with separate DB schemas/instances and Compose/VM orchestration before introducing Kubernetes.
- **ADR 0013 — Asymmetric `EdDSA` JWTs with JWKS & Redis Revocation List:** Replace shared-secret `HS256` tokens across services; enforce immediate session revocation (`sid`) via Redis.
- **ADR 0014 — Transactional Outbox + Redis Streams for Cross-Domain Communication:** Prohibit synchronous cross-product HTTP mutations and cross-product DB FKs; guarantee at-least-once delivery with consumer idempotency (`processed_events`) and DLQs.
- **ADR 0015 — Global Identity Decoupled from Tenant Memberships:** Separate `identities` from `organization_memberships` so one clinician/staff user can belong to multiple healthcare organizations safely.
- **ADR 0016 — Dedicated Worker Processes & Distributed Job Leases:** Remove `setInterval` background jobs from HTTP API processes; run `hrs-worker` and `opr-worker` independently.

---

## 24. Outstanding Questions and Owner Decisions

### A. Repository & Infrastructure Access Gaps Needed for Complete Verification `[ACCESS GAP]`
1. **Git Branches (`main`, `qa`, `main-before-qa`):** Can you provide read-only Git access or bundle exports of `main`, `qa`, and `main-before-qa` so we can verify commit divergence, `scripts/qa/sonar.sh`, and confirm none of the Phase 0 bugs differ on `main`?
2. **Oracle Cloud & Provider Readiness:** What is the target Oracle Cloud region (Mumbai vs Hyderabad), expected concurrent clinic/employee load for Year 1, and off-server backup retention period (days)?

### B. Product, Legal & Compliance Decisions (Open in Docs + Surfaced by Audit) `[DOCUMENTED IN REPO]` + `[VERIFIED IN CODE]`
3. **Payroll Statutory & Retention Rules:** Has a payroll adviser signed off on the statutory payroll retention period (for archive-download vs detailed deletion) and validated effective-dated EPF/ESI/PT/LWF rules?
4. **Mid-Month Joiner/Exiter Pay Policy (`W-11`):** Under `fixed_days` (e.g., 26) or `working_days`, should partial-month joiners/exiters be paid proportionally for employed days (`employed_days / period_days` or `worked_days / working_days`) instead of subtracting all `not_employed` calendar days including week-offs?
5. **Doctor Departments Coupling (`W-13`):** For standalone `Suntek-OPR` customers who do not buy `Suntek-HRS`, should doctors use a clinic-owned `clinical_specialties` table instead of HR `departments`?
6. **Employee OTP SMS Fallback Placement:** Should `otpSmsFallback` (currently hidden inside `SUNTEK_OPS` `MessagingPage.jsx`) be moved to Organization Settings / `SUNTEK_MGT` so HRMS-only hospitals can manage it?
7. **Clinical & Commercial Backlog Priority:** Confirm sequencing among deferred owner-report items: GST billing/receipts (`M01`/`M03`), appointment reminders (`M07`), pharmacy stock (`M08`), lab reports (`M09`), and multi-hospital user memberships (`ADR 0015`).
