# Health-OPR / Suntek Ecosystem — Prioritized Implementation & Migration Roadmap

This roadmap transitions the current `Health-OPR` modular monolith into a commercially scalable, failure-isolated, multi-tenant SaaS ecosystem **without a big-bang rewrite**, preserving existing customer workflows and data integrity at every phase.

---

## Roadmap Summary Table

| Phase | Name | Primary Goal | Est. Effort | Rollback Difficulty |
|---|---|---|---|---|
| **0** | Immediate Security, Surface & Integrity Hardening | Fix verified CVEs/IDORs, crash bugs, races, and `demo2` config conflicts before any live customer data | 1–2 weeks | Trivial (code-only PRs) |
| **1** | Monolith Boundary & Worker Hygiene | Break all 8 module cycles, extract background jobs to a separate worker process, unify Mgt/Ops UI shells | 2–3 weeks | Low |
| **2** | Logical Schema Isolation & Transactional Outbox | Sever cross-product DB FKs (`doctors.department_id`, `patient_account_clinics`), introduce `outbox_events` & internal contracts | 2–3 weeks | Low–Medium (expand-contract DDL) |
| **3** | Identity & Platform Control Plane Extraction | Extract Shared Identity (asymmetric JWKS + instant session revocation) and Platform Control Plane into standalone services/schemas | 4–5 weeks | Medium (dual-validation bridge) |
| **4** | Product Service & Database Split (`HRS` vs `OPR`) | Split `hrs_db` and `opr_db` schemas/instances and run `suntek-hrs` and `suntek-opr` as independently deployable APIs + workers | 4–6 weeks | Medium–High (schema split cutover) |
| **5** | Gateway/BFF, UI Composition & Scale Validation | Deploy API Gateway/BFF, shared `@suntek/*` workspace packages, OpenTelemetry observability, k6 load & chaos verification | 3–4 weeks | Low |

---

## Phase 0: Immediate Security, Surface & Integrity Hardening (Must Complete Before Go-Live)

### Current State vs Target State
- **Current:** Critical auth/lockout races, branch-scope IDORs (`hr-payroll`, `hr-statutory`, `messages`, `tasks`), broken webhook HMAC verification on `/api/v1/ops/webhooks/whatsapp`, crashing `PlatformApp` standalone build, crashing `PatientsPages` status mutation, and `demo2` `APP_ENV=production` conflict disabling uploads/console SMS.
- **Target:** Zero known critical/high security flaws, zero UI crashes, consistent product gates, and atomic DB locking on all state transitions.

### Exact Files Affected
- **Backend Auth & Core:**
  - `apps/api/src/app.js` (L34–39, L66–68): capture `req.rawBody` for `/api/v1/ops/webhooks/` as well as `/api/v1/webhooks/`; scrub invite tokens from `req.path` logs or move invite lookup to `POST /auth/invite/verify`.
  - `apps/api/src/modules/platform/index.js` (L42–69, L129–155, L168–198, L215–278): embed `sid` in platform JWT, verify `platform_sessions.revoked_at`, revoke sessions on password change, add `REFRESH_RACE_GRACE_MS`, add per-email rate limit and `FOR UPDATE` / atomic increment for `failed_login_count`.
  - `apps/api/src/modules/authentication/auth.service.js` (L204–250) & `auth.routes.js` (L202): atomic `failed_login_count` update (`FOR UPDATE` or SQL `failed_login_count + 1`); clear `hos_refresh` only on `401`/`403`/`400` auth errors, never on 5xx DB errors.
  - `apps/api/src/modules/authentication/employee-login.js` (L60–156) & `otp/index.js` (L94–126): lock `employees` row (`FOR UPDATE`) in `otp.issue()` and `verify-otp` `onSuccess`.
  - `apps/api/src/modules/staff-access/users.routes.js` (L215–308): block assigning staff roles to email-less employee accounts; revoke `auth_sessions` on `PUT /:id/roles`; return 400 on `reset-password` if `user.email === null`.
  - `apps/api/src/core/rate-limit.js` (L4–30) & `core/logger.js` (L5–23) & `core/middleware.js` (L32–76): add TTL sweep/LRU cap in `createMemoryStore`, check `results[0][0]` in `createRedisStore`, add `*.temporaryPassword`, `*.currentPassword`, `*.newPassword`, `*.demoCode` to `REDACT_PATHS`, guard `res.headersSent` in `errorHandler`.
- **Backend Domain Modules:**
  - `apps/api/src/modules/hr-payroll/routes.js` (L116–129, L721–773), `service.js` (L114–155), `engine.js` (L82–101), `hr-statutory/routes.js` (L399–435), `calc.js` (L125–130): block org-wide payroll run access for branch-scoped users; prevent overlapping branch + org runs for the same period; fix mid-period join/exit LOP under `fixed_days`/`working_days` and half-day leave on `incomplete`/`reduced_hours`; honor `includeInDayRate` in statutory `earnedGross`; enforce branch scope on `GET /payroll/statutory/runs/:runId.csv`.
  - `apps/api/src/modules/hr-leave/routes.js` (L326–363, L516–690) & `service.js` (L110–123): acquire `.forUpdate()` *before* reading status/level in `decide`, `request-info`, and `cancel`; call `assertRangeNotPayrollLocked` in self-service cancel; check `exit_date` and clear `exit_date` on employee reactivation (`hr-employees/index.js`).
  - `apps/api/src/modules/tasks/service.js` (L13–31, L214–258): prevent assignee from closing/disabling `requires_review` via `PATCH /tasks/:id`; require explicit branch permission for `branch_id = null` tasks; update `branch_id` on reassignment.
  - `apps/api/src/modules/messages/index.js` (L267–335): scope `GET /messages/sent` and `/:id/recipients` to `req.auth.branchIds`.
  - `apps/api/src/modules/org-structure/shift-requests.js` (L188–226): block `swap_with_employee_id` self-approval and handle `null`/changed `current_shift_id`.
  - `apps/api/src/modules/clinic/service.js` (L56–255), `patients/portal.routes.js` (L66–72, L366–455), `patient-accounts/index.js` & `phone-change.js`: acquire doctor lock before idempotency check (or catch `23505` idempotency constraint); enforce `SUNTEK_OPS` visibility on `GET /public/clinics/:slug`; fix `phone-change.js` OTP attempt update inside the locked transaction and check `productWriteAllowed` on `/phone/verify`; fix `PATIENT_REFRESH_COOKIE` path for `/ops` mount.
  - `apps/api/src/api/v1/index.js` (L123–127) & `subscriptions/gate.js`: gate `/branches`, `/agreements`, `/subscriptions`, and `/auth/me` product visibility consistently.
- **Frontend:**
  - `apps/web/src/platform/PlatformApp.jsx`: add `export default PlatformApp` and support relative routes under both `/` and `/platform/*`.
  - `apps/web/src/features/patients/PatientsPages.jsx` (L389–390): pass `data` into `refresh(data)` or use `invalidateQueries`.
  - `apps/web/src/patient/PatientApp.jsx` (L24): extract `TrackPage` into a shared/patient-safe component with zero imports from staff `QueuePages.jsx`.
  - `apps/web/src/features/analytics/OwnerDashboardPage.jsx` (L122–134) & `attendance/format.js`: guard `null` metrics (`—`), use IST date helpers (`Asia/Kolkata` / org timezone).
  - `apps/web/src/features/integrations/MessagingPage.jsx` & `app/navigation.js`: move `SignInCodesCard` to org/MGT settings so HRMS-only orgs can toggle `otpSmsFallback`, and reconcile `privacy`/`analytics`/loan approvals visibility.
  - `apps/web/src/app/App.jsx` (L184): add `<RequirePermission>` on `attendance/employees/:id`.

### Database, API & Infrastructure Changes
- **DB:** Add partial unique index enforcing max 1 active `'self'` link per `(organization_id, contact_id)` and max 1 `is_active = true` device per `(organization_id, employee_id)` in a forward migration; add missing FK/query indexes (`tasks`, `appointments`, `audit_logs`, `employee_claims`).
- **API:** Add `POST /auth/invite/inspect` (token in JSON body, deprecating token-in-URL GET logging) and `GET /public/clinics/:slug` 404 for invisible `SUNTEK_OPS`.
- **Infra (`demo2`):** Add explicit `DEMO_ALLOW_LOCAL_INSECURE=true` (or `'demo'` `APP_ENV` tier) if `demo2` intentionally runs `local` storage and `console` SMS on Render while blocking those flags strictly in `production`/`staging`.

### Testing, Risks & Rollback
- **Tests:** Add negative concurrency tests (parallel wrong-password logins, parallel wrong OTPs, parallel booking idempotency retries, parallel leave decisions), cross-branch payroll IDOR test, `TrackPage` bundle isolation check, and `VITE_APP_SURFACE=platform` render test.
- **Risks:** Tightening `users.routes.js` and `hr-payroll` branch checks could surface misconfigured roles in `seed-demo.js` — run `demo:check-pages` and full `test:integration` before merge.
- **Rollback:** Standard Git revert per PR (forward migration index additions are additive and non-breaking).

### Acceptance Criteria
- `npm run lint && npm run format:check && npm test && npm run build:all --workspace apps/web && npm run test:integration --workspace apps/api && npm run e2e` all pass 100%.
- `dist-patient` bundle grep confirms zero references to staff routes (`/payroll`, `/employees`, `/auth/login`).
- Parallel 10-request burst against login/OTP/booking locks after 5 failures and never creates duplicate records or 500s.

---

## Phase 1: Monolith Boundary & Worker Hygiene

### Current State vs Target State
- **Current:** 8 module-level circular dependencies (`hr-attendance <-> hr-leave <-> hr-payroll`, `patients <-> patient-accounts`, `audit <-> staff-access <-> authentication <-> subscriptions`), 1 file cycle (`hr-employees/index.js <-> import.js`), 4 background `setInterval` jobs inside HTTP API processes, and stale decoupled web apps (`MgtApp`, `OpsApp`).
- **Target:** Acyclic module DAG inside `apps/api/src`, background jobs isolated into a dedicated worker entrypoint (`apps/api/src/worker.js`) with Redis/DB distributed leasing, and `MgtApp`/`OpsApp` sharing the unified `navigation.js` + `CheckInButton` + `/approvals` architecture.

### Exact Files Affected
- `apps/api/src/modules/hr-employees/import.js` & `index.js`: extract `nextEmployeeNumber` to `hr-employees/sequence.js`.
- `apps/api/src/modules/hr-attendance/calc.js` -> move pure calendar helpers (`addDays`, `monthEnd`, `dayOfWeek`, `localParts`) cleanly into `core/time.js` (removing all `hr-leave -> hr-attendance` imports).
- `apps/api/src/modules/hr-payroll/lock.js`: move payroll period lock check into a pure read-only helper or shared `hr-payroll/period-lock.js` (and inject via service composition or domain event later) so `hr-attendance` and `hr-leave` do not cycle with `hr-payroll`.
- `apps/api/src/modules/staff-access/permissions.js` & `authentication/passwords.js`: move to `core/security/` or `packages/auth-core` to eliminate `audit <-> staff-access <-> authentication` cycles.
- `apps/api/src/api/v1/index.js` (L76–107) -> extract `startIntervalJob` registrations into `apps/api/src/worker.js` with `DISABLE_INLINE_WORKERS=false` fallback flag for single-container dev/`demo2`.
- `apps/web/src/mgt/MgtApp.jsx`, `MgtLayout.jsx`, `ops/OpsApp.jsx`, `ops/OpsLayout.jsx`: generate nav from shared `app/navigation.js` filtered by surface (`surface: 'mgt' | 'ops' | 'all'`), mount `/approvals` and `CheckInButton`, align route permissions with `App.jsx`.

### DB, API, Infra, Tests & Rollback
- **DB:** Add `job_leases` table (or Postgres advisory locks) so multi-replica API/worker deploys never duplicate `runExpiryWarnings`, `runTaskReminders`, or `runAttachmentRetention`.
- **Infra:** Add `worker` service to `deploy/oracle/docker-compose.yml` (`command: ["node", "apps/api/src/worker.js"]`).
- **Tests:** Expand `tests/product-boundaries.test.js` with a full acyclic import-graph assertion (zero module cycles via DFS) + add `MgtApp`/`OpsApp` route parity tests.
- **Rollback:** Set `ENABLE_INLINE_WORKERS=true` on API container and stop `worker` container.

### Acceptance Criteria
- `product-boundaries.test.js` asserts **0 circular module imports** and **0 direct imports into internal subfiles** (`modules/README.md` rule enforced).
- Killing the `worker` process leaves all API endpoints returning `200`, and running 2 `worker` replicas triggers each hourly reminder/retention batch exactly once.

---

## Phase 2: Logical Schema Isolation & Transactional Outbox

### Current State vs Target State
- **Current:** Direct cross-product FKs (`doctors.department_id -> departments`), cross-domain synchronous writes (`hr-leave -> messages`, `tasks -> messages`, `hr-payroll -> messages`, `hr-payroll -> claim_repayments`), and `patient_account_clinics.contact_id` lacking referential integrity or decoupling.
- **Target:** Zero cross-product foreign keys (`SUNTEK_OPS` never FKs to `SUNTEK_MGT` tables), every cross-module side effect flows through a transactional `outbox_events` table, and `hr_payroll` / `hr_claims` communicate via explicit internal facade/contracts.

### Exact Files & Migrations Affected
- **New Migrations (`M33`–`M35`):**
  1. Add `outbox_events` (`id`, `aggregate_type`, `aggregate_id`, `organization_id`, `event_type`, `schema_version`, `payload jsonb`, `status`, `attempts`, `next_attempt_at`, `created_at`) and `processed_events` (`consumer`, `event_id`, `processed_at`).
  2. Create `clinic_specialties` (or store clinical department snapshot on `doctors`: `department_id` kept as un-FK'd soft reference + `department_name_snapshot` text), drop FK `doctors_org_dept_fkey` (`M18`), and stop `clinic/routes.js:92, 106` from querying `departments` table directly.
  3. Clean up `notifications` / `messages` triggers: `hr-leave`, `tasks`, `hr-payroll`, and `reminders` write domain events (`leave.info_requested.v1`, `task.assigned.v1`, `payroll.run_approved.v1`) to `outbox_events` inside their existing DB transaction instead of directly importing `messages/index.js`.
- **Code:** Create `apps/api/src/core/outbox.js` (publish + relay worker using `FOR UPDATE SKIP LOCKED` + Redis Streams consumer).

### Testing, Risks & Rollback
- **Risks:** Asynchronous message delivery delay (typically <1s via Redis Streams, up to 5s poll fallback). Keep in-process synchronous fallback flag during validation.
- **Tests:** Duplicate-event delivery test proving `processed_events` deduplicates replays; schema check proving zero FKs cross between `MGT`, `OPS`, `IDENTITY`, and `PLATFORM` table groups.
- **Rollback:** Keep `messages` helper callable via feature flag `OUTBOX_MESSAGES=false`.

### Acceptance Criteria
- `pg_constraint` query verifies **0 foreign keys** between `SUNTEK_MGT` tables and `SUNTEK_OPS` tables.
- Dropping `departments` in an Ops-only DB no longer requires `42P01` try/catch workarounds in `clinic/routes.js`.
- Replaying the same `outbox_events` row 5 times creates only **1** `employee_messages` row.

---

## Phase 3: Shared Identity & Platform Control Plane Extraction

### Current State vs Target State
- **Current:** Identity (`users`, `auth_sessions`, `user_invites`, `patient_accounts`), RBAC (`permissions.js`), and Platform Control Plane (`platform_admins`, `organization_subscriptions`, `product_agreements`) live inside `apps/api` and share `public` schema and symmetric `HS256` secrets.
- **Target:** Standalone `services/identity` (owns `identity_db`) and `services/platform` (owns `platform_db`), signing asymmetric `EdDSA`/`RS256` JWTs with `sid` + `jti` + public JWKS, plus Redis-backed instant session revocation and entitlement cache invalidation.

### Implementation Sequence (Dual-Write / Strangler)
1. **Asymmetric JWT & JWKS:** Upgrade `tokens.js` and `platform/index.js` to sign Ed25519 (`EdDSA`) JWTs with `kid` and `sid`, exposing `/.well-known/jwks.json`.
2. **Revocation Propagation:** On logout, role change, user disable, or org suspension, publish `session.revoked` / `org.suspended` to Redis pub/sub + set Redis key `revoked:sid:<id>` with TTL = access token max lifetime (15 min).
3. **Database Schema Separation:** Move `platform_*`, `products`, `product_modules`, `organization_subscriptions`, `subscription_history`, `product_agreements`, `agreement_acceptances`, `subscription_notifications` into schema `platform` (then `platform_db`), and `users`, `user_role_assignments`, `auth_sessions`, `user_invites`, `patient_accounts`, `patient_account_*` into schema `identity` (then `identity_db`).
4. **Replace Cross-Schema FKs:** Replace FKs referencing `users(organization_id, id)` across all 50+ domain columns with immutable UUID `actor_user_id` / `employee.user_id` identifiers + `identity.user_updated` sync events for display snapshots (`full_name`).

### Testing, Risks & Rollback
- **Risks:** Loss of DB-level FK enforcement on `user_id` across services; mitigated by soft-reference validation at API boundaries and compensating reconciliation jobs.
- **Tests:** Revoke a staff/patient/platform session and verify the existing access token is rejected on the very next request (`401`); load-test JWKS verification latency (<2 ms overhead).
- **Rollback:** Dual-verify `HS256` + `EdDSA` during token TTL window (15 min); keep PostgreSQL schemas on the same cluster before moving to separate physical DBs.

### Acceptance Criteria
- Revoked staff, employee, patient, and platform access tokens fail within **1 second** across all instances.
- Identity and Control Plane services deploy and restart without affecting active HRS or OPR read/write paths (cached entitlements + JWKS).

---

## Phase 4: Independent Product Split (`Suntek-HRS` vs `Suntek-OPR`)

### Current State vs Target State
- **Current:** `PRODUCT_MODE=mgt` and `PRODUCT_MODE=ops` still boot from the same codebase, share `public` Postgres schema, and share one migration sequence (`M01`–`M32`).
- **Target:** Two independent deployable services (`services/hrs-api` + `services/hrs-worker` with `hrs_db`, and `services/ops-api` + `services/ops-worker` with `opr_db`), each with its own Knex migrations, `branches` / `org_profile` read-replicas (synced via `platform.org_updated` / `platform.branch_updated` events), and independent CI/CD pipelines.

### Implementation Sequence
1. Extract shared domain libraries (`packages/db-tenancy`, `packages/money`, `packages/auth-verify`, `packages/outbox`, `packages/ui`) into workspace packages.
2. Move `organizations` & `branches` master data ownership to `platform` (or `org-directory`) and replicate minimal `(id, organization_id, name, timezone, geofence, status)` projection tables into `hrs_db` and `opr_db` via outbox events.
3. Split migrations: baseline `hrs_db` and `opr_db` from verified schema snapshots while maintaining backward compatibility for existing production DBs via schema-qualified migration scripts (`hrs.*`, `opr.*` first, then separate Postgres databases).
4. Point `mgt` API routes to `services/hrs-api` and `ops` API routes to `services/ops-api`.

### Testing, Risks & Rollback
- **Risks:** Eventual consistency lag when creating a new branch or suspending an org (typically <500 ms). Critical auth/suspension checks consult the shared Redis entitlement/org-status cache synchronously.
- **Tests:** Chaos test shutting down `opr-api` and `opr_db` completely while running full `hrs-api` payroll, attendance, and leave integration suites (must pass 100%).
- **Rollback:** Caddy / API Gateway routing rules revert traffic back to unified monolith during canary cutover.

### Acceptance Criteria
- Bringing down `suntek-ops` API or `opr_db` causes **0% error rate** on `suntek-hrs` APIs and UI.
- `suntek-hrs` and `suntek-ops` deploy independently with separate migration histories.

---

## Phase 5: API Gateway / BFF, Frontend Federation & Scale Readiness

### Current State vs Target State
- **Current:** Clients talk directly to `/api/v1` on a monolith; `apps/web` uses one giant React codebase with 5 Vite build flags (`staff`, `mgt`, `ops`, `patient`, `platform`) and `MgtApp`/`OpsApp` drift behind `App.jsx`; no load tests or distributed tracing exist.
- **Target:** Dedicated BFF/Gateway routing (`/api/identity/*`, `/api/platform/*`, `/api/hrs/*`, `/api/ops/*`), shared `@suntek/design-system` package, independent product frontend apps (or single unified shell loading product micro-apps/routes cleanly without `MgtApp` drift), OpenTelemetry traces (`traceparent` end-to-end), and automated k6 load tests + chaos tests in CI.

### Acceptance Criteria
- OpenTelemetry trace ID links browser `X-Request-Id` → Gateway → HRS/OPR API → Outbox → Worker → Postgres query logs.
- k6 load test sustains target pilot concurrency (e.g., 200 req/s queue polling + 50 concurrent check-ins + 1,000-employee payroll run) within p95 < 250 ms (API) and < 10 s (batch payroll) with 0 deadlocks or token collisions.
