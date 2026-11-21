# API inventory (Phase 0, read-only)

Generated on 2026-11-21 from the source at commit `6789bb0` (branch `ccr-db9bce37-2qpnkc`) by scanning
every `router.<method>(...)` declaration under `apps/api/src`. It lists **222 route declarations**.

**How routes are mounted** (`apps/api/src/api/v1/index.js`): everything is under `/api/v1`. Shared routers
(`/auth`, `/organizations`, `/branches`, `/users`, `/audit-logs`) are always mounted. `PRODUCT_MODE`
(`all` | `mgt` | `ops` | `platform`, default `all`) decides which product routers are mounted:

- `createMgtRouter` (`modules/mgt.routes.js`) → mounted at `/api/v1/mgt/*` **and** at the root `/api/v1/*`.
- `createOpsRouter` (`modules/ops.routes.js`) → mounted at `/api/v1/ops/*` **and** at the root.
- `createPlatformDomainRouter` (`modules/platform.routes.js`) → `/api/v1/platform/*`.
- `/health*`, `/healthz` are always available.

So in `all` mode every product endpoint answers on two or three paths (root, `/mgt`, `/ops`).
`analyticsRouter` and `branchesRouter` are mounted in **both** product routers (see DEPENDENCY_MAP).

**Guard column**: the permission named on the route declaration line. `in handler / none` means no
route-level middleware was found on that line; the check, if any, is inside the handler (for example
`req.auth.permissions.has(...)`, `requireEmployee(req)`, or object-level checks). It is **not** proof that
the endpoint is unprotected. Every handler under an `authenticate`-mounted router requires a valid staff
token. Endpoints of the tasks, claims, shift/profile request, device and owner-analytics modules were
reviewed by hand and covered by `tests/integration/srs-access-hardening.test.js`; the other
`in handler` endpoints still need a per-endpoint review (SECURITY_BASELINE, item S-6).

| Product  | File                                       | Router factory            | Method | Path (relative to mount)                 | Guard on the route line   |
| -------- | ------------------------------------------ | ------------------------- | ------ | ---------------------------------------- | ------------------------- |
| Shared   | `modules/analytics/index.js`               | analyticsRouter           | GET    | `/workforce`                             | in handler / none         |
| Shared   | `modules/analytics/index.js`               | analyticsRouter           | GET    | `/clinic`                                | in handler / none         |
| Shared   | `modules/analytics/index.js`               | analyticsRouter           | GET    | `/owner`                                 | in handler / none         |
| Shared   | `modules/audit/index.js`                   | auditRouter               | GET    | `/`                                      | in handler / none         |
| Shared   | `modules/authentication/auth.routes.js`    | authRouter                | POST   | `/login`                                 | in handler / none         |
| Shared   | `modules/authentication/auth.routes.js`    | authRouter                | GET    | `/invite/:token`                         | in handler / none         |
| Shared   | `modules/authentication/auth.routes.js`    | authRouter                | POST   | `/invite/accept`                         | requireCsrfHeader         |
| Shared   | `modules/authentication/auth.routes.js`    | authRouter                | POST   | `/refresh`                               | requireCsrfHeader         |
| Shared   | `modules/authentication/auth.routes.js`    | authRouter                | POST   | `/logout`                                | requireCsrfHeader         |
| Shared   | `modules/authentication/auth.routes.js`    | authRouter                | GET    | `/me`                                    | in handler / none         |
| Shared   | `modules/authentication/auth.routes.js`    | authRouter                | POST   | `/change-password`                       | in handler / none         |
| Shared   | `modules/branches/index.js`                | branchesRouter            | GET    | `/`                                      | in handler / none         |
| Shared   | `modules/branches/index.js`                | branchesRouter            | POST   | `/`                                      | in handler / none         |
| Shared   | `modules/branches/index.js`                | branchesRouter            | PATCH  | `/:id`                                   | in handler / none         |
| Ops      | `modules/clinic/routes.js`                 | doctorsRouter             | GET    | `/`                                      | P.APPOINTMENTS_READ       |
| Ops      | `modules/clinic/routes.js`                 | doctorsRouter             | POST   | `/`                                      | P.DOCTORS_MANAGE          |
| Ops      | `modules/clinic/routes.js`                 | doctorsRouter             | GET    | `/:id`                                   | P.APPOINTMENTS_READ       |
| Ops      | `modules/clinic/routes.js`                 | doctorsRouter             | PATCH  | `/:id`                                   | P.DOCTORS_MANAGE          |
| Ops      | `modules/clinic/routes.js`                 | doctorsRouter             | GET    | `/:id/schedule`                          | P.APPOINTMENTS_READ       |
| Ops      | `modules/clinic/routes.js`                 | doctorsRouter             | PUT    | `/:id/schedule`                          | P.DOCTORS_MANAGE          |
| Ops      | `modules/clinic/routes.js`                 | doctorsRouter             | GET    | `/:id/time-off`                          | P.APPOINTMENTS_READ       |
| Ops      | `modules/clinic/routes.js`                 | doctorsRouter             | POST   | `/:id/time-off`                          | P.DOCTORS_MANAGE          |
| Ops      | `modules/clinic/routes.js`                 | doctorsRouter             | DELETE | `/:id/time-off/:offId`                   | P.DOCTORS_MANAGE          |
| Ops      | `modules/clinic/routes.js`                 | doctorsRouter             | GET    | `/:id/slots`                             | P.APPOINTMENTS_READ       |
| Ops      | `modules/clinic/routes.js`                 | appointmentsRouter        | GET    | `/`                                      | P.APPOINTMENTS_READ       |
| Ops      | `modules/clinic/routes.js`                 | appointmentsRouter        | POST   | `/`                                      | P.APPOINTMENTS_MANAGE     |
| Ops      | `modules/clinic/routes.js`                 | appointmentsRouter        | POST   | `/:id/cancel`                            | P.APPOINTMENTS_MANAGE     |
| Ops      | `modules/clinic/routes.js`                 | appointmentsRouter        | POST   | `/:id/reschedule`                        | P.APPOINTMENTS_MANAGE     |
| Ops      | `modules/clinic/routes.js`                 | queueRouter               | GET    | `/`                                      | P.APPOINTMENTS_READ       |
| Ops      | `modules/clinic/routes.js`                 | queueRouter               | GET    | `/summary`                               | P.APPOINTMENTS_READ       |
| Ops      | `modules/clinic/routes.js`                 | queueRouter               | GET    | `/visits`                                | P.APPOINTMENTS_READ       |
| Ops      | `modules/clinic/routes.js`                 | queueRouter               | POST   | `/walk-ins`                              | P.APPOINTMENTS_MANAGE     |
| Ops      | `modules/clinic/routes.js`                 | queueRouter               | POST   | `/entries/:id/:action`                   | P.QUEUE_MANAGE            |
| Ops      | `modules/clinic/routes.js`                 | queueRouter               | POST   | `/call-next`                             | P.QUEUE_MANAGE            |
| Ops      | `modules/clinic/routes.js`                 | queueRouter               | POST   | `/close-day`                             | P.APPOINTMENTS_MANAGE     |
| Ops      | `modules/clinic/routes.js`                 | trackingRouter            | GET    | `/:code`                                 | limiter                   |
| Mgt      | `modules/device/index.js`                  | hrDeviceRouter            | GET    | `/:id/device`                            | P.EMPLOYEES_READ          |
| Mgt      | `modules/device/index.js`                  | hrDeviceRouter            | POST   | `/:id/reset-device`                      | P.EMPLOYEES_MANAGE        |
| Mgt      | `modules/device/index.js`                  | selfDeviceRouter          | GET    | `/`                                      | requireEmployee           |
| Mgt      | `modules/hr-attendance/routes.js`          | selfAttendanceRouter      | GET    | `/attendance/today`                      | in handler / none         |
| Mgt      | `modules/hr-attendance/routes.js`          | selfAttendanceRouter      | POST   | `/attendance/start`                      | in handler / none         |
| Mgt      | `modules/hr-attendance/routes.js`          | selfAttendanceRouter      | POST   | `/attendance/confirm`                    | in handler / none         |
| Mgt      | `modules/hr-attendance/routes.js`          | selfAttendanceRouter      | GET    | `/attendance`                            | in handler / none         |
| Mgt      | `modules/hr-attendance/routes.js`          | selfAttendanceRouter      | GET    | `/attendance/regularizations`            | in handler / none         |
| Mgt      | `modules/hr-attendance/routes.js`          | selfAttendanceRouter      | POST   | `/attendance/regularizations`            | in handler / none         |
| Mgt      | `modules/hr-attendance/routes.js`          | selfAttendanceRouter      | POST   | `/attendance/regularizations/:id/cancel` | in handler / none         |
| Mgt      | `modules/hr-attendance/routes.js`          | attendanceRouter          | GET    | `/policy`                                | P.ATTENDANCE_READ         |
| Mgt      | `modules/hr-attendance/routes.js`          | attendanceRouter          | PUT    | `/policy`                                | P.ATTENDANCE_MANAGE       |
| Mgt      | `modules/hr-attendance/routes.js`          | attendanceRouter          | GET    | `/dashboard`                             | P.ATTENDANCE_READ         |
| Mgt      | `modules/hr-attendance/routes.js`          | attendanceRouter          | GET    | `/register`                              | P.ATTENDANCE_READ         |
| Mgt      | `modules/hr-attendance/routes.js`          | attendanceRouter          | GET    | `/team`                                  | requireEmployee           |
| Mgt      | `modules/hr-attendance/routes.js`          | attendanceRouter          | GET    | `/employees/:id/month`                   | in handler / none         |
| Mgt      | `modules/hr-attendance/routes.js`          | attendanceRouter          | GET    | `/regularizations`                       | in handler / none         |
| Mgt      | `modules/hr-attendance/routes.js`          | attendanceRouter          | POST   | `/regularizations/:id/approve`           | in handler / none         |
| Mgt      | `modules/hr-attendance/routes.js`          | attendanceRouter          | POST   | `/regularizations/:id/reject`            | in handler / none         |
| Mgt      | `modules/hr-attendance/routes.js`          | attendanceRouter          | GET    | `/export`                                | P.ATTENDANCE_READ         |
| Mgt      | `modules/hr-attendance/routes.js`          | attendanceRouter          | GET    | `/holidays/export`                       | P.HOLIDAYS_READ           |
| Mgt      | `modules/hr-claims/routes.js`              | claimsRouter              | GET    | `/`                                      | P.CLAIMS_READ             |
| Mgt      | `modules/hr-claims/routes.js`              | claimsRouter              | GET    | `/analytics`                             | P.CLAIMS_READ             |
| Mgt      | `modules/hr-claims/routes.js`              | claimsRouter              | GET    | `/:id`                                   | P.CLAIMS_READ             |
| Mgt      | `modules/hr-claims/routes.js`              | claimsRouter              | POST   | `/:id/decide`                            | P.CLAIMS_MANAGE           |
| Mgt      | `modules/hr-claims/routes.js`              | claimsRouter              | POST   | `/:id/repay`                             | P.CLAIMS_MANAGE           |
| Mgt      | `modules/hr-claims/routes.js`              | selfClaimsRouter          | GET    | `/`                                      | requireEmployee           |
| Mgt      | `modules/hr-claims/routes.js`              | selfClaimsRouter          | POST   | `/`                                      | requireEmployee           |
| Mgt      | `modules/hr-claims/routes.js`              | selfClaimsRouter          | GET    | `/:id`                                   | requireEmployee           |
| Mgt      | `modules/hr-employees/import.js`           |                           | POST   | `/import`                                | in handler / none         |
| Mgt      | `modules/hr-employees/index.js`            | employeesRouter           | GET    | `/`                                      | P.EMPLOYEES_READ          |
| Mgt      | `modules/hr-employees/index.js`            | employeesRouter           | GET    | `/:id`                                   | P.EMPLOYEES_READ          |
| Mgt      | `modules/hr-employees/index.js`            | employeesRouter           | POST   | `/`                                      | P.EMPLOYEES_MANAGE        |
| Mgt      | `modules/hr-employees/index.js`            | employeesRouter           | PATCH  | `/:id`                                   | P.EMPLOYEES_MANAGE        |
| Mgt      | `modules/hr-employees/profile-requests.js` | hrProfileRequestsRouter   | GET    | `/`                                      | P.PROFILE_REQUESTS_READ   |
| Mgt      | `modules/hr-employees/profile-requests.js` | hrProfileRequestsRouter   | GET    | `/:id`                                   | P.PROFILE_REQUESTS_READ   |
| Mgt      | `modules/hr-employees/profile-requests.js` | hrProfileRequestsRouter   | POST   | `/:id/decide`                            | P.PROFILE_REQUESTS_MANAGE |
| Mgt      | `modules/hr-employees/profile-requests.js` | selfProfileRequestsRouter | GET    | `/`                                      | requireEmployee           |
| Mgt      | `modules/hr-employees/profile-requests.js` | selfProfileRequestsRouter | POST   | `/`                                      | requireEmployee           |
| Mgt      | `modules/hr-leave/routes.js`               | selfLeaveRouter           | GET    | `/balances`                              | in handler / none         |
| Mgt      | `modules/hr-leave/routes.js`               | selfLeaveRouter           | GET    | `/requests`                              | in handler / none         |
| Mgt      | `modules/hr-leave/routes.js`               | selfLeaveRouter           | POST   | `/preview`                               | in handler / none         |
| Mgt      | `modules/hr-leave/routes.js`               | selfLeaveRouter           | POST   | `/requests`                              | in handler / none         |
| Mgt      | `modules/hr-leave/routes.js`               | selfLeaveRouter           | POST   | `/requests/:id/cancel`                   | in handler / none         |
| Mgt      | `modules/hr-leave/routes.js`               | leaveRouter               | GET    | `/types`                                 | in handler / none         |
| Mgt      | `modules/hr-leave/routes.js`               | leaveRouter               | POST   | `/types`                                 | P.LEAVE_MANAGE            |
| Mgt      | `modules/hr-leave/routes.js`               | leaveRouter               | PATCH  | `/types/:id`                             | P.LEAVE_MANAGE            |
| Mgt      | `modules/hr-leave/routes.js`               | leaveRouter               | GET    | `/settings`                              | in handler / none         |
| Mgt      | `modules/hr-leave/routes.js`               | leaveRouter               | PUT    | `/settings`                              | P.LEAVE_MANAGE            |
| Mgt      | `modules/hr-leave/routes.js`               | leaveRouter               | GET    | `/requests`                              | in handler / none         |
| Mgt      | `modules/hr-leave/routes.js`               | leaveRouter               | POST   | `/requests/:id/approve`                  | in handler / none         |
| Mgt      | `modules/hr-leave/routes.js`               | leaveRouter               | POST   | `/requests/:id/reject`                   | in handler / none         |
| Mgt      | `modules/hr-leave/routes.js`               | leaveRouter               | POST   | `/requests/:id/cancel`                   | P.LEAVE_MANAGE            |
| Mgt      | `modules/hr-leave/routes.js`               | leaveRouter               | GET    | `/balances`                              | P.LEAVE_READ              |
| Mgt      | `modules/hr-leave/routes.js`               | leaveRouter               | POST   | `/adjustments`                           | P.LEAVE_MANAGE            |
| Mgt      | `modules/hr-leave/routes.js`               | leaveRouter               | POST   | `/carry-forward`                         | P.LEAVE_MANAGE            |
| Mgt      | `modules/hr-leave/routes.js`               | leaveRouter               | GET    | `/calendar`                              | in handler / none         |
| Mgt      | `modules/hr-leave/routes.js`               | leaveRouter               | GET    | `/export`                                | P.LEAVE_READ              |
| Mgt      | `modules/hr-payroll/routes.js`             | selfPayslipRouter         | GET    | `/`                                      | in handler / none         |
| Mgt      | `modules/hr-payroll/routes.js`             | selfPayslipRouter         | GET    | `/:itemId/pdf`                           | in handler / none         |
| Mgt      | `modules/hr-payroll/routes.js`             | payrollRouter             | GET    | `/settings`                              | in handler / none         |
| Mgt      | `modules/hr-payroll/routes.js`             | payrollRouter             | PUT    | `/settings`                              | P.PAYROLL_MANAGE          |
| Mgt      | `modules/hr-payroll/routes.js`             | payrollRouter             | GET    | `/components`                            | in handler / none         |
| Mgt      | `modules/hr-payroll/routes.js`             | payrollRouter             | POST   | `/components`                            | P.PAYROLL_MANAGE          |
| Mgt      | `modules/hr-payroll/routes.js`             | payrollRouter             | PATCH  | `/components/:id`                        | P.PAYROLL_MANAGE          |
| Mgt      | `modules/hr-payroll/routes.js`             | payrollRouter             | GET    | `/structures`                            | in handler / none         |
| Mgt      | `modules/hr-payroll/routes.js`             | payrollRouter             | GET    | `/structures/:employeeId/history`        | in handler / none         |
| Mgt      | `modules/hr-payroll/routes.js`             | payrollRouter             | POST   | `/structures`                            | P.PAYROLL_MANAGE          |
| Mgt      | `modules/hr-payroll/routes.js`             | payrollRouter             | GET    | `/policies`                              | in handler / none         |
| Mgt      | `modules/hr-payroll/routes.js`             | payrollRouter             | POST   | `/policies`                              | P.PAYROLL_MANAGE          |
| Mgt      | `modules/hr-payroll/routes.js`             | payrollRouter             | PATCH  | `/policies/:id`                          | P.PAYROLL_MANAGE          |
| Mgt      | `modules/hr-payroll/routes.js`             | payrollRouter             | GET    | `/runs`                                  | in handler / none         |
| Mgt      | `modules/hr-payroll/routes.js`             | payrollRouter             | POST   | `/runs`                                  | P.PAYROLL_MANAGE          |
| Mgt      | `modules/hr-payroll/routes.js`             | payrollRouter             | GET    | `/runs/:id`                              | in handler / none         |
| Mgt      | `modules/hr-payroll/routes.js`             | payrollRouter             | DELETE | `/runs/:id`                              | P.PAYROLL_MANAGE          |
| Mgt      | `modules/hr-payroll/routes.js`             | payrollRouter             | POST   | `/runs/:id/calculate`                    | P.PAYROLL_MANAGE          |
| Mgt      | `modules/hr-payroll/routes.js`             | payrollRouter             | POST   | `/runs/:id/adjustments`                  | P.PAYROLL_MANAGE          |
| Mgt      | `modules/hr-payroll/routes.js`             | payrollRouter             | POST   | `/runs/:id/approve`                      | P.PAYROLL_APPROVE         |
| Mgt      | `modules/hr-payroll/routes.js`             | payrollRouter             | POST   | `/runs/:id/payments`                     | P.PAYROLL_PAY             |
| Mgt      | `modules/hr-payroll/routes.js`             | payrollRouter             | GET    | `/runs/:id/items/:itemId/verify`         | in handler / none         |
| Mgt      | `modules/hr-payroll/routes.js`             | payrollRouter             | GET    | `/runs/:id/items/:itemId/payslip.pdf`    | in handler / none         |
| Mgt      | `modules/hr-payroll/routes.js`             | payrollRouter             | GET    | `/runs/:id/payslips.zip`                 | in handler / none         |
| Mgt      | `modules/hr-payroll/routes.js`             | payrollRouter             | GET    | `/runs/:id/export.csv`                   | in handler / none         |
| Mgt      | `modules/hr-statutory/routes.js`           | statutoryRouter           | GET    | `/rules`                                 | in handler / none         |
| Mgt      | `modules/hr-statutory/routes.js`           | statutoryRouter           | POST   | `/rules`                                 | P.PAYROLL_MANAGE          |
| Mgt      | `modules/hr-statutory/routes.js`           | statutoryRouter           | DELETE | `/rules/:id`                             | P.PAYROLL_MANAGE          |
| Mgt      | `modules/hr-statutory/routes.js`           | statutoryRouter           | POST   | `/rules/:id/approve`                     | P.PAYROLL_APPROVE         |
| Mgt      | `modules/hr-statutory/routes.js`           | statutoryRouter           | POST   | `/rules/:id/end`                         | P.PAYROLL_APPROVE         |
| Mgt      | `modules/hr-statutory/routes.js`           | statutoryRouter           | GET    | `/employees`                             | in handler / none         |
| Mgt      | `modules/hr-statutory/routes.js`           | statutoryRouter           | PUT    | `/employees/:employeeId`                 | P.PAYROLL_MANAGE          |
| Mgt      | `modules/hr-statutory/routes.js`           | statutoryRouter           | GET    | `/gratuity`                              | in handler / none         |
| Mgt      | `modules/hr-statutory/routes.js`           | statutoryRouter           | GET    | `/runs/:runId.csv`                       | in handler / none         |
| Mgt      | `modules/messages/index.js`                | messagesRouter            | GET    | `/options`                               | in handler / none         |
| Mgt      | `modules/messages/index.js`                | messagesRouter            | POST   | `/`                                      | in handler / none         |
| Mgt      | `modules/messages/index.js`                | messagesRouter            | GET    | `/sent`                                  | in handler / none         |
| Mgt      | `modules/messages/index.js`                | selfMessagesRouter        | GET    | `/`                                      | in handler / none         |
| Mgt      | `modules/messages/index.js`                | selfMessagesRouter        | POST   | `/:id/read`                              | in handler / none         |
| Mgt      | `modules/messages/index.js`                | selfMessagesRouter        | POST   | `/read-all`                              | in handler / none         |
| Mgt      | `modules/org-structure/index.js`           |                           | GET    | `/`                                      | canReadStructure          |
| Mgt      | `modules/org-structure/index.js`           |                           | POST   | `/`                                      | P.ORG_STRUCTURE_MANAGE    |
| Mgt      | `modules/org-structure/index.js`           |                           | PATCH  | `/:id`                                   | P.ORG_STRUCTURE_MANAGE    |
| Mgt      | `modules/org-structure/index.js`           |                           | GET    | `/`                                      | canReadStructure          |
| Mgt      | `modules/org-structure/index.js`           |                           | POST   | `/`                                      | P.ORG_STRUCTURE_MANAGE    |
| Mgt      | `modules/org-structure/index.js`           |                           | PATCH  | `/:id`                                   | P.ORG_STRUCTURE_MANAGE    |
| Mgt      | `modules/org-structure/index.js`           |                           | GET    | `/`                                      | P.HOLIDAYS_READ           |
| Mgt      | `modules/org-structure/index.js`           |                           | POST   | `/`                                      | P.ORG_STRUCTURE_MANAGE    |
| Mgt      | `modules/org-structure/index.js`           |                           | DELETE | `/:id`                                   | P.ORG_STRUCTURE_MANAGE    |
| Mgt      | `modules/org-structure/shift-requests.js`  | shiftRequestsRouter       | GET    | `/`                                      | in handler / none         |
| Mgt      | `modules/org-structure/shift-requests.js`  | shiftRequestsRouter       | POST   | `/:id/decide`                            | in handler / none         |
| Mgt      | `modules/org-structure/shift-requests.js`  | selfShiftRequestsRouter   | GET    | `/current`                               | requireEmployee           |
| Mgt      | `modules/org-structure/shift-requests.js`  | selfShiftRequestsRouter   | GET    | `/options`                               | requireEmployee           |
| Mgt      | `modules/org-structure/shift-requests.js`  | selfShiftRequestsRouter   | GET    | `/`                                      | requireEmployee           |
| Mgt      | `modules/org-structure/shift-requests.js`  | selfShiftRequestsRouter   | POST   | `/`                                      | requireEmployee           |
| Shared   | `modules/organizations/index.js`           | organizationsRouter       | GET    | `/current`                               | in handler / none         |
| Shared   | `modules/organizations/index.js`           | organizationsRouter       | PATCH  | `/current`                               | in handler / none         |
| Ops      | `modules/patient-accounts/index.js`        | patientAuthRouter         | POST   | `/otp/request`                           | in handler / none         |
| Ops      | `modules/patient-accounts/index.js`        | patientAuthRouter         | POST   | `/otp/verify`                            | in handler / none         |
| Ops      | `modules/patient-accounts/index.js`        | patientAuthRouter         | POST   | `/refresh`                               | requireCsrfHeader         |
| Ops      | `modules/patient-accounts/index.js`        | patientAuthRouter         | POST   | `/logout`                                | requireCsrfHeader         |
| Ops      | `modules/patient-accounts/index.js`        | patientAccountRouter      | GET    | `/me`                                    | in handler / none         |
| Ops      | `modules/patient-accounts/index.js`        | patientAccountRouter      | POST   | `/clinics`                               | in handler / none         |
| Ops      | `modules/patient-accounts/index.js`        | patientAccountRouter      | DELETE | `/clinics/:code`                         | in handler / none         |
| Ops      | `modules/patients/portal.routes.js`        | portalRouter              | GET    | `/:slug`                                 | in handler / none         |
| Ops      | `modules/patients/portal.routes.js`        | portalRouter              | GET    | `/:slug/me`                              | in handler / none         |
| Ops      | `modules/patients/portal.routes.js`        | portalRouter              | POST   | `/:slug/patients`                        | in handler / none         |
| Ops      | `modules/patients/portal.routes.js`        | portalRouter              | POST   | `/:slug/patients/:id/consents`           | in handler / none         |
| Ops      | `modules/patients/portal.routes.js`        | portalRouter              | POST   | `/:slug/patients/:id/privacy-requests`   | in handler / none         |
| Ops      | `modules/patients/portal.routes.js`        | portalRouter              | GET    | `/:slug/doctors`                         | in handler / none         |
| Ops      | `modules/patients/portal.routes.js`        | portalRouter              | GET    | `/:slug/doctors/:id/slots`               | in handler / none         |
| Ops      | `modules/patients/portal.routes.js`        | portalRouter              | POST   | `/:slug/appointments`                    | in handler / none         |
| Ops      | `modules/patients/portal.routes.js`        | portalRouter              | GET    | `/:slug/appointments`                    | in handler / none         |
| Ops      | `modules/patients/portal.routes.js`        | portalRouter              | POST   | `/:slug/appointments/:id/cancel`         | in handler / none         |
| Ops      | `modules/patients/privacy.routes.js`       | privacyRouter             | GET    | `/notices`                               | P.PATIENTS_READ           |
| Ops      | `modules/patients/privacy.routes.js`       | privacyRouter             | POST   | `/notices`                               | in handler / none         |
| Ops      | `modules/patients/privacy.routes.js`       | privacyRouter             | PATCH  | `/notices/:id`                           | in handler / none         |
| Ops      | `modules/patients/privacy.routes.js`       | privacyRouter             | POST   | `/notices/:id/publish`                   | in handler / none         |
| Ops      | `modules/patients/privacy.routes.js`       | privacyRouter             | DELETE | `/notices/:id`                           | in handler / none         |
| Ops      | `modules/patients/privacy.routes.js`       | privacyRouter             | GET    | `/settings`                              | in handler / none         |
| Ops      | `modules/patients/privacy.routes.js`       | privacyRouter             | PUT    | `/settings`                              | in handler / none         |
| Ops      | `modules/patients/privacy.routes.js`       | privacyRouter             | GET    | `/duplicates`                            | in handler / none         |
| Ops      | `modules/patients/privacy.routes.js`       | privacyRouter             | POST   | `/duplicates/:id/decide`                 | in handler / none         |
| Ops      | `modules/patients/privacy.routes.js`       | privacyRouter             | GET    | `/requests`                              | in handler / none         |
| Ops      | `modules/patients/privacy.routes.js`       | privacyRouter             | POST   | `/requests`                              | P.PATIENTS_MANAGE         |
| Ops      | `modules/patients/privacy.routes.js`       | privacyRouter             | PATCH  | `/requests/:id`                          | in handler / none         |
| Ops      | `modules/patients/routes.js`               | patientsRouter            | GET    | `/`                                      | P.PATIENTS_READ           |
| Ops      | `modules/patients/routes.js`               | patientsRouter            | GET    | `/links/pending`                         | P.PATIENTS_MANAGE         |
| Ops      | `modules/patients/routes.js`               | patientsRouter            | POST   | `/`                                      | P.PATIENTS_MANAGE         |
| Ops      | `modules/patients/routes.js`               | patientsRouter            | GET    | `/:id`                                   | P.PATIENTS_READ           |
| Ops      | `modules/patients/routes.js`               | patientsRouter            | PATCH  | `/:id`                                   | P.PATIENTS_MANAGE         |
| Ops      | `modules/patients/routes.js`               | patientsRouter            | POST   | `/:id/contacts`                          | P.PATIENTS_MANAGE         |
| Ops      | `modules/patients/routes.js`               | patientsRouter            | GET    | `/:id/consents`                          | P.PATIENTS_READ           |
| Ops      | `modules/patients/routes.js`               | patientsRouter            | POST   | `/:id/consents`                          | P.PATIENTS_MANAGE         |
| Platform | `modules/platform/index.js`                | platformRouter            | POST   | `/auth/login`                            | limiter                   |
| Platform | `modules/platform/index.js`                | platformRouter            | POST   | `/auth/refresh`                          | requireCsrfHeader         |
| Platform | `modules/platform/index.js`                | platformRouter            | POST   | `/auth/logout`                           | requireCsrfHeader         |
| Platform | `modules/platform/index.js`                | platformRouter            | GET    | `/me`                                    | in handler / none         |
| Platform | `modules/platform/index.js`                | platformRouter            | POST   | `/me/password`                           | in handler / none         |
| Platform | `modules/platform/index.js`                | platformRouter            | GET    | `/organizations`                         | in handler / none         |
| Platform | `modules/platform/index.js`                | platformRouter            | GET    | `/organizations/:id`                     | in handler / none         |
| Platform | `modules/platform/index.js`                | platformRouter            | POST   | `/organizations`                         | in handler / none         |
| Platform | `modules/platform/index.js`                | platformRouter            | POST   | `/organizations/:id/invites`             | in handler / none         |
| Platform | `modules/platform/index.js`                | platformRouter            | POST   | `/organizations/:id/${action}`           | in handler / none         |
| Platform | `modules/platform/index.js`                | platformRouter            | GET    | `/audit`                                 | in handler / none         |
| Shared   | `modules/staff-access/users.routes.js`     | usersRouter               | GET    | `/roles`                                 | in handler / none         |
| Shared   | `modules/staff-access/users.routes.js`     | usersRouter               | GET    | `/`                                      | in handler / none         |
| Shared   | `modules/staff-access/users.routes.js`     | usersRouter               | POST   | `/`                                      | in handler / none         |
| Shared   | `modules/staff-access/users.routes.js`     | usersRouter               | PATCH  | `/:id`                                   | in handler / none         |
| Shared   | `modules/staff-access/users.routes.js`     | usersRouter               | PUT    | `/:id/roles`                             | in handler / none         |
| Mgt      | `modules/tasks/routes.js`                  | tasksRouter               | GET    | `/`                                      | in handler / none         |
| Mgt      | `modules/tasks/routes.js`                  | tasksRouter               | GET    | `/analytics`                             | in handler / none         |
| Mgt      | `modules/tasks/routes.js`                  | tasksRouter               | POST   | `/`                                      | in handler / none         |
| Mgt      | `modules/tasks/routes.js`                  | tasksRouter               | GET    | `/:id`                                   | in handler / none         |
| Mgt      | `modules/tasks/routes.js`                  | tasksRouter               | PATCH  | `/:id`                                   | in handler / none         |
| Mgt      | `modules/tasks/routes.js`                  | tasksRouter               | DELETE | `/:id`                                   | in handler / none         |
| Mgt      | `modules/tasks/routes.js`                  | tasksRouter               | POST   | `/:id/comments`                          | in handler / none         |
| Mgt      | `modules/tasks/routes.js`                  | selfTasksRouter           | GET    | `/`                                      | requireEmployee           |
| Mgt      | `modules/tasks/routes.js`                  | selfTasksRouter           | PATCH  | `/:id/status`                            | requireEmployee           |
| Mgt      | `modules/tasks/routes.js`                  | selfTasksRouter           | POST   | `/:id/comments`                          | requireEmployee           |
| Ops      | `modules/whatsapp/routes.js`               | whatsappWebhookRouter     | GET    | `/`                                      | in handler / none         |
| Ops      | `modules/whatsapp/routes.js`               | whatsappWebhookRouter     | POST   | `/`                                      | in handler / none         |
| Ops      | `modules/whatsapp/routes.js`               | whatsappSettingsRouter    | GET    | `/whatsapp`                              | in handler / none         |
| Ops      | `modules/whatsapp/routes.js`               | whatsappSettingsRouter    | PUT    | `/whatsapp`                              | in handler / none         |
| Ops      | `modules/whatsapp/routes.js`               | whatsappSettingsRouter    | GET    | `/notifications`                         | in handler / none         |
| Shared   | `api/v1/health.routes.js`                  | healthRouter              | GET    | `/`                                      | in handler / none         |
| Shared   | `api/v1/health.routes.js`                  | healthRouter              | GET    | `/live`                                  | in handler / none         |
| Shared   | `api/v1/health.routes.js`                  | healthRouter              | GET    | `/ready`                                 | in handler / none         |
