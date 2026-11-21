# Authorization matrix (Phase 0, read-only)

Source: `apps/api/src/modules/staff-access/permissions.js`, route guards, handler checks and integration
tests at commit `6789bb0` (2026-11-21).

## 1. How authorization works today

- **Four actor types, four token audiences** (each with its own key and cookie; not interchangeable):
  staff/employee `healthos`, patient `healthos-patient`, platform admin `healthos-platform`, and the
  unauthenticated tracking link (16-character code). Verified by `security-and-vulnerability.test.js`
  and `auth.test.js`.
- **Roles are hard-coded** in `ROLES` (code, not data). A user can hold several roles; each assignment
  can be limited to a branch (`user_role_assignments.branch_id`), which becomes `req.auth.branchIds`.
  Organizations **cannot** define custom roles, permission bundles or scopes (SRS §12 and V3.4 ask for
  configurable permissions).
- **Team scope comes from the reporting line**, not a role: an employee is a "manager" when someone has
  `reporting_manager_id` = them (`me.employee.isManager`). Managers get their direct reports' attendance,
  leave and correction approvals, tasks, shift requests and messages. There are no indirect-report,
  department, team, dotted-line or delegation scopes.
- **Tenant isolation**: every handler filters by `organization_id` and runs in `withTenant()`; forced RLS
  is the second layer (DATABASE_INVENTORY). Every module has a cross-tenant integration test.

## 2. Role → permission matrix (as coded)

`●` = granted. `owner`/`admin` hold every permission.

| Permission                                    | owner / admin | clinic_manager | hr_manager | payroll_manager | department_manager | team_leader | receptionist | doctor    | nurse | employee |
| --------------------------------------------- | ------------- | -------------- | ---------- | --------------- | ------------------ | ----------- | ------------ | --------- | ----- | -------- |
| organization.manage, users.manage, audit.read | ●             |                |            |                 |                    |             |              |           |       |          |
| branches.read / holidays.read                 | ●             | ●              | ●          | ●               | ●                  | ●           | ●            | ●         | ●     | holidays |
| users.read                                    | ●             | ●              | ●          |                 |                    |             |              |           |       |          |
| org_structure.manage                          | ●             |                | ●          |                 |                    |             |              |           |       |          |
| employees.read / manage                       | ●             | read           | ●          | read            |                    |             |              |           |       |          |
| attendance.read / manage                      | ●             | read           | ●          | read            |                    |             |              |           |       |          |
| leave.read / manage                           | ●             | read           | ●          | read            |                    |             |              |           |       |          |
| payroll.read / manage / pay                   | ●             |                |            | ●               |                    |             |              |           |       |          |
| payroll.approve                               | ●             |                |            |                 |                    |             |              |           |       |          |
| claims.read / manage                          | ●             |                | ●          |                 |                    |             |              |           |       |          |
| claims.audit                                  | ●             |                |            |                 |                    |             |              |           |       |          |
| tasks.read / manage                           | ●             | ●              | ●          |                 | ●                  | ●           |              |           |       |          |
| shift_requests.read / manage                  | ●             | ●              | ●          |                 | ●                  | ●           |              |           |       |          |
| profile_requests.read / manage                | ●             |                | ●          |                 |                    |             |              |           |       |          |
| patients.read / manage                        | ●             | ●              |            |                 |                    |             | ●            | read      | read  |          |
| privacy.manage, doctors.manage                | ●             | ●              |            |                 |                    |             |              |           |       |          |
| appointments.read / manage                    | ●             | ●              |            |                 |                    |             | ●            | read      | read  |          |
| queue.manage                                  | ●             | ●              |            |                 |                    |             | ●            | own queue | ●     |          |

Plus, through the employee link: own attendance, leave, payslips, messages, tasks, claims, shift and
profile requests, device (`/me/*`); and, as a reporting manager, the team scope above.

## 3. Compared with the SRS (§12) and the Suntek V3 addendum

| Rule                                                                                                  | Status                           | Evidence / gap                                                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Employee sees only own records                                                                        | EXISTING_AND_WORKING             | `/me/*` routes use `req.auth.employee.id`; IDOR tests for tasks/claims/requests                                                                                                                           |
| TL / manager limited to their team                                                                    | **NEEDS_OWNER_DECISION**         | Reporting-line managers are team-scoped, but the `team_leader` and `department_manager` **roles** hold org-wide `tasks.*` and `shift_requests.*` (within their branches). SRS: "Monitor tasks: TL = team" |
| Configurable leave approver per leave type (TL / manager / HR / owner)                                | EXISTING_BUT_INCOMPLETE          | Only "1 level = reporting manager" or "2 levels = manager then HR" per leave type                                                                                                                         |
| Loans approved only by HR; owner view/audit                                                           | **NEEDS_OWNER_DECISION**         | Owner/admin hold `claims.manage` (all permissions) and can approve                                                                                                                                        |
| HR approval → separate Finance payment (V3.9)                                                         | MISSING                          | No finance role, no payment step, no finance queue. HR records repayments                                                                                                                                 |
| Owner does not automatically see salary/private data (V3.6)                                           | **NEEDS_OWNER_DECISION**         | Owner = all permissions, including payroll and patients                                                                                                                                                   |
| Payroll prepare / approve separation                                                                  | EXISTING_AND_WORKING             | `payroll.manage` vs `payroll.approve` (owner/admin only); `payroll.test.js`                                                                                                                               |
| Custom roles, permission bundles, scopes (department, team, indirect reports, delegation with expiry) | MISSING                          | Roles are code constants                                                                                                                                                                                  |
| Users cannot grant themselves roles                                                                   | EXISTING_AND_WORKING             | `users.manage` owner/admin only; `OWNER_ONLY_ROLES`; `permissions.test.js`                                                                                                                                |
| Reporting-line change revokes access at once                                                          | EXISTING_AND_WORKING (by design) | Scope is computed per request from `reporting_manager_id`; no cached grants. Pending approvals are not re-routed                                                                                          |
| Hidden menu ≠ security                                                                                | EXISTING_AND_WORKING             | API checks every route; UI hiding documented as convenience (`AppLayout.jsx`)                                                                                                                             |
| Platform admin cannot read tenant business records                                                    | EXISTING_AND_WORKING             | Console returns counts only (`platform.test.js`)                                                                                                                                                          |
| Separate Finance, Department Head, Director, Auditor roles                                            | MISSING                          | Not in `ROLES`                                                                                                                                                                                            |

## 4. Tests that cover authorization today

`permissions.test.js`, `tenant-isolation.test.js`, `srs-access-hardening.test.js` (17 object-level
tests), per-module cross-tenant tests in all 22 integration files, `security-and-vulnerability.test.js`
(token audiences, role permission sets), `decoupling-routers.test.js`. The 25-case V3.14 matrix is
**not** covered as a whole: cases 4–9, 13–16, 18, 22–25 have no dedicated tests (no Finance role, no
department-head dashboards, no delegation, no search/export scoping tests).
