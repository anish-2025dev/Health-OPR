# Feature gap analysis (Phase 0)

Commit `6789bb0`, 2026-11-21. IDs follow Part 1 "Additional feature traceability" (`SUN-*` new Suntek
requirement, `SRS-HR-*` HRMS SRS, `LEG-*` existing behaviour to fix, `FUT-*` future). Each gap was
searched for in source, migrations, routes, UI and tests before being called missing.

## 1. Platform: products, subscriptions, entitlements (Suntek Part 2 §6–9)

| ID          | Requirement                                                                                                     | Finding                                                                                                         | Status                                         |
| ----------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| SUN-SUB-001 | Product catalog (`SUNTEK_MGT`, `SUNTEK_OPS`, placeholder `SUNTEK_TRANSPORT`) with modules/features              | No `products` table or registry. Only `PRODUCT_MODE` env var per **deployment**                                 | MISSING                                        |
| SUN-SUB-002 | Subscription state machine (NONE, TRIAL, ACTIVE, GRACE_PERIOD, EXPIRED, SUSPENDED, CANCELLED) per org × product | None. `organizations.status` (`active/suspended/closed`) blocks the whole org, not a product                    | MISSING                                        |
| SUN-SUB-003 | Entitlements by product/module/feature/branch/time window                                                       | None                                                                                                            | MISSING                                        |
| SUN-SUB-004 | Super-admin controls (enable/disable, dates, renew, suspend, NONE, notes, history)                              | Console can onboard, suspend/reactivate org, issue owner links                                                  | EXISTING_BUT_INCOMPLETE (extend the console)   |
| SUN-SUB-005 | Server-side entitlement middleware on every protected route; missing data denies                                | None                                                                                                            | MISSING (depends on 001–003 and backfill, R-4) |
| SUN-SUB-006 | Dynamic navigation from entitlements + permissions; restricted status screen                                    | Navigation is permission-based only (`AppLayout.jsx`); hospital menus show for anyone with hospital permissions | MISSING                                        |
| SUN-SUB-007 | 3-day expiry warning (idempotent job, delivery records, no warning after renewal)                               | No scheduler/outbox except WhatsApp sweep; no email channel                                                     | MISSING                                        |
| SUN-SUB-008 | Expiry enforcement at effective time; renewal restores without data loss                                        | None                                                                                                            | MISSING                                        |
| SUN-SUB-009 | Organization industry type (informational only, never grants access)                                            | Not stored                                                                                                      | MISSING (small)                                |

## 2. Architecture and product independence (Part 1 §1.2, Part 2 §18)

| ID           | Requirement                           | Finding                                                              | Status                  |
| ------------ | ------------------------------------- | -------------------------------------------------------------------- | ----------------------- |
| SUN-ARCH-001 | Mgt and Ops independently deployable  | Router factories + `PRODUCT_MODE` exist (undeployed); one shared DB  | EXISTING_BUT_INCOMPLETE |
| SUN-ARCH-002 | No cross-product imports / SQL        | D-1…D-4 (DEPENDENCY_MAP)                                             | EXISTING_BUT_INCOMPLETE |
| SUN-ARCH-003 | Per-product CI and release            | Domain test/build matrix exists but uses hard-coded lists (T-2, T-3) | EXISTING_BUT_INCOMPLETE |
| SUN-ARCH-004 | Staging environment before production | None                                                                 | MISSING                 |

## 3. Hierarchy, RBAC and workflows (Part 1 V3)

| ID           | Requirement                                                                                                 | Finding                                                                                                   | Status                              |
| ------------ | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| SUN-RBAC-001 | Configurable roles, permission bundles, scoped assignments (branch/department/team/direct/indirect/records) | Code-defined roles; branch scope only; team = direct reports                                              | MISSING (largest structural change) |
| SUN-RBAC-002 | Teams, sub-departments, TL field, dotted-line, effective-dated reporting history                            | Department + one reporting manager only                                                                   | EXISTING_BUT_INCOMPLETE             |
| SUN-RBAC-003 | Finance roles and queue; HR approval → durable finance work item → payment recording                        | None                                                                                                      | MISSING                             |
| SUN-RBAC-004 | Delegation / acting assignments with expiry                                                                 | None                                                                                                      | MISSING                             |
| SUN-RBAC-005 | Separation of duties (requester ≠ approver; HR ≠ payer)                                                     | Payroll prepare/approve split exists; claims: an employee with HR role could approve own claim (no check) | EXISTING_BUT_INCOMPLETE             |
| SUN-RBAC-006 | Configurable approval engine (stages, roles, thresholds, escalation)                                        | Leave has 1–2 fixed levels; others single-step                                                            | MISSING                             |
| SUN-RBAC-007 | V3.14 security test matrix (25 cases)                                                                       | ~10 of 25 covered                                                                                         | EXISTING_BUT_INCOMPLETE             |

## 4. HRMS SRS gaps (beyond FEATURE_INVENTORY statuses)

| ID         | SRS ref    | Gap                                                                       | Status                                                                          |
| ---------- | ---------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| SRS-HR-001 | §3.1       | OTP via WhatsApp (SRS) vs SMS (owner decision)                            | NEEDS_OWNER_DECISION (keep SMS; Suntek Part 1 §2.3 says do not silently switch) |
| SRS-HR-002 | §4.1, §4.3 | Task attachments and completion evidence                                  | MISSING (needs file storage)                                                    |
| SRS-HR-003 | §4.5       | Deadline notifications and reminders                                      | MISSING                                                                         |
| SRS-HR-004 | V3.8       | Acknowledge / submit for review / changes requested / reviewer approval   | MISSING                                                                         |
| SRS-HR-005 | §5.2–5.3   | Team/department broadcast, priority, delivery status, event notifications | EXISTING_BUT_INCOMPLETE                                                         |
| SRS-HR-006 | §6.2–6.3   | Approver per leave type by role; request information; attachments         | EXISTING_BUT_INCOMPLETE                                                         |
| SRS-HR-007 | §8.2       | Apply approved temporary shift changes to the schedule                    | EXISTING_BUT_INCOMPLETE                                                         |
| SRS-HR-008 | §9.2       | Supporting documents as files                                             | MISSING (URL only; S-1)                                                         |
| SRS-HR-009 | §10.2      | Loan/advance deductions flowing into payroll                              | MISSING (pay policies can be set by hand)                                       |
| SRS-HR-010 | §11.6      | Payroll trends and department payroll on the owner dashboard              | MISSING                                                                         |
| SRS-HR-011 | §7.2       | Mobile number change via request (sign-in identity)                       | EXISTING_BUT_INCOMPLETE (free text "other"; HR edits by hand)                   |
| SRS-HR-012 | —          | Overtime approval                                                         | MISSING                                                                         |

## 5. Patient phone verification (Suntek Part 2 §12, §5)

| ID          | Requirement                                                                                             | Finding                                                                                                                                                                                                                                                                                    | Status                                                      |
| ----------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| SUN-PAT-001 | Patient adds/changes a number; OTP to the **new** number; verified only on success                      | `contacts.phone_verified_at` exists. Numbers are verified when a patient signs in by OTP (patient website) or messages from that number (WhatsApp). Reception-added numbers stay unverified. **No patient-initiated add/change-number flow** and no way to verify a reception-added number | EXISTING_BUT_INCOMPLETE                                     |
| SUN-PAT-002 | Purpose- and number-bound challenge; expiry; attempts; resend cooldown; replay prevention; HMAC storage | `patient_account_otps` covers sign-in only, with these controls; reusable pattern                                                                                                                                                                                                          | EXISTING_BUT_INCOMPLETE (new purpose `phone_change` needed) |
| SUN-PAT-003 | Old verified number kept until the new one succeeds; family contacts preserved; never merge by phone    | Contact/link model already separates phone from identity                                                                                                                                                                                                                                   | EXISTING_AND_WORKING (model); flow MISSING                  |
| SUN-PAT-004 | Audit request/success/failure/replacement                                                               | Audit infrastructure exists                                                                                                                                                                                                                                                                | MISSING for this flow                                       |

## 6. Operations, testing, documentation

| ID          | Requirement                                                                    | Status                                                                                                                                          |
| ----------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| SUN-OPS-001 | E2E suite for the 20 critical journeys                                         | MISSING                                                                                                                                         |
| SUN-OPS-002 | Load tests (k6) with measured p50/p95/p99                                      | MISSING                                                                                                                                         |
| SUN-OPS-003 | SAST, DAST, dependency audit in CI                                             | MISSING (gitleaks only)                                                                                                                         |
| SUN-OPS-004 | Job monitoring, alerting                                                       | MISSING (S-8)                                                                                                                                   |
| SUN-OPS-005 | Restore drill evidence                                                         | NEEDS_TESTING (R-8)                                                                                                                             |
| SUN-OPS-006 | Document set (Part 2 §21: ARCHITECTURE, PRODUCT_BOUNDARIES, …, ROLLBACK_GUIDE) | EXISTING_BUT_INCOMPLETE: `PROJECT_CONTEXT.md`, `docs/architecture/*`, `api.md`, runbook, deployment guides exist; names differ; several missing |
| SUN-OPS-007 | `PROJECT_CONTEXT.md` free of unsupported claims                                | NEEDS_OWNER_DECISION / fix: §16 "staging verification completed" is unsupported (DEPLOYMENT_AUDIT §1)                                           |

## 7. Future (not to be built now)

FUT-001 Suntek-transport product (registry placeholder only) · FUT-002 payment gateway / automated
billing · FUT-003 WebSocket push · FUT-004 performance reviews · FUT-005 physical database split ·
FUT-006 medical history / clinical notes (pilot exclusion stands).
