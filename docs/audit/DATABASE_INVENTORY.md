# Database inventory (Phase 0, read-only)

Generated on 2026-11-21 from a local PostgreSQL 16 database migrated from scratch with the 17 Knex
migrations at commit `6789bb0` (`npm run db:migrate`). Production (Neon, PostgreSQL 17) was **not**
inspected. Only migrations 1–13 exist on the deployed branches `main` and `demo`; 14–17 are on
`agentic-development` / `ccr-db9bce37-2qpnkc` only (see MIGRATION_RISK_REGISTER).

Columns: RLS = row-level security enabled; Forced = `FORCE ROW LEVEL SECURITY`; Org/Branch = has
`organization_id` / `branch_id`; Idx/FK/Trg = number of indexes, foreign keys and user triggers.
Product owner is the proposed logical owner (DEPENDENCY_MAP).

Application role `healthos_app`: `NOSUPERUSER NOBYPASSRLS` (verified). The API refuses to start in
production as a superuser or `BYPASSRLS` role (`apps/api/src/config`, tested in `config.test.js`).

| Table                           | Migration                     | Proposed owner | RLS | Forced | Org | Branch | Cols | Idx | FK  | Trg |
| ------------------------------- | ----------------------------- | -------------- | --- | ------ | --- | ------ | ---- | --- | --- | --- |
| `appointments`                  | appointments_queue            | Ops            | yes | yes    | yes | yes    | 17   | 6   | 3   | 0   |
| `attendance_days`               | attendance                    | Mgt            | yes | yes    | yes | yes    | 24   | 3   | 2   | 0   |
| `attendance_policies`           | attendance                    | Mgt            | yes | yes    | yes | —      | 15   | 2   | 1   | 0   |
| `attendance_punches`            | attendance                    | Mgt            | yes | yes    | yes | yes    | 15   | 2   | 2   | 0   |
| `attendance_regularizations`    | attendance                    | Mgt            | yes | yes    | yes | —      | 13   | 3   | 1   | 0   |
| `audit_logs`                    | tenancy_foundation            | Shared         | yes | yes    | yes | —      | 11   | 2   | 1   | 1   |
| `auth_sessions`                 | tenancy_foundation            | Shared         | yes | yes    | yes | —      | 12   | 4   | 1   | 0   |
| `branches`                      | tenancy_foundation            | Shared         | yes | yes    | yes | —      | 12   | 3   | 1   | 0   |
| `consents`                      | patients_consent              | Ops            | yes | yes    | yes | —      | 13   | 2   | 3   | 0   |
| `contact_patient_links`         | patients_consent              | Ops            | yes | yes    | yes | —      | 11   | 4   | 2   | 0   |
| `contacts`                      | patients_consent              | Ops            | yes | yes    | yes | —      | 5    | 3   | 1   | 0   |
| `data_principal_requests`       | patients_consent              | Ops            | yes | yes    | yes | —      | 12   | 1   | 1   | 0   |
| `departments`                   | org_structure_and_employees   | Mgt            | yes | yes    | yes | —      | 6    | 3   | 1   | 0   |
| `designations`                  | org_structure_and_employees   | Mgt            | yes | yes    | yes | —      | 6    | 3   | 1   | 0   |
| `doctor_schedules`              | appointments_queue            | Ops            | yes | yes    | yes | —      | 8    | 2   | 1   | 0   |
| `doctor_time_off`               | appointments_queue            | Ops            | yes | yes    | yes | —      | 6    | 2   | 1   | 0   |
| `doctors`                       | appointments_queue            | Ops            | yes | yes    | yes | yes    | 13   | 3   | 3   | 0   |
| `employee_claims`               | employee_claims               | Mgt            | yes | yes    | yes | —      | 22   | 5   | 3   | 0   |
| `employee_device_registrations` | device_shift_profile_requests | Mgt            | yes | yes    | yes | —      | 10   | 2   | 2   | 0   |
| `employee_message_recipients`   | employee_messages             | Mgt            | yes | yes    | yes | —      | 5    | 2   | 2   | 0   |
| `employee_messages`             | employee_messages             | Mgt            | yes | yes    | yes | —      | 11   | 3   | 1   | 0   |
| `employee_statutory`            | statutory                     | Mgt            | yes | yes    | yes | —      | 9    | 1   | 1   | 0   |
| `employees`                     | org_structure_and_employees   | Mgt            | yes | yes    | yes | yes    | 21   | 9   | 7   | 0   |
| `holidays`                      | org_structure_and_employees   | Mgt            | yes | yes    | yes | yes    | 7    | 3   | 2   | 0   |
| `leave_balance_adjustments`     | leave                         | Mgt            | yes | yes    | yes | —      | 10   | 3   | 2   | 0   |
| `leave_requests`                | leave                         | Mgt            | yes | yes    | yes | —      | 20   | 3   | 2   | 0   |
| `leave_types`                   | leave                         | Mgt            | yes | yes    | yes | —      | 15   | 3   | 1   | 0   |
| `notification_log`              | whatsapp_notifications        | Ops            | yes | yes    | yes | —      | 9    | 2   | 1   | 0   |
| `organizations`                 | tenancy_foundation            | Shared         | yes | yes    | —   | —      | 11   | 2   | 0   | 0   |
| `otp_challenges`                | attendance                    | Shared         | yes | yes    | yes | —      | 11   | 2   | 2   | 0   |
| `patient_account_clinics`       | patient_accounts              | Ops            | —   | —      | yes | —      | 4    | 1   | 2   | 0   |
| `patient_account_otps`          | patient_accounts              | Ops            | —   | —      | —   | —      | 8    | 2   | 0   | 0   |
| `patient_account_sessions`      | patient_accounts              | Ops            | —   | —      | —   | —      | 9    | 3   | 1   | 0   |
| `patient_accounts`              | patient_accounts              | Ops            | —   | —      | —   | —      | 5    | 2   | 0   | 0   |
| `patient_duplicate_flags`       | patients_consent              | Ops            | yes | yes    | yes | —      | 10   | 2   | 2   | 0   |
| `patient_settings`              | patients_consent              | Ops            | yes | yes    | yes | —      | 4    | 1   | 1   | 0   |
| `patients`                      | patients_consent              | Ops            | yes | yes    | yes | —      | 15   | 5   | 3   | 0   |
| `pay_policies`                  | payroll                       | Mgt            | yes | yes    | yes | —      | 21   | 2   | 2   | 0   |
| `payroll_adjustments`           | payroll                       | Mgt            | yes | yes    | yes | —      | 10   | 1   | 2   | 1   |
| `payroll_items`                 | payroll                       | Mgt            | yes | yes    | yes | —      | 13   | 3   | 2   | 1   |
| `payroll_runs`                  | payroll                       | Mgt            | yes | yes    | yes | yes    | 16   | 3   | 2   | 1   |
| `payroll_settings`              | payroll                       | Mgt            | yes | yes    | yes | —      | 7    | 1   | 1   | 0   |
| `platform_admins`               | platform_admin                | Platform       | —   | —      | —   | —      | 10   | 2   | 0   | 0   |
| `platform_audit_logs`           | platform_admin                | Platform       | —   | —      | yes | —      | 8    | 2   | 2   | 0   |
| `platform_sessions`             | platform_admin                | Platform       | —   | —      | —   | —      | 8    | 3   | 1   | 0   |
| `privacy_notice_versions`       | patients_consent              | Ops            | yes | yes    | yes | —      | 10   | 4   | 1   | 0   |
| `profile_update_requests`       | device_shift_profile_requests | Mgt            | yes | yes    | yes | —      | 12   | 3   | 3   | 0   |
| `queue_counters`                | appointments_queue            | Ops            | yes | yes    | yes | —      | 4    | 1   | 1   | 0   |
| `queue_entries`                 | appointments_queue            | Ops            | yes | yes    | yes | yes    | 22   | 9   | 4   | 0   |
| `salary_components`             | payroll                       | Mgt            | yes | yes    | yes | —      | 13   | 3   | 2   | 0   |
| `salary_structure_lines`        | payroll                       | Mgt            | yes | yes    | yes | —      | 5    | 2   | 2   | 0   |
| `salary_structures`             | payroll                       | Mgt            | yes | yes    | yes | —      | 9    | 3   | 1   | 0   |
| `shift_change_requests`         | device_shift_profile_requests | Mgt            | yes | yes    | yes | —      | 16   | 3   | 6   | 0   |
| `shifts`                        | org_structure_and_employees   | Mgt            | yes | yes    | yes | —      | 9    | 3   | 1   | 0   |
| `statutory_rules`               | statutory                     | Mgt            | yes | yes    | yes | —      | 13   | 2   | 1   | 1   |
| `task_comments`                 | tasks                         | Mgt            | yes | yes    | yes | —      | 8    | 2   | 4   | 0   |
| `tasks`                         | tasks                         | Mgt            | yes | yes    | yes | yes    | 18   | 4   | 6   | 0   |
| `user_invites`                  | platform_admin                | Platform       | yes | yes    | yes | —      | 10   | 3   | 2   | 0   |
| `user_role_assignments`         | tenancy_foundation            | Shared         | yes | yes    | yes | yes    | 6    | 3   | 2   | 0   |
| `users`                         | tenancy_foundation            | Shared         | yes | yes    | yes | —      | 13   | 4   | 1   | 0   |
| `whatsapp_channels`             | whatsapp_notifications        | Ops            | yes | yes    | yes | —      | 7    | 3   | 1   | 0   |
| `whatsapp_conversations`        | whatsapp_notifications        | Ops            | yes | yes    | yes | —      | 5    | 1   | 1   | 0   |
| `whatsapp_inbound_events`       | whatsapp_notifications        | Ops            | yes | yes    | yes | —      | 9    | 3   | 1   | 0   |

## Findings

1. **Forced RLS** on 55 of the 57 tables that have `organization_id`. The two without RLS,
   `platform_audit_logs` and `patient_account_clinics`, are platform-level by design (ADR 0009, ADR 0011)
   and are only reached through `withSystem()` in the platform and patient-account modules.
2. **Single-column foreign keys between tenant tables (cross-tenant reference risk).** Migrations 1–13 use
   composite `(organization_id, id)` foreign keys. Migrations 14–16 use 18 single-column keys, so the
   database does not stop a row from pointing at another organization's row. Services now check
   ownership in code (commit `6789bb0`), but the database should enforce it too:
   - `tasks`: `branch_id`, `department_id`, `assigned_to_employee_id`, `assigned_by_user_id`, `created_by_user_id`;
   - `task_comments`: `task_id`, `author_user_id`, `author_employee_id`;
   - `employee_claims`: `employee_id`, `decided_by_user_id`;
   - `employee_device_registrations`: `employee_id`;
   - `shift_change_requests`: `employee_id`, `swap_with_employee_id`, `current_shift_id`, `requested_shift_id`, `decided_by_user_id`;
   - `profile_update_requests`: `employee_id`, `decided_by_user_id`.
3. **No product/subscription tables exist** (`products`, `organization_subscriptions`, entitlements):
   see FEATURE_GAP_ANALYSIS.
4. **Cross-product reference:** `doctors (organization_id, department_id) → departments` (Ops → Mgt),
   made `ON DELETE SET NULL` by migration 17. `branches` is referenced by both products and is shared.
5. Money: `numeric(12,2)` rupees in payroll; `numeric(15,0)` paise in `employee_claims`. Both are
   decimal-safe, but the two units differ and need care in any shared reporting.
