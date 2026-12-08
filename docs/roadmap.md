# Roadmap

What is built, and what comes next. Details of every feature: `docs/PROJECT_CONTEXT.md`. A phase
starts only after its plan is approved (`AGENTS.md`).

## Built (all on `main` since 2026-12-07)

| Area                   | What                                                                                                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Foundation             | Monorepo, tenant authentication and authorization, RLS on every tenant table, platform console with one-time owner invites, products and subscriptions                                                       |
| Clinic                 | Patient registration and consent, patient website, appointments and live queue, WhatsApp and SMS, clinic dashboard                                                                                           |
| HR (Suntek-HRS)        | Employees, attendance with geofence and codes, leave with approvers per type, payroll with effective-dated statutory rules, tasks, loans and advances, messages, self-service                                |
| Hospital (Suntek-OPR)  | HMS P2–P8: visits and inpatient care, billing with GST as data, pharmacy, lab and radiology, nursing station and consultation notes (off per hospital until switched on, decision D1), hospital intelligence |
| Analytics              | Owner dashboard, workforce and clinic analytics, role analytics dashboards                                                                                                                                   |
| Quality and operations | QA programme Q0–Q9 except Q7 (`docs/qa/README.md`), Oracle Cloud deployment kit with backups and restore drill, release process                                                                              |

## Next

| #   | Work                                  | Notes                                                                                                                               |
| --- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Repository cleanup                    | done 2026-12-08 (PRs #86–#89 and this one; plan in git history)                                                                     |
| 2   | Several products in one repository    | Plan approved 2026-12-09 (`docs/architecture/multi-product-plan.md`, ADR 0012): phases M0–M8, about 28 PRs; M0 (ADR and docs) first |
| 3   | Go-live                               | Owner actions: Oracle VMs and DNS, staging secrets, providers (MSG91 DLT templates, Meta WhatsApp template, claim-file bucket)      |
| 4   | Performance tests (QA Q7)             | Waits for the staging VM                                                                                                            |
| 5   | Professional reviews before real data | Lawyer (DPDP Act, privacy notice), payroll adviser (statutory rules, TDS), tax adviser (GST rates), external penetration test       |
