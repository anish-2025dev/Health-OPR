# API reference

Base path: `/api/v1`. JSON only. Signed-in staff and employee requests send
`Authorization: Bearer <accessToken>`. Patient-website requests send a patient access token (a separate
token type that staff APIs reject, and the other way round).

Errors always use one envelope with a machine-readable code:

```json
{ "error": { "code": "ROUTE_NOT_FOUND", "message": "No route for GET /x", "requestId": "…" } }
```

Each response carries an `x-request-id` header for tracing. Booking endpoints accept an optional
`Idempotency-Key` header (8–100 letters, digits, `-` or `_`). Repeating a request with the same key
returns the original result instead of booking twice, also when the retry arrives while the first
request is still running. A key already used for a different patient or doctor returns
`409 IDEMPOTENCY_KEY_REUSED`.

## Platform, staff, HR and attendance

**Employee session limit:** `POST /auth/employee/verify-otp` keeps at most **two** active sessions per
employee. A third successful sign-in ends the oldest session at once (its access and refresh tokens
return `401`; audit action `auth.session_limit_revoked`; `revoke_reason = 'session_limit'`). Staff
email/password sign-ins are not limited.

| Endpoint                                                                            | Auth / permission                                 | Purpose                                                                                                                                                                                                            |
| ----------------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /health`                                                                       | public                                            | Liveness: `{"status":"ok"}`                                                                                                                                                                                        |
| `GET /health/ready`                                                                 | public                                            | Readiness: checks PostgreSQL and Redis; `200` or `503`                                                                                                                                                             |
| `POST /auth/login`                                                                  | public, rate-limited                              | Email + password → access token + refresh cookie                                                                                                                                                                   |
| `POST /auth/refresh`                                                                | refresh cookie + `X-Requested-With: healthos-web` | Rotate refresh token, new access token                                                                                                                                                                             |
| `POST /auth/logout`                                                                 | refresh cookie + header                           | End the session                                                                                                                                                                                                    |
| `GET /auth/me`                                                                      | signed in                                         | User, organization, roles, permissions, branch scope                                                                                                                                                               |
| `POST /auth/change-password`                                                        | signed in                                         | Change own password; signs out other sessions                                                                                                                                                                      |
| `GET /organizations/current`                                                        | signed in                                         | Current organization                                                                                                                                                                                               |
| `PATCH /organizations/current`                                                      | `organization.manage`                             | Update name, legal name, timezone; `otpSmsFallback` (owner only, else 403)                                                                                                                                         |
| `GET /branches`                                                                     | `branches.read`                                   | Branches (limited to the user's branch scope)                                                                                                                                                                      |
| `POST /branches`, `PATCH /branches/:id`                                             | `branches.manage`                                 | Create / update / deactivate a branch                                                                                                                                                                              |
| `GET /users`, `GET /users/roles`                                                    | `users.read`                                      | Staff users with roles; role catalog                                                                                                                                                                               |
| `POST /users`                                                                       | `users.manage`                                    | Create a user; returns a one-time temporary password                                                                                                                                                               |
| `PATCH /users/:id`                                                                  | `users.manage`                                    | Update name/phone, enable/disable (ends sessions)                                                                                                                                                                  |
| `PUT /users/:id/roles`                                                              | `users.manage`                                    | Replace role assignments                                                                                                                                                                                           |
| `POST /users/:id/reset-password`                                                    | `users.manage`                                    | New temporary password; ends sessions                                                                                                                                                                              |
| `GET /audit-logs?limit&before&action`                                               | `audit.read`                                      | Audit entries, newest first                                                                                                                                                                                        |
| `GET /departments`, `/designations`, `/shifts`                                      | `employees.read` or `org_structure.manage`        | Lookup lists                                                                                                                                                                                                       |
| `POST`/`PATCH` `/departments`, `/designations`, `/shifts`                           | `org_structure.manage`                            | Create, rename, deactivate                                                                                                                                                                                         |
| `GET /holidays?year&branchId`                                                       | `holidays.read`                                   | Holiday calendar (branch filter includes organization-wide holidays)                                                                                                                                               |
| `POST /holidays`, `DELETE /holidays/:id`                                            | `org_structure.manage`                            | Manage holidays                                                                                                                                                                                                    |
| `GET /hr/employees?q&branchId&departmentId&status&limit&offset`                     | `employees.read`                                  | Employees (branch-scoped; mobile masked without `employees.manage`)                                                                                                                                                |
| `GET /hr/employees/:id`                                                             | `employees.read`                                  | One employee                                                                                                                                                                                                       |
| `POST /hr/employees`, `PATCH /hr/employees/:id`                                     | `employees.manage`                                | Create (auto `EMP-0001` IDs) / update, including exit                                                                                                                                                              |
| `PATCH /branches/:id` with `location`, `geofenceRadiusM`                            | `branches.manage`                                 | Branch attendance location and radius                                                                                                                                                                              |
| `POST /auth/employee/request-otp` `{company, mobile}`                               | public, rate-limited                              | Sends a sign-in OTP if the number is registered (same response either way); WhatsApp from the Suntek number first, SMS only as configured fallback (`502 OTP_SEND_FAILED` when WhatsApp fails and fallback is off) |
| `POST /auth/employee/verify-otp` `{company, mobile, code}`                          | public, rate-limited                              | Employee sign-in → access token + refresh cookie                                                                                                                                                                   |
| `GET /me/attendance/today`                                                          | employee                                          | Today's status and next action (check in / check out)                                                                                                                                                              |
| `POST /me/attendance/start` `{latitude, longitude, accuracy}`                       | employee                                          | Geofence check; sends an attendance OTP only if inside                                                                                                                                                             |
| `POST /me/attendance/confirm` `{challengeId, code}`                                 | employee                                          | Verifies the OTP and records the punch                                                                                                                                                                             |
| `GET /me/attendance?month=YYYY-MM`                                                  | employee                                          | Own month: days, summary, late entries, late penalty, holidays                                                                                                                                                     |
| `GET`/`POST /me/attendance/regularizations`, `POST …/:id/cancel`                    | employee                                          | Own correction requests                                                                                                                                                                                            |
| `GET`/`PUT /attendance/policy`                                                      | `attendance.read` / `attendance.manage`           | Attendance rules (hours, grace, late penalty, OT)                                                                                                                                                                  |
| `GET /attendance/dashboard?date`                                                    | `attendance.read`                                 | Totals, by department, late arrivals, holidays                                                                                                                                                                     |
| `GET /attendance/register?date&branchId&departmentId`                               | `attendance.read`                                 | Daily register                                                                                                                                                                                                     |
| `GET /attendance/employees/:id/month?month`                                         | `attendance.read`, the employee, or their manager | Month view                                                                                                                                                                                                         |
| `PUT /attendance/employees/:id/days/:date` `{status?, checkIn?, checkOut?, reason}` | `attendance.manage`                               | Manual correction (reason required, audited)                                                                                                                                                                       |
| `GET /attendance/regularizations?status`, `POST …/:id/approve`, `POST …/:id/reject` | `attendance.manage` or reporting manager          | Decide correction requests                                                                                                                                                                                         |
| `GET /attendance/team?month`                                                        | reporting managers                                | Direct reports' monthly summary                                                                                                                                                                                    |
| `GET /attendance/export?month&branchId`, `GET /attendance/holidays/export?year`     | `attendance.read` / `holidays.read`               | CSV exports                                                                                                                                                                                                        |

## Bulk employee upload

`POST /hr/employees/import` (`employees.manage`). Body: `{ rows: [{ column: value }], dryRun: true|false,
createMissing: true|false }`. Up to 1000 rows. Columns: Employee ID, Full Name*, Mobile*, Email,
Branch* (code or name), Department, Designation, Shift, Reports To (employee ID or mobile, may be in the
same file), Joining Date* (DD-MM-YYYY), Employment Type, Weekly Off, Emergency Contact Name and Phone.
Headers are matched ignoring case, spaces and underscores. `dryRun` returns per-row errors and saves
nothing. An import with any error returns 400 and saves nothing. A clean import adds every row in one
transaction, and sets managers after all rows are added.

## Platform console

Separate login for the operator's team (see [ADR 0011](adr/0011-platform-console-and-invites.md)):

| Area                         | Endpoints                                                                                                                                                                     |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-in                      | `POST /platform/auth/login` · `POST /platform/auth/refresh` · `POST /platform/auth/logout`                                                                                    |
| Account                      | `GET /platform/me` · `POST /platform/me/password`                                                                                                                             |
| Hospitals                    | `GET/POST /platform/organizations` · `GET /platform/organizations/:id` · `POST /platform/organizations/:id/invites` · `POST /platform/organizations/:id/{suspend,reactivate}` |
| Audit                        | `GET /platform/audit`                                                                                                                                                         |
| Invite links (hospital side) | `GET /auth/invite/:token` · `POST /auth/invite/accept`                                                                                                                        |

## Leave, payroll and statutory

See [`docs/requirements/hr-attendance-leave-payroll.md`](requirements/hr-attendance-leave-payroll.md)
for the rules. Endpoint groups:

| Group         | Endpoints                                                                                                                                                                                                                                                                                                                                                                                          | Permission                                                                                      |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Own leave     | `GET /me/leave/balances` · `GET/POST /me/leave/requests` · `POST /me/leave/preview` · `POST /me/leave/requests/:id/cancel`                                                                                                                                                                                                                                                                         | employee                                                                                        |
| Leave admin   | `GET/POST /leave/types` · `PATCH /leave/types/:id` · `GET/PUT /leave/settings` · `GET /leave/requests` · `POST /leave/requests/:id/{approve,reject,cancel}` · `GET /leave/balances` · `POST /leave/adjustments` · `POST /leave/carry-forward` · `GET /leave/calendar` · `GET /leave/export`                                                                                                        | `leave.read` / `leave.manage`, or reporting manager for approvals                               |
| Own payslips  | `GET /me/payslips` · `GET /me/payslips/:itemId/pdf`                                                                                                                                                                                                                                                                                                                                                | employee                                                                                        |
| Payroll setup | `GET/PUT /payroll/settings` · `GET/POST /payroll/components` · `PATCH /payroll/components/:id` · `GET/POST /payroll/structures` · `GET /payroll/structures/:employeeId/history` · `GET/POST /payroll/policies` · `PATCH /payroll/policies/:id`                                                                                                                                                     | `payroll.read` / `payroll.manage`                                                               |
| Payroll runs  | `GET/POST /payroll/runs` · `GET/DELETE /payroll/runs/:id` · `POST /payroll/runs/:id/calculate` · `POST/DELETE /payroll/runs/:id/adjustments` · `POST /payroll/runs/:id/approve` · `POST /payroll/runs/:id/payments` · `GET /payroll/runs/:id/items/:itemId/verify` · `GET /payroll/runs/:id/items/:itemId/payslip.pdf` · `GET /payroll/runs/:id/payslips.zip` · `GET /payroll/runs/:id/export.csv` | `payroll.read` / `payroll.manage`; approve needs `payroll.approve`; payments need `payroll.pay` |
| Statutory     | `GET/POST /payroll/statutory/rules` · `POST /payroll/statutory/rules/:id/{approve,end}` · `DELETE /payroll/statutory/rules/:id` · `PUT /payroll/statutory/employees/:id` · `GET /payroll/statutory/runs/:id.csv` · `GET /payroll/statutory/gratuity`                                                                                                                                               | `payroll.*` (approve needs `payroll.approve`)                                                   |

## Patients, privacy and the patient website

See [`docs/requirements/patients-consent.md`](requirements/patients-consent.md).

**Changing the patient's phone number (P8, Suntek Part 2 §12)** — patient access token:

| Endpoint                                                               | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /patient/phone/request` `{ phone }`                              | Sends a 6-digit code by SMS to the **new** number (`202 { sentTo, expiresInSeconds }`; masked). Nothing changes yet. `400 SAME_NUMBER`; `429 OTP_COOLDOWN` (30 s) / `OTP_RATE_LIMITED` (5 codes per number per 15 min, all purposes) and per-IP/per-account limits; `403 PRODUCT_READ_ONLY` while a joined hospital is read-only                                                                                                                                                                                                                                                                                                                                                           |
| `POST /patient/phone/verify` `{ phone, code, removeOldNumber = true }` | The code is bound to this account, purpose `phone_change` and this exact number. `400 OTP_INVALID` (wrong code, other number, other account, replay), `400 OTP_EXPIRED`, `429 OTP_TOO_MANY_ATTEMPTS` (5), `409 PHONE_IN_USE` (the number has its own account). On success, in one transaction: the sign-in number changes and at every joined hospital a verified contact gets the same profiles and relationships; with `removeOldNumber` the old links are revoked (`number_replaced`), otherwise family keep using the old number. Audited per hospital (`portal.phone_change_requested`, `portal.phone_change_failed`, `portal.phone_replaced` / `portal.phone_added`, masked numbers) |

Sign-in codes (`/patient-auth/otp/*`) and phone-change codes are separate purposes and never accepted for each other.

## Doctors, appointments and queue

See [`docs/requirements/appointments-queue.md`](requirements/appointments-queue.md).

## WhatsApp and SMS

See [`docs/requirements/whatsapp-sms.md`](requirements/whatsapp-sms.md).

## Messages to employees

See [`docs/requirements/employee-messages.md`](requirements/employee-messages.md).

## Analytics

Each product serves only its own figures: Suntek-HRS mounts `/analytics/workforce` and
`/analytics/owner`; Suntek-OPR mounts `/analytics/clinic`. With `PRODUCT_MODE=all` (the pilot) all three
answer as before; an Ops-only API returns `404` for workforce and owner figures.

| Endpoint                                 | Permission                           | Returns                                                                                                                           |
| ---------------------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `GET /analytics/workforce?month=YYYY-MM` | `employees.read` + `attendance.read` | Headcount, joiners/exits, attendance totals, late arrivals, overtime, by department, leave by type                                |
| `GET /analytics/clinic?from=&to=`        | `appointments.read`                  | Bookings, seen, no-show rate, average wait/consultation, per day, per doctor, by booking channel, arrivals by hour, new patients  |
| `GET /analytics/owner?month=YYYY-MM`     | `organization.manage` (owner/admin)  | Employees, attendance (month), tasks, leave, financial requests, payroll of **approved** runs starting that month (paise strings) |

## Tasks, financial requests, shift and profile changes, devices

**Separation of duties:** nobody can decide (or record a repayment on) their own financial request,
shift request or profile request (`403`); leave and attendance corrections already refused this.
`supportingDocumentUrl` must be an `https://` link (`400` otherwise).

Money in financial requests is an **integer number of paise as a string** (`"2500050"` = ₹25,000.50).
Every lookup by ID checks the caller may see that record; a record the caller may not see answers
`404`, so its existence is not revealed.

| Group                  | Endpoints                                                                                                                                                        | Who                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Own tasks              | `GET /me/tasks?status=` · `PATCH /me/tasks/:id/status` · `POST /me/tasks/:id/comments`                                                                           | the assignee only; a cancelled task can't change (`409 TASK_CANCELLED`)                                                                                                                                                                                                                                                                                                                                                                                                             |
| Task board             | `GET /tasks` (filters `status, priority, assignedToEmployeeId, departmentId, branchId, overdue, q`) · `GET /tasks/analytics` · `POST /tasks`                     | `tasks.read` / `tasks.manage` within the caller's branches, or a reporting manager for their direct reports and tasks they created                                                                                                                                                                                                                                                                                                                                                  |
| One task               | `GET /tasks/:id` (adds `canManage`) · `PATCH /tasks/:id` · `DELETE /tasks/:id` (archives) · `POST /tasks/:id/comments`                                           | view: assignee, their manager, creator, or `tasks.read`; change/archive: `tasks.manage`, their manager or creator. Assigning needs `tasks.manage` or a direct report                                                                                                                                                                                                                                                                                                                |
| Own claims             | `GET/POST /me/claims` · `GET /me/claims/:id`                                                                                                                     | employee; `POST` takes an optional `idempotencyKey` (a retry returns the original claim; a key another employee used: `409 IDEMPOTENCY_KEY_REUSED`)                                                                                                                                                                                                                                                                                                                                 |
| Loan options (own)     | `GET /me/claims/options`                                                                                                                                         | employee; `{ loansEnabled, advancesEnabled }`. Submitting a switched-off type: `403 LOANS_DISABLED` / `ADVANCES_DISABLED`                                                                                                                                                                                                                                                                                                                                                           |
| Claims admin           | `GET /hr/claims` · `GET /hr/claims/analytics` · `GET /hr/claims/:id` · `POST /hr/claims/:id/decide` · `POST /hr/claims/:id/repay`                                | `claims.read`; decide and repay need `claims.manage`. Repayments only for approved loans and salary advances, never above the outstanding amount                                                                                                                                                                                                                                                                                                                                    |
| Loan settings          | `GET /hr/claims/loan-settings` · `PUT /hr/claims/loan-settings`                                                                                                  | read: owner or `claims.read`; change: **organization owner only**. Body `{ loans: { enabled, hrLimit }, advances: { enabled, hrLimit } }` (limits in paise; a limit above 0 is required to switch on)                                                                                                                                                                                                                                                                               |
| Loan decisions         | `POST /hr/claims/:id/decide` with `approvedAmount`, `approvedMonths`                                                                                             | loans/advances: **HR role only** (`403 HR_ONLY` for owners/admins); above the owner's limit `403 ABOVE_APPROVAL_LIMIT`; stores the fixed monthly instalment and the limit (later setting changes don't alter it)                                                                                                                                                                                                                                                                    |
| Loan payouts (Finance) | `GET /hr/claims/payouts?status=open\|paid\|all` · `POST /hr/claims/:id/payout`                                                                                   | `claims.disburse` (Finance role). Only approved loans/advances (others `404`); body `{ expectedPaymentDate }` or `{ paidOn, reference }`; paid is final (`409 ALREADY_PAID`); the approver cannot record it (`403 SEPARATION_OF_DUTIES`); repayment starts the month after `paidOn`                                                                                                                                                                                                 |
| Loan repayments        | payroll                                                                                                                                                          | Each payroll run deducts the instalment (`LOAN` line) from the month after payout; recorded in append-only `claim_repayments` when the run is approved (`409 LOAN_BALANCE_CHANGED` if a balance changed since calculation: recalculate). `POST /hr/claims/:id/repay` (manual) needs the payout first (`400 NOT_PAID_OUT`)                                                                                                                                                           |
| Claim files (employee) | `POST /me/claims/:id/attachments` · `GET/DELETE /me/claims/:id/attachments/:attId`                                                                               | Own **pending** request only (others `404`). Body = the raw file (`Content-Type: application/octet-stream`, name in `X-File-Name`). Type from the file's bytes: JPEG/PNG/WebP up to 1 MB, PDF up to 5 MB (`415 UNSUPPORTED_FILE`, `413 FILE_TOO_LARGE`/`PAYLOAD_TOO_LARGE`); at most 3 (`409 TOO_MANY_FILES`); decided `409`; storage off `503 UPLOADS_NOT_AVAILABLE`. Requests include `attachments: [{ id, fileName, contentType, sizeBytes, uploadedAt, deleteAfter, deleted }]` |
| Claim files (HR)       | `GET /hr/claims/:id/attachments/:attId`                                                                                                                          | `claims.read` + branch scope; downloaded as an attachment (`nosniff`, `no-store`) and audited (`claim.attachment_viewed`). Finance cannot open files. Deleted automatically: insurance/other and rejected requests 90 days after the decision, loans/advances 60 days after full repayment (hourly job)                                                                                                                                                                             |
| Own shift              | `GET /me/shift-requests/current` · `GET /me/shift-requests/options` (active shifts; same-branch colleagues: name, number, shift) · `GET/POST /me/shift-requests` | employee; the requested shift and swap colleague must belong to the organization (and branch)                                                                                                                                                                                                                                                                                                                                                                                       |
| Shift requests admin   | `GET /shift-requests?status=&employeeId=` · `POST /shift-requests/:id/decide`                                                                                    | `shift_requests.read` / `shift_requests.manage`, or a reporting manager for direct reports. Approval updates the shift for permanent changes and swaps                                                                                                                                                                                                                                                                                                                              |
| Own profile            | `GET /me/profile`                                                                                                                                                | employee (own linked record only; 404 without one). Personal & contact (`fullName`, `mobile` unmasked, `email`, `emergencyContactName/Phone`) and read-only work details (branch, department, designation, shift with times, reporting manager name, weekly offs, employment type/status, joining/exit date). Never salary, bank or statutory identifiers. Changes go through `POST /me/profile-requests`                                                                           |
| Own profile requests   | `GET/POST /me/profile-requests`                                                                                                                                  | employee. `changes` may contain `fullName`, `email`, `emergencyContactName`, `emergencyContactPhone` (applied on approval) and `other` (free text HR applies by hand)                                                                                                                                                                                                                                                                                                               |
| Profile requests       | `GET /hr/profile-requests` · `GET /hr/profile-requests/:id` · `POST /hr/profile-requests/:id/decide`                                                             | `profile_requests.read` / `profile_requests.manage`                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Devices                | `GET /me/device` · `GET /hr/employees/:id/device` · `POST /hr/employees/:id/reset-device`                                                                        | employee; `employees.read`; reset needs `employees.manage`. The device fingerprint is never returned                                                                                                                                                                                                                                                                                                                                                                                |

Employee sign-in (`POST /auth/employee/verify-otp`) accepts `deviceFingerprint` and `deviceLabel`. The
registered device is **information only** (owner decision 2026-11-22): a sign-in from a different device
is allowed, becomes the registered device, keeps the previous one as history and is audited
(`device.changed`). Sessions are limited to two instead (see the session limit above).

## Products and subscriptions (Suntek platform)

Products: `SUNTEK_MGT` (HRMS), `SUNTEK_OPS` (hospital), `SUNTEK_TRANSPORT` (planned, cannot be assigned).
Stored statuses: `none`, `trial`, `active`, `grace_period`, `suspended`, `cancelled`. The **effective**
status adds `expired` (after `expiresAt`) and `scheduled` (before `startsAt`). Only `trial` and `active`
give access; `grace_period` gives **no** access until a grace policy is defined. No row means `none`.

| Endpoint                                                     | Who                                              | Purpose                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------ | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /platform/products`                                     | platform admin                                   | Catalog                                                                                                                                                                                                                                                                                                      |
| `GET /platform/organizations/:id/subscriptions`              | platform admin                                   | Every product with stored/effective status, `hasAccess`, dates, `version`, `allowedStatuses`, plus history                                                                                                                                                                                                   |
| `PUT /platform/organizations/:id/otp-sms-fallback`           | platform admin                                   | Body `{ enabled, reason }`. Switches SMS fallback for employee sign-in codes; both audit logs                                                                                                                                                                                                                |
| `PUT /platform/organizations/:id/subscriptions/:productCode` | platform admin                                   | Body `{ status, startsAt?, expiresAt?, graceUntil?, reason, expectedVersion? }`. Invalid transition `400 INVALID_TRANSITION`; trial without expiry `400 TRIAL_NEEDS_EXPIRY`; stale `expectedVersion` `409 VERSION_CONFLICT`; planned product `409 PRODUCT_NOT_AVAILABLE`. Writes history and both audit logs |
| `GET /subscriptions`                                         | organization owner/admin (`organization.manage`) | Own organization's products, read-only. Owners cannot change subscriptions                                                                                                                                                                                                                                   |

Allowed transitions: none → trial, active · trial → active, suspended, cancelled, none · active →
grace_period, suspended, cancelled, none · grace_period → active, suspended, cancelled, none · suspended →
active, cancelled, none · cancelled → trial, active, none. Same-status updates (extend, renew) are allowed.

**Enforcement:** see "Product access (read-only when blocked)" below.

## Product agreements (owner decision OD-1)

Suntek platform admins write and publish one agreement per product; engineering does not write the
text. Published versions are immutable (database trigger) and at most one version per product is
published. Publishing a new version retires the old one, and **every organization must accept again**.

| Endpoint                                     | Who                                 | Purpose                                                                                                                                                                                                                      |
| -------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /platform/products/:code/agreements`    | platform admin                      | All versions with text and status (`draft`, `published`, `retired`)                                                                                                                                                          |
| `POST /platform/products/:code/agreements`   | platform admin                      | New draft `{ title, body }` with the next version number                                                                                                                                                                     |
| `PATCH /platform/agreements/:id` / `DELETE`  | platform admin                      | Edit or delete a **draft** only (`409` once published)                                                                                                                                                                       |
| `POST /platform/agreements/:id/publish`      | platform admin                      | `{ reason }`; retires the previous version                                                                                                                                                                                   |
| `GET /platform/organizations/:id/agreements` | platform admin                      | An organization's acceptance status per product                                                                                                                                                                              |
| `GET /agreements`                            | owner/admin (`organization.manage`) | Per product: `status` (`accepted`, `pending`, `not_published`), the current text, the acceptance, `lastAcceptedVersion`, `canAccept`                                                                                         |
| `POST /agreements/:id/accept`                | **organization owner role only**    | `{ version }` must equal the current published version (`409 AGREEMENT_VERSION_CHANGED` / `AGREEMENT_NOT_CURRENT`). Records user, time, IP, user agent and a SHA-256 of the text; idempotent; audited (`agreement.accepted`) |

**Enforcement:** see "Product access (read-only when blocked)" below.

## Product access (read-only when blocked)

Every **signed-in** route of a product (`/api/v1/*`, `/mgt/*`, `/ops/*` for Suntek-HRS and
Suntek-OPR) checks the organization's access (`ENTITLEMENT_MODE=enforce`, the default). A product is
**writable** when its subscription is `trial`/`active` inside its dates **and** the current published
agreement (if any) is accepted. Otherwise it is **read-only** (owner decision): `GET` works, and every
create/change returns

```json
{
  "error": {
    "code": "PRODUCT_READ_ONLY",
    "details": { "product": "SUNTEK_OPS", "reason": "suspended", "expiresAt": null }
  }
}
```

`reason`: `no_subscription`, `expired`, `scheduled`, `suspended`, `cancelled`, `grace_period`,
`agreement_pending`, `product_unavailable`. Shared routes (`/auth`, `/agreements`, `/subscriptions`,
`/organizations`, `/branches`, `/users`, `/audit-logs`) are never blocked, so an owner can always
accept an agreement. `GET /auth/me` returns `products` (per product: `writable`, `readOnly`,
`visible`, `reason`, `status`, `expiresAt`) and `entitlementMode`.

Rollback switch: `ENTITLEMENT_MODE=log` only logs would-be blocks; `off` disables the check.

**Public hospital routes (P3d):** the patient website and the WhatsApp bot follow the same rule.
While Suntek-OPR is read-only, patients can still view; registering, consents, privacy requests,
booking, cancelling and joining a hospital by code return `403 PRODUCT_READ_ONLY` with a message that
does not reveal the hospital's billing reason; the WhatsApp bot only replies that the service is not
available.

**Expiry warning (P3d):** a job every 15 minutes warns each active organization owner by SMS 3 days
before a trial/active subscription expires (needs `MSG91_SUBSCRIPTION_EXPIRY_TEMPLATE_ID`; otherwise
recorded as `no_channel`). One warning per subscription and expiry date; failures retried on later
runs (max 5); cancelled if the subscription was renewed first. Owners/admins also see an in-app
notice (`expiresSoon` in `/auth/me`). The platform console's subscription view lists the warnings.

**P7b (2026-11-22):** department managers (Q-11) see and manage tasks and shift requests only for
employees of their own department (the department of the employee record linked to their login) and
their own reports; `GET /auth/me` returns `departmentScope`. Messages: `priority` (`normal` |
`important`; important unread first in `/me/messages`), department managers may message their own
department (`audience.type = 'department'`) or people in it, `GET /messages/options` returns `people`,
and `GET /messages/sent/:id/recipients` shows per-person read time and SMS state (the sender, or
`employees.manage`; others `404`). A team (Q-12) is everyone reporting to the same manager/team leader.

**P7c (2026-11-22) leave approvers:** leave types take `approver` (`manager` = reporting manager/team
leader or HR, `manager_then_hr`, `hr`, `owner`; `approvalLevels` still accepted and kept in step).
`POST /leave/requests/:id/request-info { question }` (whoever may decide; the employee gets an
important in-app message) keeps the request pending; approval answers `409 WAITING_FOR_EMPLOYEE` until
`POST /me/leave/requests/:id/answer { answer }` (own request, once per question). Requests include
`approver` and `info { question, answer, waitingForEmployee }`. Leave-type and privacy-notice edits
change only the fields sent (a PATCH no longer resets other fields to defaults).

**P7d (2026-11-22) task review and reminders:** tasks take `requiresReview`; with it, the assignee's
`completed` becomes `in_review` (`409 TASK_IN_REVIEW` / `TASK_APPROVED` for further assignee changes).
`POST /tasks/:id/review { decision: 'approve' | 'return', comment }` (the assigner, the assignee's
manager, own-department manager or `tasks.manage`; never one's own task; a return needs a comment) sends
the assignee an in-app message. An hourly job sends in-app reminders the day before a deadline
(assignee) and once overdue (assignee + reporting manager), once per task, kind and deadline
(`task_reminders`). Tasks in review are not counted as overdue.

**P7e (2026-11-22) temporary shifts:** an approved `temporary` shift request applies to attendance on
its dates (`effectiveFrom`..`effectiveTo`; no end date = that one day; the latest decision wins). Late
and overtime use that shift, `/me/attendance/today` returns it with `temporary: true`, and approving
recalculates days already recorded in the window (payroll-locked days are not changed).

**P7f (2026-11-22) owner dashboard trends:** `GET /analytics/owner?month=` also returns `trends` (six
months ending with `month`: headcount at month end, joined, left, days present, late days, approved
leave days, tasks completed, approved net pay in paise) and `payrollAnalytics.byDepartment` (approved
payroll of the month per department: employees, gross and net in paise).
