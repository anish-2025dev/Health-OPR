# HealthOS: complete project context

> **You are on the `demo2` branch: the client demo** (owner request 2026-11-22). It is `main` plus a few
> demo-only changes (free Render blueprint, codes on screen for any number, no SMS/WhatsApp keys,
> nightly reset to fresh fictional data, demo logins box). It is **never merged into `main`**; bring
> `main` in with `git merge main`. Guide: `docs/deployment/demo2-setup.md`, logins: `DEMO.md`.

**Read this first.** It is the single source of truth for what HealthOS is, what has been built, the
decisions taken and why, and where everything lives. It was written from the code and Git history
(not from memory), on 2026-11-13, at commit `38efeda`.

If this file and the code ever disagree, **the code wins**: fix this file in the same change. Update it
whenever a feature, decision, setting or deployment fact changes.

**Last updated 2026-11-22** after PRs #2–#25 were merged into `main` (commit `42a7002`): status,
§13 (not built) and §16 (Suntek status and remaining work) were checked against the code.

### Existing application status (verified current state vs history)

- This is an **existing HealthOS application**, not a new project. Verified features and evidence:
  `docs/audit/FEATURE_INVENTORY.md`.
- **Current deployments are temporary (owner, 2026-11-21).** A teammate has deployed `main` on
  Render; the old `demo` branch (`219cba9`, pre-Suntek code) runs the client demo. Both will be shut
  down when the project is complete. **Treat `demo` as if it did not exist**: it is not updated, `main`
  is never merged into it, and its data is not migrated. After completion the owner runs the project
  locally, then deploys `main` on **Azure or Oracle Cloud** (whichever is cheaper) with a **new
  database**; no data from the current Render or Neon databases is carried over.
- Suntek work is merged into `main` through reviewed pull requests (PRs #2–#25): P0, P2, P3a–P3d,
  P4, P5 (a+b), P6, P7 (a–f) and P8 are **TESTED** (see §16 for what remains).
- **No staging environment exists.** Nothing on the Suntek branches has been staged or
  production-validated.
- Latest measured tests (2026-11-22, `main` at `42a7002`; CI uses PostgreSQL 17 + Redis 7): lint/format
  clean; API unit 187/187; web 49/49; builds pass; API integration 312/312 (coverage 81% of lines);
  browser E2E 4/4; npm audit and Semgrep clean.
- Open findings and their status: `docs/audit/REMEDIATION_LOG.md`. Plan: `docs/IMPLEMENTATION_PLAN.md`.
- Business rules that must not change without owner approval: §3 and `docs/audit/OWNER_DECISIONS_RECONCILIATION.md`.

---

## 1. What HealthOS is

A multi-tenant SaaS for hospitals, clinics and nursing homes in **India**. One deployment serves many
hospitals ("organizations"), each completely isolated. It covers two halves:

- **Clinic side:**
  - patient registration (reception, patient website, WhatsApp);
  - family members on one phone, duplicate review, privacy notices and consent;
  - doctors and schedules, appointments, walk-ins, tokens, live queue, patient tracking link and
    waiting-room display;
  - clinic dashboard, analytics.
- **Staff side:**
  - employees and company structure;
  - attendance (geofence + SMS OTP), leave;
  - payroll from attendance, statutory rules, payslips;
  - messages to employees, workforce analytics.

Plus a **platform console** for the operator's own team to onboard hospitals.

Status: **pilot build**. Synthetic data only, until the legal, payroll and SMS items in §13 are done.

## 2. People, repository, deployment

| Item                     | Value                                                                                                                                                                                                                                                                                                                                    |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repository               | `github.com/anish-2025dev/health-opr`. **Branch `main` = pilot** (Render Starter, real SMS, real hospitals). **Branch `demo` = free demo** (separate Render services `healthos-demo-*`, its own Neon project; only `render.yaml` differs; logins in `DEMO.md`). The original spec mentioned `Negi270804/Hlt-OPR`, which was inaccessible |
| Product owner            | The user in the build conversations (account owner of the repo)                                                                                                                                                                                                                                                                          |
| Teammate seen in history | **Nikhil Negi**: edited `render.yaml` directly on GitHub (free plan, migrations in build, API URL `healthos-api-gjr1`)                                                                                                                                                                                                                   |
| Hosting                  | **Render** (Singapore): `healthos-api` (Node; **free plan for the demo**, `starter` for the pilot), `healthos-web` (static, staff/employee app), `healthos-patient` (static, patient website), `healthos-redis` (Key Value, free)                                                                                                        |
| Database                 | **Neon PostgreSQL 17** (Singapore). App role `healthos_app` (NOBYPASSRLS), pooled `DATABASE_URL`, direct `DATABASE_MIGRATION_URL`                                                                                                                                                                                                        |
| Live API URL             | `https://healthos-api-gjr1.onrender.com` (both static sites rewrite `/api/*` to it)                                                                                                                                                                                                                                                      |
| Live web URLs            | Assigned by Render; not recorded in the repo. Check the Render dashboard                                                                                                                                                                                                                                                                 |
| CI                       | GitHub Actions `.github/workflows/ci.yml`: lint, format, unit tests, build; services job (migrations, integration tests, readiness smoke); **gitleaks** secret scan (config `.gitleaks.toml`). Render deploys only after CI passes (`autoDeployTrigger: checksPass`)                                                                     |

**Manual steps pending after the last push** (owner must do in Render; see §12):

1. `npm run platform:admin` in the API Shell.
2. Sync the Blueprint to create `healthos-patient`.
3. Set `PATIENT_SITE_URL` (API) and `VITE_PATIENT_SITE_URL` (web).

## 3. Product decisions made by the owner (do not silently reverse)

| Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Where recorded                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Stack: "MERN-style" but **PostgreSQL** chosen over MongoDB (relational, RLS, money, transactions) → effectively PERN                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | ADR 0002, 0003                                                           |
| Deploy on **Render + Neon**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `render.yaml`, `docs/deployment/render-neon.md`                          |
| **Attendance**: no QR. Employee opens app → taps Check in → server verifies phone location inside branch radius (**default 10 m**, per branch) → SMS OTP to the employee's own mobile → saved only if **both** pass. First mark = in, second = out                                                                                                                                                                                                                                                                                                                                                                                                   | `docs/requirements/hr-attendance-leave-payroll.md` §2.3                  |
| Logins: staff = **email + password**; employees = **company code + mobile + OTP** (account auto-created on first OTP sign-in); patients = **phone + OTP** on the patient website                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | ADR 0008, 0009                                                           |
| HR and clinic built **in parallel**; **day rate basis chosen by admin** (calendar / working / fixed days); **leave approval levels configurable per leave type** (1 or 2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | HR requirements doc                                                      |
| Employees see their own OT, leave, late entries, holidays, half days; admins configure deductions/policies; payslips from attendance (late + half-day deductions)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | HR requirements doc                                                      |
| **No statutory rates hardcoded**; the org's adviser enters and approves effective-dated rules                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | ADR 0007                                                                 |
| Medical history / clinical notes: **out of scope for the pilot**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | This file                                                                |
| **Patient website on its own address**; one patient account can join many hospitals with each hospital's code (once); each hospital keeps its own records. **Cross-hospital history sharing is a future, consent-based feature, not built**                                                                                                                                                                                                                                                                                                                                                                                                          | ADR 0009                                                                 |
| **WhatsApp may register patients** (owner reversed the original "never creates profiles" rule on 2026-11-13), with privacy notice first and family members pending staff check                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | ADR 0010                                                                 |
| **Platform console** for onboarding hospitals with one-time owner invite links                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | ADR 0011                                                                 |
| **Bulk employee upload** from Excel/CSV                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `docs/api.md`                                                            |
| Push policy: **confirm with the owner before every push to GitHub** (pushes trigger Render deploys)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Conversation rule                                                        |
| **Two deployments**: free **demo** (branch `demo`, fictional data, 2 logins of every type, password published in `DEMO.md`, sign-in codes shown on screen for demo numbers) to show partners; **pilot** on Render Starter (branch `main`)                                                                                                                                                                                                                                                                                                                                                                                                            | `DEMO.md`, `docs/deployment/demo-setup.md`                               |
| **2026-11-22 uploads:** only **claim/loan evidence** is uploaded (tasks and leave stay text); files go to the **cheapest object storage, never PostgreSQL** (S3-compatible adapter: Oracle Object Storage, Cloudflare R2, AWS S3); photos compressed in the browser to about 1 MB, PDFs up to 5 MB, 3 per request; insurance/other evidence deleted **90 days after the decision**, loan/advance evidence **60 days after full repayment**; detailed payroll is **kept** until the payroll adviser confirms a period (then an owner reminder + download before deletion)                                                                             | `modules/hr-claims/attachments.js`, `integrations/storage`, migration 28 |
| **2026-11-21 loans and advances:** the owner switches loans and salary advances on or off **separately** (off by default) and sets the **most HR may approve** for each; owners do **not** approve, they see the loan analytics; HR approves up to the limit (a lower amount is allowed) and sets the number of months; the money is paid out **in one go** and a **Finance** user records the expected date, then the paid date and reference; repayment is a **fixed monthly payroll deduction** starting the month after payout (last month takes the remainder); terms are fixed at approval, so later setting changes never alter earlier loans | `modules/hr-claims/loans.js`, migration 26                               |
| **2026-11-21 sign-in codes:** employee sign-in and attendance codes go on **WhatsApp from one Suntek number**; if WhatsApp fails, SMS is used only when the organization's **SMS fallback** is on (owner or Suntek can switch it; on by default); employee numbers are entered by HR and need no extra verification (patient number changes do, P8)                                                                                                                                                                                                                                                                                                  | `modules/otp`, `docs/audit/OWNER_DECISIONS_RECONCILIATION.md`            |
| **2026-11-21 deployment decision:** `demo` is obsolete and will be deleted after `main` is complete (treat it as non-existent; never merge into it); the current Render deployment of `main` is temporary; the final deployment is Azure or Oracle Cloud (cheaper one) on a **new database**, with no data carried over                                                                                                                                                                                                                                                                                                                              | Owner, conversation 2026-11-21                                           |
| **2026-11-22 decisions:** no Render: the product will run locally, then deploy to **Azure or Oracle Cloud** (provider not chosen; no paid service without approval); no staging environment for now; demo clients will **register again** on the real product (no subscription backfill); a new agreement version must be **re-accepted** before the product can be used; a second device is allowed (device registration is information only); max two active employee sessions                                                                                                                                                                     | `docs/audit/OWNER_DECISIONS_RECONCILIATION.md`                           |

## 4. Architecture in one page

```
apps/api   Node 22, Express 5, ESM JavaScript, zod, pino, Knex + pg, ioredis, jose (JWT),
           @node-rs/argon2, pdfkit (payslips), yazl (ZIP). Modular monolith: routes → service → SQL.
apps/web   React 19, Vite 8, Tailwind 4, TanStack Query, react-router 8, qrcode, read-excel-file.
           ONE codebase, THREE surfaces:
             staff/employee app   (default build → dist/)       also serves /platform and /invite
             patient website      (VITE_APP_SURFACE=patient → dist-patient/; contains no staff code)
           Root.jsx lazy-loads the right surface; each build ships only its own code.
Postgres   Shared tables + organization_id + FORCED row-level security on every tenant table.
Redis      Rate limits only (fails open; DB lockouts still protect logins).
```

**Tenancy (the most important rule):**

- Every tenant table has `organization_id`, with RLS **enabled and forced**. The policy is
  `app.rls_bypass='on' OR organization_id = app.current_organization_id`.
- Handlers run queries in `withTenant(db, orgId, fn)`, which sets the transaction-local tenant id, and
  **also** filter by `organization_id` in SQL.
- `withSystem()` (bypass) is only for pre-tenant lookups: login by email, refresh token,
  organization by code, patient tracking code, WhatsApp number → hospital, invite token. It is also
  used for platform-level tables (patient accounts, platform console aggregates) and the WhatsApp
  retry sweep.
- The API refuses to start in production as a superuser or BYPASSRLS database role.

**Four separate kinds of login.** Each has its own token audience and key, and they are not
interchangeable:

| Who                        | How                                        | Token / cookie                                                                                                                                                                                                                    |
| -------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hospital staff & employees | email+password, or company code+mobile+OTP | aud `healthos`, cookie `hos_refresh` (path `/api/v1/auth`), 15-min access token, rotating refresh with reuse detection; **employee OTP sign-ins: at most 2 active sessions, a third ends the oldest** (owner decision 2026-11-22) |
| Patients                   | phone + OTP on patient website             | aud `healthos-patient`, cookie `hos_patient_refresh` (path `/api/v1/patient-auth`), 30 days                                                                                                                                       |
| Platform admins (operator) | email+password at `/platform`              | aud `healthos-platform`, cookie `hos_platform_refresh` (path `/api/v1/platform/auth`), 7 days                                                                                                                                     |
| Patient tracking link      | unguessable 16-char code in URL, no login  | shows token/position only, never names                                                                                                                                                                                            |

CSRF: cookie-based endpoints require the header `X-Requested-With: healthos-web`.

## 5. Database migrations (`apps/api/src/db/migrations`)

| #   | File                          | Adds                                                                                                                                                                                                                                                                   |
| --- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | tenancy_foundation            | organizations, branches, users, user_role_assignments, auth_sessions, audit_logs (append-only)                                                                                                                                                                         |
| 2   | org_structure_and_employees   | departments, designations, shifts, holidays, employees; branch lat/long + `geofence_radius_m` (default 10)                                                                                                                                                             |
| 3   | attendance                    | otp_challenges, attendance_policies, attendance_punches, attendance_days, attendance_regularizations                                                                                                                                                                   |
| 4   | leave                         | leave_types, leave_balance_adjustments, leave_requests                                                                                                                                                                                                                 |
| 5   | payroll                       | payroll_settings, salary_components, salary_structures(+lines), pay_policies, payroll_runs, payroll_items, payroll_adjustments; immutability triggers                                                                                                                  |
| 6   | statutory                     | statutory_rules (immutable when approved), employee_statutory                                                                                                                                                                                                          |
| 7   | patients_consent              | patient_settings, privacy_notice_versions, contacts, patients, contact_patient_links, consents, patient_duplicate_flags, data_principal_requests                                                                                                                       |
| 8   | appointments_queue            | doctors, doctor_schedules, doctor_time_off, appointments, queue_counters, queue_entries                                                                                                                                                                                |
| 9   | patient_accounts              | patient_accounts, patient_account_otps, patient_account_sessions, patient_account_clinics (platform-level, no tenant RLS)                                                                                                                                              |
| 10  | whatsapp_notifications        | whatsapp_channels, whatsapp_inbound_events, whatsapp_conversations, notification_log                                                                                                                                                                                   |
| 11  | employee_messages             | employee_messages, employee_message_recipients                                                                                                                                                                                                                         |
| 12  | platform_admin                | platform_admins, platform_sessions, platform_audit_logs, user_invites (tenant RLS)                                                                                                                                                                                     |
| 13  | whatsapp_registration         | allows `whatsapp` as patient registration / link channel                                                                                                                                                                                                               |
| 14  | tasks                         | tasks, task_comments (tenant RLS forced)                                                                                                                                                                                                                               |
| 15  | employee_claims               | employee_claims (tenant RLS forced)                                                                                                                                                                                                                                    |
| 16  | device_shift_profile          | employee_device_registrations, shift_change_requests, profile_update_requests (tenant RLS forced)                                                                                                                                                                      |
| 17  | decouple_doctors_department   | `doctors.department_id` FK `ON DELETE SET NULL` (defect: nulls `organization_id` too; fixed by 18)                                                                                                                                                                     |
| 18  | composite_tenant_foreign_keys | composite `(organization_id, …)` FKs for the 18 single-column references in 14–16; `tasks (organization_id, id)` unique; fixes 17 with `SET NULL (department_id)`                                                                                                      |
| 19  | team_leader_role_key          | allows `team_leader` in `user_role_assignments.role_key` (role existed in code but could not be assigned)                                                                                                                                                              |
| 20  | canonical_tenant_policies     | recreates the RLS policies of the six tables from 14–16 in the canonical form (`NULLIF`/`COALESCE`, explicit `WITH CHECK`); the old ones could fail system-mode queries with `invalid input syntax for type uuid`                                                      |
| 21  | products_subscriptions        | `products`, `product_modules` (seeded: SUNTEK_MGT, SUNTEK_OPS, SUNTEK_TRANSPORT planned), `organization_subscriptions` (tenant RLS), `subscription_history` (append-only, tenant RLS); no backfill                                                                     |
| 22  | product_agreements            | `product_agreements` (versions; published text immutable; one published per product) and `agreement_acceptances` (tenant RLS, append-only, SHA-256 of the accepted text)                                                                                               |
| 23  | initial_agreement_drafts      | a simple first agreement per product as an unpublished **draft** marked for Suntek review (not legal advice)                                                                                                                                                           |
| 24  | subscription_notifications    | 3-day expiry warning delivery records (unique per subscription, kind, expiry; statuses pending/sent/partly_sent/no_channel/failed/cancelled; tenant RLS)                                                                                                               |
| 25  | otp_channels                  | `organizations.otp_sms_fallback` (default on; owner or Suntek switch) and `otp_challenges.channel` (whatsapp/sms/demo) for employee sign-in codes sent from one Suntek WhatsApp number                                                                                 |
| 26  | loan_finance                  | owner loan/advance switches and HR limits on `organizations`; approval terms, Finance payout and repayment start on `employee_claims`; append-only `claim_repayments` (payroll or manual, one payroll deduction per request per month); role `finance_manager` allowed |
| 27  | patient_phone_change          | patient OTPs get `purpose` (`login` / `phone_change`) and `account_id`, so a phone-change code is bound to the account and the exact new number and can never sign in                                                                                                  |
| 28  | claim_attachments             | metadata of claim evidence files kept in object storage (type, size, SHA-256, name, retention `delete_after`/`deleted_at`); tenant RLS; files are never in the database                                                                                                |

**Deployment status of migrations:** 1–31 are on `main`. The old `demo` branch has 1–13 only and is
not updated. The final deployment starts from a **new, empty database** and runs every migration once,
so the state of the current Render/Neon databases does not matter (the old Neon check, Q-16, is closed).

IDs are UUIDs; money is `numeric` and handled as strings or BigInt paise; timestamps are `timestamptz`;
`date` columns come back as `'YYYY-MM-DD'` strings (pg type parser).

## 6. API map (`/api/v1`; full list in `docs/api.md`)

| Mount                                                  | Module (`apps/api/src/modules/…`)            | Purpose                                                                                                          |
| ------------------------------------------------------ | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `/health`                                              | `api/v1/health.routes.js`                    | liveness `/health`, readiness `/health/ready`                                                                    |
| `/auth`                                                | authentication                               | staff login/refresh/logout/me/change-password; employee OTP login; **invite** `/invite/:token`, `/invite/accept` |
| `/organizations`, `/branches`, `/users`, `/audit-logs` | organizations, branches, staff-access, audit | org settings, branches + geofence, users & roles, audit                                                          |
| `/departments` `/designations` `/shifts` `/holidays`   | org-structure                                | company structure                                                                                                |
| `/shift-requests`, `/me/shift-requests`                | org-structure/shift-requests                 | shift change requests (temporary, permanent, swap)                                                               |
| `/hr/employees` (+ `/import`, `/:id/device`)           | hr-employees, device                         | employees; bulk upload; device registration & reset                                                              |
| `/hr/profile-requests`, `/me/profile-requests`         | hr-employees/profile-requests                | profile update requests & HR approval queue                                                                      |
| `/tasks`, `/me/tasks`                                  | tasks                                        | task allocation, monitoring, employee task dashboard, deadlines & comments                                       |
| `/hr/claims`, `/me/claims`                             | hr-claims                                    | financial requests: insurance, salary advance, loans & repayment                                                 |
| `/attendance`, `/me`                                   | hr-attendance                                | admin attendance; self attendance (start → OTP → confirm)                                                        |
| `/leave`, `/me/leave`                                  | hr-leave                                     | leave admin; own leave                                                                                           |
| `/payroll`, `/payroll/statutory`, `/me/payslips`       | hr-payroll, hr-statutory                     | payroll runs, payslips PDF/ZIP/CSV, statutory rules                                                              |
| `/messages`, `/me/messages`                            | messages                                     | messages to employees; inbox                                                                                     |
| `/patients`, `/privacy`                                | patients                                     | patients, contacts/family links, consent; notices, duplicates, data requests, matching settings                  |
| `/doctors`, `/appointments`, `/queue`                  | clinic                                       | schedules, slots, booking, walk-ins, queue actions, summary, visits                                              |
| `/analytics`                                           | analytics                                    | `/workforce`, `/clinic`, `/owner` (full organization statistics)                                                 |
| `/integrations`                                        | whatsapp                                     | hospital WhatsApp number, notification log                                                                       |
| `/webhooks/whatsapp`                                   | whatsapp                                     | Meta webhook (signature-verified)                                                                                |
| `/platform`                                            | platform                                     | operator console (separate login)                                                                                |
| `/patient-auth`, `/patient`                            | patient-accounts                             | patient sign-in; my hospitals / join by code                                                                     |
| `/public/clinics/:code/…`                              | patients/portal.routes.js                    | patient website per hospital: profiles, consent, privacy requests, doctors, slots, booking, cancel               |
| `/public/track/:code`                                  | clinic                                       | live tracking link                                                                                               |

Other building blocks:

- `integrations/sms`: adapters `msg91` (Flow API), `console` (dev: prints OTPs to the API
  terminal) and `memory` (tests).
- `integrations/whatsapp`: adapters `meta` (Cloud API), `console` and `memory`.
- `modules/otp`: employee OTPs, HMAC-hashed.
- `modules/notifications`: consent-aware appointment confirmations (WhatsApp template → SMS →
  none), logged.

## 7. Roles and permissions (`modules/staff-access/permissions.js`)

| Role                                   | Permissions                                                                                                                                                                                                                                         |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| organization_owner, organization_admin | everything in their own organization (owner decision 2026-11-22: owners keep full permissions; platform-wide controls stay with Suntek super admins)                                                                                                |
| clinic_manager                         | branches.read, users.read, holidays.read, employees.read, attendance.read, leave.read, patients.read/manage, privacy.manage, doctors.manage, appointments.read/manage, queue.manage, tasks.read/manage, shift_requests.read/manage                  |
| hr_manager                             | branches.read, users.read, holidays.read, org_structure.manage, employees.read/manage, attendance.read/manage, leave.read/manage, tasks.read/manage, claims.read/manage, shift_requests.read/manage, profile_requests.read/manage (**no patients**) |
| payroll_manager                        | branches.read, holidays.read, employees.read, attendance.read, leave.read, payroll.read/manage/pay (**no approve, no patients**)                                                                                                                    |
| department_manager                     | branches.read, holidays.read, tasks.read/manage, shift_requests.read/manage (branch-wide; open question, see OWNER_DECISIONS_RECONCILIATION) + team rights from "reports to"                                                                        |
| team_leader                            | branches.read, holidays.read **only**; team rights come from "reports to" (owner decision: team leaders see only their own team). Assignable from migration 19                                                                                      |
| finance_manager                        | claims.disburse **only**: sees approved loans/advances with minimum fields and records the payout (expected date, paid date, reference). Cannot decide, cannot see other requests, payroll or patients. Assignable from migration 26                |
| receptionist                           | branches.read, holidays.read, patients.read/manage, appointments.read/manage, queue.manage                                                                                                                                                          |
| doctor                                 | branches.read, holidays.read, patients.read, appointments.read, queue.manage (**own queue only**, can't cancel)                                                                                                                                     |
| nurse                                  | branches.read, holidays.read, patients.read, appointments.read, queue.manage                                                                                                                                                                        |
| employee                               | holidays.read (+ own attendance/leave/payslips/messages/tasks/claims/requests via employee link)                                                                                                                                                    |

- **Managers** are simply employees whom others "report to". They get "My team", leave and
  correction approvals, and can message their team.
- Users without `patients.manage` see **masked phone numbers**.
- Payroll **approval** needs `payroll.approve`, which only owner/admin have.

## 8. Key business rules by area

**Onboarding (platform console, `/platform`):**

- The operator signs in, clicks "Onboard a hospital" (name, code, owner name/email, first branch),
  and gets a **one-time owner link** (7 days, only the hash is stored). The owner sets a password at
  `/invite` and is signed in.
- "New sign-in link" revokes older links and doubles as "forgot password" for owners.
- Suspend signs everyone out and blocks login; reactivate restores. Counts only, never records.
- `npm run platform:admin` creates console accounts. `org:create` still exists for scripts and local
  setups.

**Patients:**

- A phone number is a **contact, not an identity**. One contact links to many patients via
  `contact_patient_links` (relationship + `pending/authorized/revoked`).
- Reception registrations are authorized at once. On the website and WhatsApp, the first "self"
  profile is authorized and **family members are pending** until staff authorize them. Pending
  patients can't be booked or managed online.
- **Duplicate check**:
  - names are normalised (case, spaces, punctuation, titles, word order) and compared by bigram
    similarity with a configurable threshold (default 0.85);
  - a match needs the date of birth by default (configurable);
  - a shared phone alone is never a match;
  - reception sees possible matches; a confirmed registration creates a review item;
  - only a person can merge (kept record + `merged` record, nothing deleted).
  - merging moves the duplicate's open bookings and queue tokens to the kept record; one that
    clashes with a kept booking (same doctor, same day) is cancelled (`clinic/patient-visits.js`).
- **Inactive patients** (profile → **Mark inactive**; records are never deleted): their open bookings
  and queue tokens are cancelled, they can't be booked, and they leave the patient site. Refused while
  the patient is in consultation. **Reactivate** restores the record (not the cancelled bookings).
- **Queue board**: done, cancelled and no-show entries are listed in a separate collapsed section,
  not among the people waiting.
- **Consent**: append-only records per purpose (`privacy_notice`, `whatsapp_service`,
  `sms_service`, `marketing`) with channel, source, acting contact and notice version. The newest
  record wins. `communicationAllowed()` gates messages. A published privacy notice is required
  before registration, and published notices are locked.
- **Data principal requests** (access/correction/erasure/grievance/nomination) are tracked to an
  outcome.

**Appointments and queue:**

- Doctors have weekly sessions (slot length, patients per slot), days off and a booking window.
- Booking runs in a transaction that **locks the doctor row**; there is one active booking per
  patient/doctor/day; `Idempotency-Key` makes retries safe.
- The **token is issued at booking** from a per-doctor/day counter. Walk-ins get the next token
  (priority 0–2 with a reason).
- Queue flow: booked → waiting (arrived, same day only) → called → in consultation → done; also
  no-show, cancel and requeue. "Call next" picks by priority, then token. "Close day" marks the rest
  as no-show. Doctors can act only on their own queue.
- **Tracking link** (`/track/<code>`): token, now serving, people ahead, and an approximate wait (the
  average of today's consultations, after 3; otherwise the doctor's configured minutes). No names.
- Waiting-room display: tokens only.
- Live screens poll every 5 s (dashboard every 15 s).

**WhatsApp:**

- The hospital number is mapped by Meta **phone number ID** (`whatsapp_channels`).
- The webhook verifies the signature, dedupes by message ID, acknowledges quickly, and processes in
  the background, with a sweep that retries every minute. Text is cleared after handling.
- Menu: 1 book (asks which family member; authorized only), 2 my appointments (+links), 3 cancel,
  4 **my family members** (names + patient numbers only), 5 **register a family member**.
- Unknown numbers can **register in chat**: privacy notice → YES → self/family → name (tidied, e.g.
  "ravi KUMAR" → "Ravi Kumar") → DOB (15-08-1990, 15/8/1990, 1990-08-15) → gender → WhatsApp and
  marketing choices → confirm.
- STOP withdraws WhatsApp consent. No medical details in any message.

**Demo sign-in codes** (`core/demo.js`):

- Only when `SMS_DEMO_CODES=true` **and** `DEMO_HOSPITAL_CODE` is set (demo deployment only).
- For the demo hospital's fictional numbers `+91 90000 00xxx`, employee sign-in, attendance and
  patient sign-in codes are returned as `demoCode` and shown on screen, not sent by SMS.
- Real numbers and other hospitals always use real SMS.
- Demo-number patient accounts can join only the demo hospital.

**Notifications:**

- After a reception or website booking: WhatsApp template if consented and configured, else SMS if
  consented and configured, else nothing.
- Every attempt is logged in `notification_log`, without message content.

**Employees:**

- Fields: auto IDs `EMP-0001`, mobile (unique per hospital), branch, department, designation, shift,
  week-offs, reporting manager (cycle-checked), employment type and status.
- Exited or suspended employees lose their OTP login.
- **Bulk upload** (`/employees/import`):
  - accepts .xlsx or .csv, up to 1000 rows; headers are matched loosely;
  - every row is checked; the import is all-or-nothing in one transaction;
  - managers can be referenced by employee ID or mobile, including rows in the same file;
  - it can create missing departments and designations.

**Attendance:**

- Geofence: distance ≤ radius **and** GPS accuracy ≤ radius, then an SMS OTP.
- The work date follows the branch timezone; overnight shifts are handled.
- Day status comes from check-in → check-out time versus full-day/half-day minutes, with late grace,
  free lates per month, and late penalty modes (none, fixed_amount, half_day_per_n,
  full_day_per_n). Overtime counts after a threshold.
- Regularization (correction) requests; manual edits need a reason.
- Approved leave is overlaid on attendance. Approved payroll periods lock attendance and leave.

**Leave:**

- Types have a quota, accrual (yearly upfront prorated, or monthly), carry forward, half days,
  notice period, maximum consecutive days, and approval levels (1 = manager, 2 = manager then HR).
- Overlap and balance checks run under a row lock.

**Payroll:**

- The engine works in BigInt paise.
- Components are fixed or a % of another component.
- Day rate is chosen per hospital (calendar, working or fixed days).
- Deductions: LOP from attendance, late penalty, pay policies (fixed, percent, per unit;
  monthly/one-time/instalments), adjustments, statutory lines.
- A calculation snapshot is stored per item and can be re-verified.
- **Approved runs are immutable** (database triggers); corrections go to the next run.
- Separate permissions for prepare (manage), approve and pay.
- Payslip PDF, ZIP and CSV (with a formula-injection guard).
- Approval auto-messages employees "Your payslip for <month> is ready".

**Statutory:**

- EPF, ESI, professional tax, LWF and gratuity are org-entered, approved and effective-dated rules;
  approved rules are immutable.
- Calculated on earned wages after LOP; employer shares are shown but not deducted.
- TDS is a monthly amount set per employee; gratuity is an estimate report.

**Messages:**

- HR: any type, any audience. Payroll: payroll messages only. Managers: their own team only, no
  payroll.
- Inbox with unread badge; senders see read counts.
- Optional SMS alert says only that a message is waiting, never the content.

**Analytics:**

- Workforce (`employees.read` + `attendance.read`): headcount, joiners/exits, attendance totals,
  lateness, overtime, by department, leave by type.
- Clinic (`appointments.read`): bookings, seen, no-show rate, waits, consultations, per day, per
  doctor, by channel, arrivals by hour, new patients.

**Tasks, financial requests, shift and profile changes, devices** (SRS §3.2, §4, §7.2, §8, §9):

- **Tasks**: a task can be seen by its assignee, the assignee's reporting manager, its creator, or
  `tasks.read` (within the caller's branches); anyone else gets `404`. Changing, reassigning or
  archiving needs `tasks.manage`, being the assignee's manager, or being the creator. Without
  `tasks.manage`, work can only be assigned to one's own direct reports. Employees change status and
  comment through `/me/tasks` only on their own tasks; a cancelled task is frozen.
- **Financial requests**: amounts are integer paise. Only `claims.manage` (HR; owner/admin have every
  permission) decides and records repayments. Decisions and repayments lock the row; repayments are
  only for approved loans and salary advances and never exceed the outstanding amount. Submissions
  take an idempotency key. The analytics show who approved what.
- **Shift requests**: temporary, permanent or swap. The requested shift and swap colleague are checked
  to belong to the organization (colleague: same branch). Approval by `shift_requests.manage` or the
  employee's reporting manager updates the shift for **permanent** changes and **swaps**; temporary
  changes are recorded but not yet applied to the schedule (§13).
- **Profile requests**: only `fullName`, `email`, `emergencyContactName`, `emergencyContactPhone`
  (normalized to +91…) are applied on HR approval; `other` is free text HR applies by hand (e.g. a new
  mobile number, which is also the sign-in). Stored values are re-checked before applying.
- **Device**: the web app sends a random per-browser ID at employee sign-in
  (`apps/web/src/lib/device.js`). The registered device is **information only** (owner decision
  2026-11-22): a different device may sign in, becomes the registered device (the previous one is
  kept as history) and the change is audited (`device.changed`). Abuse is limited by the two-session
  rule instead. The fingerprint is never returned by the API; a sign-in without an ID is accepted.
- **Products, subscriptions, agreements** (P3, owner decisions 2026-11-22): platform admins assign
  products per organization (no backfill; demo clients register again) and publish agreements;
  an organization owner must accept the current agreement, and again for each new version. A product
  without an active/trial subscription or with a pending agreement is **read-only** for signed-in
  users (`PRODUCT_READ_ONLY` on writes); a product never subscribed is hidden from menus.
  `ENTITLEMENT_MODE=log|off` is the rollback switch. The patient website and WhatsApp bot are
  read-only too (P3d). Owners get an in-app notice and, with a DLT template configured, an SMS 3 days
  before a subscription expires.
- **Owner dashboard** (`GET /analytics/owner`, `organization.manage`): employees, month attendance,
  tasks, leave, financial requests, and payroll totals of **approved** runs starting that month.

## 9. Web surfaces and main pages (`apps/web/src`)

**Staff/employee app** (`app/App.jsx`):

| Area                 | Paths                                                                                                                                                                                                                                                            |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public pages         | `/login`, `/employee-login`, `/invite`, `/track/:code`, `/queue-display/:doctorId`, `/platform/*`                                                                                                                                                                |
| Signed in            | `/` (dashboard with role shortcuts), `owner` (owner dashboard), `clinic`, `analytics`, `reception`, `patients`, `patients/new`, `patients/:id`, `doctors`, `privacy`, `messaging`                                                                                |
| Workforce            | `tasks` (assign, monitor, workload), `requests` (shift and profile change approvals), `claims` (financial requests: HR decisions, repayments, owner audit); device card on `employees/:id`                                                                       |
| HR and payroll       | `attendance` (+ `register`, `settings`, `requests`, `team`, `employees/:id`), `leave`, `payroll` (+ `runs/:id`, `salaries`, `statutory`, `setup`), `employees` (+ `import`, `new`, `:id`), `holidays`, `company-setup`, `branches`, `users`, `audit`, `messages` |
| Employee's own pages | `my-attendance`, `my-tasks`, `my-leave`, `my-payslips`, `my-claims`, `my-requests` (shift, profile changes, device), `my-messages`                                                                                                                               |

**Patient website** (`patient/PatientApp.jsx`): `/` (sign in, then My hospitals and add by code),
`/clinic/:code` (QR landing; auto-joins; Book, My appointments, Family & privacy tabs),
`/track/:code`.

**Theme** ("Sunset Arcade", owner request 2026-11-22): violet/coral/sun-yellow tokens in
`styles/index.css` (no green or blue), light by default with a dark toggle and Performance mode
(`lib/theme.js`, per browser), self-hosted fonts, neo-brutalist cards and buttons, skeleton loaders.
Status colors always come with an icon or word. No gamification in clinical, payroll or money flows.

**Platform console** (`platform/PlatformApp.jsx`, served under `/platform` on the staff site):
sign-in, forced password change, hospital list and onboarding form, hospital detail (usage, owners,
new link, suspend/reactivate, history).

## 10. Configuration (every variable is in `.env.example` with comments)

| Group                              | Variables                                                                                                                                                                                                                                                 |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Core                               | `APP_ENV`, `APP_SECRET_KEY`, `PORT`/`API_PORT`, `LOG_LEVEL`                                                                                                                                                                                               |
| Database / Redis                   | `DATABASE_URL`, `DATABASE_MIGRATION_URL`, `REDIS_URL`                                                                                                                                                                                                     |
| Site addresses                     | `FRONTEND_URL`. `PATIENT_SITE_URL` is optional; when unset in a deployment it falls back to `FRONTEND_URL` and logs a warning                                                                                                                             |
| Sessions                           | `ACCESS_TOKEN_EXPIRE_MINUTES`, `REFRESH_TOKEN_EXPIRE_DAYS`, `PATIENT_SESSION_DAYS`                                                                                                                                                                        |
| SMS                                | `SMS_PROVIDER` (`console` locally, `msg91` deployed), `MSG91_AUTH_KEY`, `MSG91_OTP_TEMPLATE_ID`, `MSG91_OTP_VARIABLE`, `MSG91_APPOINTMENT_TEMPLATE_ID`, `MSG91_APPOINTMENT_VARIABLES`, `MSG91_MESSAGE_ALERT_TEMPLATE_ID`, `MSG91_MESSAGE_ALERT_VARIABLES` |
| WhatsApp                           | `WHATSAPP_PROVIDER` (`meta`/`console`/empty), `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_GRAPH_API_VERSION`, `WHATSAPP_APPOINTMENT_TEMPLATE`, `WHATSAPP_TEMPLATE_LANGUAGE`                                        |
| Web (public, baked into the build) | `VITE_API_BASE_URL` (`/api/v1`), `VITE_PATIENT_SITE_URL`, `VITE_APP_SURFACE` (`patient` for the patient build)                                                                                                                                            |

Production refuses to start without a real secret, TLS to the database and https site URLs, or when
connected as a superuser or BYPASSRLS database role.

## 11. How to run, test and seed

Local commands (full guide in `README.md`):

| Step                                                                                                      | Command                                                                                                    |
| --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Install and create `.env`                                                                                 | `make setup`                                                                                               |
| Start PostgreSQL and Redis                                                                                | `make up`                                                                                                  |
| Create the tables                                                                                         | `make migrate`                                                                                             |
| Load a fictional demo hospital with **2 logins of every type** and a month of activity (prints them once) | `npm run seed:demo`; on a deployed server add `-- --allow-deployed`; `DEMO_PASSWORD` sets a fixed password |
| Run API :4000, staff app :5173 and patient website :5174                                                  | `make dev`                                                                                                 |

- In development, SMS and WhatsApp messages (including OTPs) are **printed in the API terminal**.
- Other commands:
  - `npm run org:create --workspace apps/api -- --name … --slug … --owner-email … --owner-name …`
  - `npm run platform:admin --workspace apps/api -- --email … --name …`
- Checks that must pass before committing:
  - `npm run lint && npm run format:check && npm test && npm run build`
  - `npm run test:integration --workspace apps/api` (needs `make up`; it recreates the
    `healthos_test` database)
- Test counts on 2026-11-21 (workforce screens): API unit 166, web 31, API integration 225. Every
  module has a cross-tenant isolation test; `srs-access-hardening.test.js` covers object-level access
  for tasks, claims, shift/profile requests, devices and the owner dashboard.

## 12. Deployment state and the next manual steps

**Final deployment (P10, 2026-11-22): Oracle Cloud Always Free VM, database on the same server**
(owner's choice). Kit: `deploy/oracle` (`docker-compose.yml`: Caddy `web` with automatic HTTPS for
`APP_DOMAIN` + `PATIENT_DOMAIN`, `api`, one-shot `migrate` (the only migration runner, before the
API starts), PostgreSQL 17 `db` with TLS required and the certificate verified by the API
(`sslmode=verify-full`, private CA from `scripts/make-db-certs.sh`), `redis`; only `web` publishes
ports). App role created by `postgres-init/01-app-role.sh`: NOSUPERUSER NOCREATEDB NOBYPASSRLS.
Backups: `scripts/backup.sh` nightly 02:15 IST (systemd timer), local copies + an off-server copy
encrypted with an `age` public key (private key kept off the server); `scripts/restore-drill.sh`
monthly, restores into a scratch database and compares tables, row counts, RLS policies and the
latest migration. Rehearsed locally end to end and repeated in CI (`deploy-kit` job); static checks
in `apps/api/tests/oracle-deployment.test.js`. Guide: `docs/deployment/oracle-cloud.md` (VM, ports,
DNS, settings, first login, backups, updates, go-live checklist). **Owner decision still needed:**
how long database backups are kept in the backup bucket.

The Render notes below describe the **temporary** deployment, which is shut down at go-live.

- `render.yaml` defines 3 web services and Redis, and is the only blueprint in use. The extra
  `suntek-*` services once added on the Suntek branch were removed again (2026-11-22): no duplicate
  deployments or new paid services without owner approval, and exactly **one** service runs
  `db:migrate` per database (enforced by `tests/deployment-blueprint.test.js`).
  `render.decoupled.yaml` is a future option only.
- Owner decision: **free plan for the demo** (to show investors/partners), **Starter (~US$7/month)
  for the pilot**. The build (`npm ci && npm run db:migrate && npm run bootstrap`) works on both;
  switching is one line (`plan:`) in `render.yaml` + Blueprint sync.

**Free plan has no Shell.** Use the deploy-time bootstrap (`apps/api/scripts/bootstrap.js`, run in
the API build) with `BOOTSTRAP_PLATFORM_ADMIN_EMAIL/PASSWORD` and optional
`DEMO_HOSPITAL_CODE/DEMO_PASSWORD` set in the Render dashboard (deployment guide, "Free plan" section).

Pending owner actions after the latest push:

1. Create the console login: on the free plan set the `BOOTSTRAP_*` variables and redeploy (no Shell);
   on a paid plan `npm run platform:admin` in the Shell also works.
2. Render → Blueprints → **Sync**, to create `healthos-patient`.
3. Set `PATIENT_SITE_URL` (API) and `VITE_PATIENT_SITE_URL` (web) to the patient site URL, then
   redeploy web.
4. For real use, set up:
   - MSG91 + DLT templates: OTP (required); appointment confirmation and message alert (optional);
   - Meta WhatsApp (optional): access token, app secret, Graph version, template; webhook URL
     `https://<api>/api/v1/webhooks/whatsapp`; each hospital enters its Phone number ID under
     "WhatsApp & SMS";
   - custom domains, uptime monitor, Neon restore drill.

Operations guide: `docs/operations/runbook.md`. Deployment guide: `docs/deployment/render-neon.md`.

## 13. Not built / open items (say so plainly if asked)

**Not built:**

- Medical history / clinical notes (pilot decision).
- Cross-hospital history sharing (future, consent-based; ADR 0009).
- Overtime approval workflow.
- Employee documents (by owner decision only claim evidence is uploaded; P7a).
- WebSocket push (polling is used).
- Platform UI to create other platform admins (CLI only).
- Staff-user invite links inside a hospital (owners still create users with temporary passwords).
- Performance reviews (only messages).
- Automatic monthly accrual job (accrual is computed at read time).
- SRS items still open after the workforce screens (2026-11-21):
  - temporary shift changes are approved but not applied to the attendance schedule;
  - task deadline notifications and reminders, and a task review step;
  - leave approver chosen per leave type by role (TL / manager / HR / owner) and "request more
    information"; today it is 1 level (manager) or 2 (manager then HR);
  - notification priority, team/department broadcast and delivery status;
  - owner dashboard trends (monthly series, department-wise payroll).
- Built since: WhatsApp employee sign-in codes (P4, needs a Meta-approved template to go live), loans
  and advances with Finance payout and payroll deductions (P5), patient phone change (P8).

**Known limits:**

- Device registration is information only (owner decision): a second device may sign in; at most two
  employee sessions are active (a third ends the oldest).
- `team_leader` has no org-wide permissions (team rights come from "reports to").
  `department_manager` still holds org-wide `tasks.*` and `shift_requests.*` (Q-11 open).
- Owners and admins hold every permission, but loans and salary advances are decided by the HR role
  only (owners see the analytics). Owners can also record loan payouts (they hold `claims.disburse`).

- A mid-month salary revision uses the period-end structure (a warning is shown).
- TDS is a manual monthly amount.
- Patients are visible to all branches of a hospital.
- Times are shown in IST.
- The free Render plan sleeps when idle.

**Needs professionals before real data:**

- A lawyer: DPDP Act, privacy notice text (including on WhatsApp), and **hosting outside India**
  (Singapore).
- A payroll adviser: statutory rules and TDS.
- An external penetration test before scale-up.

## 14. Conventions and gotchas for anyone changing the code

- Follow `AGENTS.md` hard rules: no secrets in git; no hardcoded statutory values; `withTenant` +
  explicit `organization_id` filters; RLS enabled+forced in each new tenant table's migration; zod
  at the route boundary; `AppError(status, CODE, message)`; money as strings or BigInt; audit
  sensitive actions; never log OTPs, passwords, tokens, bank data or identity numbers (add keys to
  `REDACT_PATHS`).
- Every schema change ships with a Knex migration. Migrations already deployed to Neon must never
  be edited; add a new one.
- zod is **v4** (`z.literal(x, { error })`, not `errorMap`).
- Knex row-lock skip is `.forUpdate().skipLocked()`.
- When writing files from scripts, never write a literal BOM character into JS; use `﻿` (ESLint
  `no-irregular-whitespace`).
- In this build environment Docker Hub may rate-limit pulls. Images were pulled from
  `mirror.gcr.io` and compose runs with `--pull never`.
- gitleaks false positives (test fixtures, env var names) are allow-listed in `.gitleaks.toml`.
  Never allow-list a real secret.
- Commit messages end with the Co-Authored-By and Claude-Session lines used throughout the history.
  Do not put model names in commits or code.

## 15. Where to find more

| Topic                     | File                                                                    |
| ------------------------- | ----------------------------------------------------------------------- |
| Original requirements     | `docs/healthos-platform-project-spec.json`                              |
| Rules for contributors    | `AGENTS.md`                                                             |
| Setup and overview        | `README.md`                                                             |
| API reference             | `docs/api.md`                                                           |
| HR rules                  | `docs/requirements/hr-attendance-leave-payroll.md`                      |
| Patients and consent      | `docs/requirements/patients-consent.md`                                 |
| Queue                     | `docs/requirements/appointments-queue.md`                               |
| WhatsApp and SMS          | `docs/requirements/whatsapp-sms.md`                                     |
| Messages                  | `docs/requirements/employee-messages.md`                                |
| Architecture and security | `docs/architecture/*.md` (including `security-review.md`)               |
| Decisions                 | `docs/adr/0001`–`0011`                                                  |
| Roadmap                   | `docs/roadmap.md`                                                       |
| Deploy                    | `docs/deployment/oracle-cloud.md` (final); `render-neon.md` (temporary) |
| Operations                | `docs/operations/runbook.md`                                            |
| Suntek Ecosystem Arch     | `docs/architecture/suntek-*-architecture.md`                            |
| Integration Contracts     | `docs/architecture/integration-contracts.md`                            |
| Migration Plan & Risks    | `docs/architecture/migration-plan-and-risk-analysis.md`                 |

## 16. Suntek Ecosystem Restructuring Status (corrected 2026-11-22)

The earlier version of this section reported phases 0–9 as "Completed", including "Production &
Staging Verification". **That was not accurate**: no staging environment exists, and none of the
Suntek work has been deployed anywhere. Statuses below use the levels required by the owner:
**IMPLEMENTED** (code exists) → **TESTED** (automated tests pass locally) → **VERIFIED** (reviewed
end to end against requirements, including negative/security cases) → **STAGED** (running in a
staging environment) → **PRODUCTION-VALIDATED**.

| Work                                                                                  | IMPLEMENTED                   | TESTED                                                           | VERIFIED                                                                                             | STAGED | PRODUCTION-VALIDATED |
| ------------------------------------------------------------------------------------- | ----------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------ | -------------------- |
| Product router factories, `PRODUCT_MODE` (`mgt`/`ops`/`platform`/`all`)               | yes                           | yes (`decoupling-routers`, `deployment-blueprint`)               | partial: analytics boundary fixed 2026-11-22; Ops still imports HR date helpers (DEPENDENCY_MAP D-1) | no     | no                   |
| Separate web shells and builds (`build:mgt/ops/patient/platform`)                     | yes                           | builds pass; CI builds them plus the staff app (from 2026-11-22) | no                                                                                                   | no     | no                   |
| Migration 17 (doctor department FK)                                                   | yes                           | yes                                                              | **defect found** (nulls `organization_id`); fixed by 18                                              | no     | no                   |
| Error tagging, correlation IDs, logging                                               | yes                           | yes (`error-handling.test.js`)                                   | partly (S-8, S-9 open)                                                                               | no     | no                   |
| Domain CI matrix                                                                      | yes                           | runs                                                             | gaps found and fixed 2026-11-22 (all tests + staff build now in CI)                                  | —      | —                    |
| RLS across migrations                                                                 | yes                           | yes (55/57 tenant tables forced; 2 platform-level by design)     | composite FKs added by 18                                                                            | no     | no                   |
| Render blueprint for split services                                                   | yes (`render.decoupled.yaml`) | blueprint tests                                                  | not approved for use                                                                                 | no     | no                   |
| Tasks, claims, device, shift/profile requests, owner dashboard (API + screens)        | yes                           | yes                                                              | object-level access reviewed; 5 defects fixed                                                        | no     | no                   |
| Phase 0 audit (`docs/audit/*`)                                                        | yes                           | —                                                                | owner review pending                                                                                 | —      | —                    |
| P2: two-session limit, second device allowed                                          | yes                           | yes                                                              | partly                                                                                               | no     | no                   |
| P3: products, subscriptions, agreements, read-only enforcement, 3-day expiry warnings | yes                           | yes                                                              | partly                                                                                               | no     | no                   |
| P4: WhatsApp employee sign-in codes (one Suntek number, SMS fallback switch)          | yes                           | yes                                                              | needs Meta template to go live                                                                       | no     | no                   |
| P5: loans/advances (owner switches, HR limits, Finance payout, payroll deductions)    | yes                           | yes (API + screens)                                              | partly                                                                                               | no     | no                   |
| P6: E2E journeys, coverage floors, npm audit + Semgrep, job-failure alerts            | yes                           | yes (in CI)                                                      | —                                                                                                    | —      | —                    |
| P8: patient phone change verified by a code                                           | yes                           | yes (17 security cases)                                          | partly                                                                                               | no     | no                   |

Details: `docs/audit/EXISTING_SYSTEM_AUDIT.md`, `docs/audit/REMEDIATION_LOG.md`,
`docs/IMPLEMENTATION_PLAN.md`.

### Remaining work (2026-11-22)

| Phase                  | What is left                                                                                                                                                                                                                                                                         | Waiting on                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- |
| P1 release readiness   | S-6 route review TESTED (PR #20); restore drill on the new database                                                                                                                                                                                                                  | new database (drill)                         |
| P7 HRMS gaps           | **done** (PRs #19, #21, #22, #24, #25): claim uploads, department scope, message priority/read status, leave approver per type + ask for information, task review + reminders, temporary shifts in attendance, owner trends                                                          | —                                            |
| P10 production release | kit **done** (`deploy/oracle`, guide `docs/deployment/oracle-cloud.md`, CI `deploy-kit`): local production-like run, backup + restore drill rehearsed. Left: owner creates the VM and DNS, runs the guide, first drill on the real server, then shuts down Render and deletes `demo` | owner (VM, DNS, providers, backup retention) |

Also open: Q-2 (who accepts agreements; default any owner), Q-3 (final agreement text from Suntek),
a Meta-approved WhatsApp authentication template (P4 go-live), the MSG91 expiry-warning template.
