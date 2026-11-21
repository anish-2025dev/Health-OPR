# Delivery roadmap

Phases come from the project spec. A phase starts only after its plan is approved. Detailed HR scope:
[`requirements/hr-attendance-leave-payroll.md`](requirements/hr-attendance-leave-payroll.md).

| #   | Phase                                 | Key deliverables                                                                                                                                                                                             | Status                                                                                                                       |
| --- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| 0   | Architecture & repository foundation  | Monorepo, AGENTS.md, README, devcontainer, Docker Compose, ADRs                                                                                                                                              | ✅ Done                                                                                                                      |
| 1   | Application foundation                | React app, Express API, PostgreSQL + Redis connections, health endpoints, CI, Render + Neon deployment                                                                                                       | ✅ Done (minimal); WebSocket and job worker scaffolds deferred to the phases that need them                                  |
| 2   | Tenant authentication & authorization | Organizations, branches, users, roles, permissions, RLS, tenant isolation tests                                                                                                                              | ✅ Done                                                                                                                      |
| 3   | Patient registration                  | Clinic QR landing page, OTP adapter, patient profile, contact links, family selection                                                                                                                        | ✅ Done                                                                                                                      |
| 4   | Consent & privacy                     | Notice versions, consent records, communication preferences, withdrawal, audit                                                                                                                               | ✅ Done                                                                                                                      |
| 5   | Appointments & queue                  | Doctor schedules, appointments, walk-ins, check-in, transactional tokens, live queue                                                                                                                         | ✅ Done (live updates by 5-second polling)                                                                                   |
| 6   | WhatsApp & SMS                        | Webhook, existing-patient lookup, family selection, booking flow, templates, SMS fallback                                                                                                                    | ✅ Done (needs Meta WhatsApp + MSG91 accounts to go live)                                                                    |
| 7   | Clinic dashboard                      | Patient search, appointment management, queue board, receptionist workflow, reports                                                                                                                          | ✅ Done (live updates by 5-second polling)                                                                                   |
| 8   | Employee management                   | Departments, designations, shifts, week-offs, holiday calendar, employee profiles (ID, mobile, branch, reporting manager, status), branch geofence. Documents deferred to a later phase (needs file storage) | ✅ Done                                                                                                                      |
| 9a  | Attendance                            | Attendance policies, employee mobile-OTP sign-in, "Mark attendance" with geofence + SMS OTP, status engine, dashboards, late-in, team view, edit with reason, regularization, exports                        | ✅ Done                                                                                                                      |
| 9b  | Leave                                 | Configurable leave types, balances/accrual, apply/cancel, 1- or 2-level approval, team calendar, LOP                                                                                                         | ✅ Done                                                                                                                      |
| 10  | Payroll foundation                    | Day-rate setting, salary components/structures, company deduction policies, attendance-driven deductions, payroll runs, approval, payslip PDFs, bulk/own download                                            | ✅ Done                                                                                                                      |
| 11  | Statutory payroll                     | Effective-dated rule configuration, PF, ESI, professional tax, TDS, gratuity, professional validation                                                                                                        | ✅ Done (rules entered and approved by each organization; TDS amount set by payroll; professional validation still required) |
| 12  | Employee self-service & analytics     | Employee portal polish, workforce analytics                                                                                                                                                                  | ✅ Done (workforce + clinic analytics, employee messages)                                                                    |
| 13  | Production readiness                  | Security review, load tests, backup restore test, monitoring, deployment hardening, runbooks                                                                                                                 | ✅ Done for pilot (security review, runbook, restore drill, CSP); load test and external pen test before scale-up            |

## Build order (HR and clinic in parallel)

The product owner chose to alternate HR and clinic work after the shared foundation:

```
2 Auth & tenancy (shared)
 → 8  Employees & org structure  (also the staff and doctor records the clinic side needs)
 → 3+4 Patient registration + consent
 → 9a Attendance (QR)
 → 5  Appointments & queue
 → 9b Leave
 → 7  Clinic dashboard
 → 10 Payroll & payslips
 → 6  WhatsApp & SMS
 → 11 Statutory payroll → 12 → 13
```

Each step is deployable on its own. Phase 13 items such as backups, monitoring and a security review must be
in place before real patient or employee data is used. Payroll used for real salaries also needs
professional payroll validation (Phase 11).

---

## Suntek Ecosystem Architecture Restructuring Roadmap (corrected 2026-11-22)

An earlier version of this table marked phases 0–9 "✅ Done", including "Production & Staging
Verification". That overstated the position: the work exists **only on branches**, nothing has been
staged or deployed, and no staging environment exists. Current, evidence-based status and the plan
going forward: `docs/PROJECT_CONTEXT.md` §16, `docs/audit/EXISTING_SYSTEM_AUDIT.md` and
`docs/IMPLEMENTATION_PLAN.md`.

| Phase | Title (earlier plan)                       | Actual status                                                                        |
| ----- | ------------------------------------------ | ------------------------------------------------------------------------------------ |
| 0     | System audit & SRS gap analysis            | Redone as a read-only audit on 2026-11-21 (`docs/audit/`); owner review in progress  |
| 1     | Architectural design & contracts           | Documents exist in `docs/architecture/`; not approved against the Suntek master spec |
| 2     | Logical product decoupling                 | IMPLEMENTED, TESTED; coupling remains (DEPENDENCY_MAP D-1…D-3)                       |
| 3     | Independent frontend surfaces              | IMPLEMENTED (builds); not deployed                                                   |
| 4     | Database decoupling & isolation            | Migration 17 had a defect, fixed by migration 18                                     |
| 5     | Error handling & observability             | IMPLEMENTED, TESTED; S-8/S-9 open                                                    |
| 6     | Testing & CI/CD                            | CI gaps found and fixed 2026-11-22; no E2E/load/SAST yet                             |
| 7     | Security hardening & boundary verification | Several findings (S-1…S-13); critical ones fixed 2026-11-22                          |
| 8     | Production deployment blueprint            | Extra paid services removed from `render.yaml`; split blueprint not approved         |
| 9     | Production & staging verification          | **Not done**: no staging environment                                                 |

---

## SRS workforce platform (Employee Management & Workforce Operations SRS)

| Phase | Title                        | Scope                                                                                                                                                                                                                                    | Status                                       |
| ----- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| **A** | Web screens for built APIs   | My tasks, task board, financial requests (employee, HR, owner audit), shift/profile change requests and approvals, device card and reset, owner dashboard; object-level access fixes, owner payroll query fix; device ID sent at sign-in | IMPLEMENTED, TESTED (2026-11-21); not staged |
| **B** | Leave approver per type      | Approver role per leave type (TL / manager / HR / owner), "request more information" status                                                                                                                                              | Proposed                                     |
| **C** | Notifications upgrade        | Priority, team/department broadcast, delivery status, task deadline reminders (scheduled job)                                                                                                                                            | Proposed                                     |
| **D** | WhatsApp OTP                 | Employee sign-in and attendance OTPs over WhatsApp with SMS fallback (needs an approved Meta template)                                                                                                                                   | Proposed                                     |
| **E** | Temporary shifts in schedule | Apply approved temporary shift changes to attendance for their dates                                                                                                                                                                     | Proposed                                     |
