# Phase 0a — verified defects

```text
Phase 0a. Fix the verified defects from 04-backlog/backlog.csv rows P0A-01 to P0A-15 (start with P0A-01..P0A-08, then the rest).
Evidence with file:line is in 02-review-reconciliation/claim-verification.csv (V-01..V-18). Re-confirm each one with a failing test before fixing.
Specific instructions:
- P0A-01/P0A-02: branch-scoped users (req.auth.branchIds !== null) must not see or act on payroll runs with branch_id NULL, or on runs of other branches,
  including items, payslip PDF/ZIP, export.csv and the statutory CSV. Ask me before changing org-wide visibility if anything is unclear (owner decision Q-3 default: deny).
- P0A-03: no month may have both an org-wide run and a branch run, and no employee may appear in two runs of the same month. Enforce in the service under an advisory
  lock and with a database guard in a new migration. Concurrency test required.
- P0A-04: do NOT change payroll maths on your own. Build golden-file tests from worked examples I will give you (from the payroll adviser). Only where a golden file fails,
  propose the fix and wait for approval.
- P0A-05/P0A-06: tokens and passwords must never appear in logs. Add a log-capture test.
- P0A-07..P0A-09: lock rows BEFORE reading state; use atomic UPDATE ... RETURNING for counters. Add parallel-request tests in apps/api/tests/integration/concurrency.test.js style.
- Add every new route behaviour to the route-authorization and isolation tests.
Deliver as small PRs (security, payroll, concurrency, web) rather than one large PR.
```
