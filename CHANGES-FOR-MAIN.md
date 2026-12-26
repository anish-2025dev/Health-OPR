# Changes made on the demo branches to bring to `main`

**This file is the complete porting plan** from the client demo to the product. Every commit on
`demo_for_oracle` that is not on `main` is listed here as **port**, **demo only** or **docs**
(appendix A), so nothing built for the demo is forgotten.

**Branch roles (owner, 2026-12-07):**

| Branch            | Role                                                                                                                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `main`            | The product. Not updated since 2026-11-24; it is brought up to date from this file through its own process (feature branch → `qa` → `main` → release tag → production deploy). |
| `qa`              | Staging: every change for `main` goes in by pull request first; CI deploys it to staging automatically.                                                                        |
| `demo_for_oracle` | **The client demo** (Oracle Cloud VM). All new demo work lands here: feature branch from `demo_for_oracle` → pull request into `demo_for_oracle`.                              |
| `demo2`           | **Frozen reference** (Render). The old client demo, kept as it is; no longer updated unless the owner asks. Everything on it is already on `demo_for_oracle`.                  |

**Never** merge `main` into a demo branch, or a demo branch into `main` (PR #32 did that by mistake
on 2026-11-23 and was reverted by PR #33). Product changes reach `main` only by cherry-picking the
commits listed here.

## Rebuilt from `qa` on 2026-12-13 (owner decision)

`demo_for_oracle` was rebuilt from `qa` (after M5–M8), with the demo-only parts put back; see
AGENTS.md rule 5. The table below this section is the history of the 2026-12-07 release and is kept
for reference. Product changes made during the rebuild, to bring to `qa` by cherry-pick:

| Change                                                                                                   | Files                                                    |
| -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| A sample leave never crosses 31 December (`leaveEnd`); the API refuses such a leave, so the seed failed. | `apps/api/scripts/seed-sample.js`, `sample-seed-more.js` |
| Past payroll runs are made for the branch, so branch-limited payroll managers see the history (M1b).     | `apps/api/scripts/seed-sample.js`                        |

## UI review fixes (2026-12-14), to bring to `qa` by cherry-pick

From the UI/UX review of the client demo (first batch, web only; no API or data change). Each is one
`demo2(port):` commit with its test.

| Change                                                                                                                                              | Files                                                                                              |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Charts on Insights: the screen-reader table no longer widens the page on phones; the bar chart has no invalid list items (axe).                     | `apps/web/src/features/role-analytics/shared.jsx`, `shared.test.jsx`                               |
| Bed tiles: the spoken name contains the visible words (WCAG 2.5.3).                                                                                 | `apps/web/src/features/ipd/BedBoard.jsx`                                                           |
| Employee sign-in: a mobile that belongs to a staff login goes to "Sign in with email" instead of a code that cannot work; hint on the mobile field. | `apps/web/src/features/auth/EmployeeLoginPage.jsx`, `attendance/Attendance.test.jsx`               |
| A doctor's "My queue" says where to write the note and links to Consultations.                                                                      | `apps/web/src/features/clinic/QueuePages.jsx`, `ClinicScreens.test.jsx`, `app/page-permissions.js` |
| Leave form: says when the last day is before the first day, and that the reason needs 3 characters.                                                 | `apps/web/src/features/leave/MyLeavePage.jsx`, `Leave.test.jsx`                                    |
| Cards: a table wider than the card can be scrolled by keyboard and says "Scroll sideways to see more columns."                                      | `apps/web/src/components/ui.jsx`, `Card.test.jsx`                                                  |

## End-to-end journey fixes (2026-12-14), to bring to `qa` by cherry-pick

| Change                                                                                                                                                                   | Files                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| Days between joining and the day an employee was added are "not recorded": unpaid, never absent (owner decision 2026-12-14); the sample seed dates records from joining. | `hr-attendance/service.js`, `hr-payroll/engine.js`, `attendance/format.js`, `scripts/seed-sample.js`, tests, `docs/PROJECT_CONTEXT.md` |
| A refused form shows the field's message instead of "Request validation failed".                                                                                         | `apps/web/src/lib/api-client.js`, `api-client.test.js`                                                                                 |
| HR can link a staff login to an employee (Staff login field on the employee page).                                                                                       | `features/employees/EmployeeFormPage.jsx`, `Employees.test.jsx`, `app/page-permissions.js`                                             |
| New-user form: 10-digit mobile accepted; branch choices follow the role (`branchScope` on `GET /users/roles`).                                                           | `features/users/UsersPage.jsx`, `users.routes.js`, tests, `docs/api.md`                                                                |
| Leave badges no longer run into the text; "1 item needs your decision".                                                                                                  | `LeaveAdminPage.jsx`, `ApprovalsPage.jsx`, `LeaveApprovers.test.jsx`                                                                   |
| Statutory checkboxes are named "PF for <name>".                                                                                                                          | `payroll/StatutoryPage.jsx`, `StatutoryScreens.test.jsx`                                                                               |
| The claim form says when loans or advances are not offered; the correction form says the reason needs 5 characters.                                                      | `claims/ClaimsPages.jsx`, `attendance/MyAttendancePage.jsx`, `Workforce.test.jsx`                                                      |
| New test files listed in their domain test runs.                                                                                                                         | `apps/web/package.json`                                                                                                                |

## Owner decisions on the open review items (2026-12-14), to bring to `qa` by cherry-pick

| Change                                                                                                                                        | Files                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Doctor login list puts Doctor-role users first; the weekly hours editor labels each field.                                                    | `clinic/DoctorsPage.jsx`, `ClinicScreens.test.jsx`                                                                              |
| A toast confirms saves that showed nothing: employee added, doctor hours and day off, leave type, platform product and review-module changes. | `EmployeeFormPage.jsx`, `DoctorsPage.jsx`, `LeaveAdminPage.jsx`, `platform/ProductsCard.jsx`, `platform/ModulesCard.jsx`, tests |
| Consultation note: asks before leaving with unsaved changes; always shows "Draft saved at <time>" or "Unsaved changes.".                      | `clinical/ConsultationNotePage.jsx`, `Clinical.test.jsx`                                                                        |
| Check-in over 2 hours before the shift: the employee confirms; HR sees "outside shift" (`earlyMinutes`, `outsideShift` on attendance days).   | `hr-attendance/calc.js`, `service.js`, `routes.js`, `attendance/*`, tests, `docs/api.md`, `docs/PROJECT_CONTEXT.md`             |
| Owner dashboard "Finish setting up" checklist; Branches warns about a branch without an attendance location.                                  | `analytics/SetupChecklist.jsx`, `OwnerDashboardPage.jsx`, `branches/BranchesPage.jsx`, tests                                    |

## End-to-end payroll and payout findings (2026-12-14), to bring to `qa` by cherry-pick

| Change                                                                                                                                                 | Files                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| Loan payouts confirm a recorded payment; the empty list says what is empty.                                                                            | `claims/LoanPages.jsx`, `Loans.test.jsx`                                                                  |
| Payroll setup is read-only for a branch payroll manager; the pay-rules hint no longer suggests a loan-recovery rule (it would deduct twice).           | `payroll/PayrollPages.jsx`, `PayrollScreens.test.jsx`                                                     |
| Payroll settings, components and rules confirm a save with a toast.                                                                                    | `payroll/PayrollPages.jsx`, `PayrollScreens.test.jsx`                                                     |
| The payslip breakdown lists days not recorded before the employee was added; the salaries list shows dates as dates.                                   | `payroll/PayrollPages.jsx`, `PayrollScreens.test.jsx`                                                     |
| Payroll approved before its period ends locks only the days before approval; later unpaid days are listed on the next run (owner decision 2026-12-14). | `hr-payroll/lock.js`, `hr-payroll/service.js`, `hr-attendance/routes.js`, `PayrollPages.jsx`, tests, docs |

## Clinic journey findings (2026-12-14), to bring to `qa` by cherry-pick

| Change                                                                                                        | Files                                                               |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Pharmacy confirms a dispensed prescription with a toast (the prescription leaves the "waiting" list at once). | `clinical/PrescriptionsToDispense.jsx`, `Clinical.test.jsx`         |
| The lab asks before releasing a result (a released result cannot be changed).                                 | `lab/LabOrderPage.jsx`, `Lab.test.jsx`                              |
| Admissions asks before discharging a patient.                                                                 | `ipd/AdmissionsPage.jsx`, `Admissions.test.jsx`                     |
| Patient privacy and the patient profile ask before authorizing a family link.                                 | `patients/PrivacyPage.jsx`, `PatientsPages.jsx`, `format.js`, tests |

## CI branch filter (2026-12-15, owner decision), to bring to `qa` by cherry-pick

| Change                                                                                                | Files                                                                         |
| ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| CI runs only for pull requests into `main`, `qa` and `demo_for_oracle`, not between working branches. | `.github/workflows/ci.yml`, `oracle-deployment.test.js`, `PROJECT_CONTEXT.md` |

## HTML feature-parity & safety hardening (2026-12-26), to bring to `qa` by cherry-pick

| Change                                                                                                                                                                                                                                                                                                                                                                    | Files                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Phase 0: `refuseDemoHospital` on `PUT /platform/organizations/:id/modules/:code`; `lib.sh` blocks demo/console/local flags in prod/staging; `storage` startup log; `uploadsAvailable` in `/me/claims/options`; fixed stale upload hint in `ClaimsPages.jsx`; removed dead `MSG91_SENDER_ID` & `WHATSAPP_PHONE_NUMBER_ID`.                                                 | `subscriptions/routes.js`, `deploy/oracle/scripts/lib.sh`, `server.js`, `hr-claims/routes.js`, `ClaimsPages.jsx`, `.env.example`, `deploy/oracle/.env.example`, `deploy/oracle/docker-compose.yml`, tests                                        |
| Phase 1 (demo-only): seeded Emergency ward (4 beds `E01`–`E04`) & ECG test (`other`); bumped `DEMO_SEED_VERSION`.                                                                                                                                                                                                                                                         | `apps/api/scripts/sample-seed-more.js`, `apps/api/src/demo/daily-reset.js`                                                                                                                                                                       |
| Phase 2 API: TPA & insurance claims (`insurance_payers`, `insurance_claims`, `insurance_claim_events`, idempotent bill settlement); billing `bank_transfer`/`insurance_tpa`, `/billing/summary`, `patient_deposits`, `bill_refunds`; e-Prescription PDF (`pdfkit`, signed only); nursing MAR (`medication_administrations`); pharmacy returns (`POST /pharmacy/returns`). | `migrations/20261226000043–45_opr_*.js`, `opr/modules/{insurance,billing,clinical,nursing,pharmacy}/*`, `opr/permissions.js`, `opr/routes.js`, `role-permissions.txt`, unit tests                                                                |
| Phase 2/3 Web & E2E: TPA & Insurance pages, MAR card on `NursingChartPage`, e-Rx PDF button, Billing KPI tiles, `PatientJourneyFlow`, IPD KPI tiles, Patient quick links, Hospital settings page, in-app `/roadmap` page, smoke E2E spec `e2e/tests/hms-parity.spec.js`.                                                                                                  | `apps/web/src/components/PatientJourneyFlow.jsx`, `apps/web/src/features/{insurance,settings,billing,nursing,clinical,clinic,patients,ipd}/*`, `opr/routes.jsx`, `opr/manifest.js`, `page-permissions.js`, `e2e/tests/hms-parity.spec.js`, tests |

## How to port (main's release process)

Follow `docs/operations/release-process.md` on `main`. **One feature branch per row of the master
table** (a round or an HMS phase), in the order of the table:

1. Branch from `main` and cherry-pick the row's commits with `-x` (so `main` records where each came
   from):

   ```bash
   git fetch origin
   git checkout -b port/<row> origin/main
   git cherry-pick -x <commit> <commit> ...
   ```

2. Resolve conflicts with the row's notes (section "Conflicts to expect on `main`"). Two rules
   always apply:
   - a **demo-only file** (`DEMO.md`, `render.yaml`, `apps/api/src/demo/*`, `scripts/seed-demo.js`,
     `demo-seed-more.js`, `demo-seed-hms.js`, `demo-check-pages.js`, `apps/web/src/lib/demo.js`,
     `DemoPanel.jsx`, `deploy/oracle/demo/*`, `exports/*`) keeps `main`'s version, or stays deleted
     where `main` deleted it;
   - **docs** (`README.md`, `docs/PROJECT_CONTEXT.md`, `docs/api.md`): write `main`'s text by hand
     from the demo's text; never paste the demo banners or demo addresses.
3. Run every check of `AGENTS.md` **and** `main`'s QA checks (they exist only on `main`):

   ```bash
   npm run lint && npm run format:check && npm test && npm run build
   npm run test:integration --workspace apps/api   # includes contract.test.js and migrations.test.js
   npm run qa:check-tests                          # every new test file listed in one test:* script
   npm run qa:db-tests                             # pgTAP: RLS forced, policies, money types
   ```

   and the browser tests (`e2e/`), which follow menus and labels that round 1 changes.

4. Open a pull request **into `qa`**. When CI is green, merge; CI deploys **staging**. Check the
   change on staging (fictional data only).
5. Open a pull request **`qa` → `main`**; the owner reviews and merges. Create the release tag
   `vYYYY.MM.DD` on that `main` commit and run **Deploy to production** (manual, by tag).
6. In a pull request into `demo_for_oracle`, set the row's status in the master table to
   **ported** with the `main` commit or PR number. (This file lives only on the demo branches.)

## Master table (complete; port in this order)

Status of every row on 2026-12-07: **not ported**. Commits are on `demo_for_oracle` (the same
hashes are on `demo2` for everything up to P8 and the six-week data).

| #   | Row (branch name)                                 | What                                                                                                                                                                                           | Commits (port)                                                                                                                                      | Migrations | Port?                             | Preconditions / notes                                                                                                                                                                                                                                                                                                                                                              | Status     |
| --- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| 1   | Security updates (`port/security-deps`)           | `cross-spawn` 7.1.2 (GHSA-ghv9-86vm-4v8m, critical), `minimatch` 11.0.10 (GHSA-3924-r96c-gp9w)                                                                                                 | 9ee547c, 4cf72ec (lockfile only)                                                                                                                    | —          | yes                               | Do not cherry-pick the lockfile: on `main` run `npm update cross-spawn minimatch` (or `npm audit fix`) and check `npm audit`                                                                                                                                                                                                                                                       | not ported |
| 2   | Round 1, 2026-11-24 (`port/round1-2026-11-24`)    | Test report fixes and owner requests: sections 1–5b below                                                                                                                                      | 9557b61 (web files only), 0cf21a9, 79ef54b, 57b871f, c7f6ff0 (not `seed-demo.js`), 7f44c44, ac22214 (e2e line only)                                 | —          | yes                               | Tell hospitals about the role changes (section 3). Remove the demo banner from `AppLayout.jsx`. Update `main`'s e2e and screen tests                                                                                                                                                                                                                                               | not ported |
| 2b  | WhatsApp retry job only when WhatsApp is on       | `api/v1/index.js`: the retry sweep is not started when `WHATSAPP_PROVIDER` is empty                                                                                                            | e74fe2a (only `apps/api/src/api/v1/index.js`)                                                                                                       | —          | optional (with row 2)             | Small and safe; the rest of the commit (render.yaml, DEMO.md) is demo only                                                                                                                                                                                                                                                                                                         | not ported |
| 3   | HMS docs and P1 (`port/hms-p1-profile`)           | HMS roadmap and the owner's prototype (P3–P8 commits edit the roadmap); employee **My profile**                                                                                                | dc14e93 (only the two `docs/` files and `.prettierignore`), fe0fbb8 (only `.gitleaks.toml`), 0a0a2f0                                                | —          | yes                               | Needs row 2 (`app/navigation.js`)                                                                                                                                                                                                                                                                                                                                                  | not ported |
| 4   | HMS P2 (`port/hms-p2-ipd`)                        | Encounters, wards, beds, admissions, transfer, discharge                                                                                                                                       | 5919542                                                                                                                                             | 33, 34     | yes                               | Rows 2–3 first                                                                                                                                                                                                                                                                                                                                                                     | not ported |
| 5   | HMS P3 (`port/hms-p3-billing`)                    | Patient billing and payments; GST rates as effective-dated data                                                                                                                                | 9448e74                                                                                                                                             | 35         | yes                               | Real GST rates are entered per hospital as data after a tax adviser confirms them (the demo's sample rates are not a source)                                                                                                                                                                                                                                                       | not ported |
| 6   | HMS P4 (`port/hms-p4-pharmacy`)                   | Pharmacy inventory, FEFO dispensing billed to the open bill; roles `pharmacist`, `lab_technician`                                                                                              | 9e58b79, 8c470fb                                                                                                                                    | 36         | yes                               | Row 5 first                                                                                                                                                                                                                                                                                                                                                                        | not ported |
| 7   | HMS P5 (`port/hms-p5-lab`)                        | Lab and radiology orders, results, release, billed to the open bill                                                                                                                            | 8bb076b                                                                                                                                             | 37         | yes                               | Row 5 first                                                                                                                                                                                                                                                                                                                                                                        | not ported |
| 8   | HMS P8 (`port/hms-p8-intelligence`)               | Hospital intelligence (read-only aggregates)                                                                                                                                                   | c1029ae                                                                                                                                             | —          | yes, **without** nursing/clinical | Until rows 9–10 are ported, drop the `nursing` and `clinical` sections from `SECTIONS` and their queries, cards and tests                                                                                                                                                                                                                                                          | not ported |
| 9   | HMS P6 (`port/hms-p6-nursing`)                    | Nursing station: vital signs, intake/output, notes for admitted patients                                                                                                                       | 1aafe2c                                                                                                                                             | 38         | **after review**                  | **Legal/DPDP review** of clinical data first (owner 2026-12-06). Renumber migration 38 (section "Migration numbering")                                                                                                                                                                                                                                                             | not ported |
| 10  | HMS P7 (`port/hms-p7-clinical`)                   | Consultations: signed notes, addenda, prescriptions, patient history                                                                                                                           | 8a3a0ca                                                                                                                                             | 39         | **after review**                  | **Legal/DPDP review and clinical sign-off** first. Renumber migration 39. Then put back P8's `nursing`/`clinical` sections (`port/hms-p8-clinical`)                                                                                                                                                                                                                                | not ported |
| 11  | Glass theme (`port/theme-glass`)                  | Owner's chosen look: Glacier light / Provence dark, Gloock + Schibsted Grotesk (self-hosted, OFL), glass panels, motion with reduced-motion support, shared chart/overlay components           | f5f0f74, 5e1226c, 7982774, 7dff16a                                                                                                                  | —          | yes                               | Owner design decision 2026-12-07 (design canvas board 13). Update `main`'s screen tests and e2e that assert old classes/colours; `main`'s CSP is `font-src 'self'` (fonts are bundled, so it stays)                                                                                                                                                                                | not ported |
| 12  | Role analytics dashboards (`port/role-analytics`) | One animated dashboard per role at **My analytics** (`/insights`), owner board with **Waiting for you** (no Undo), `GET /analytics/role/<view>`, `GET /analytics/role/hr`, `GET /me/analytics` | 7123da0 (WIP, superseded: port it only together with the next two), 3b3cae9, e83aebb; df9dfc0 is a merge of row 11's `7982774` (nothing of its own) | —          | yes, after row 11                 | **Needs row 11** (theme charts, overlays, motion). Clinic view sections need rows 4/5/7/8 (`ipd`, `billing`, `lab`, `intelligence.read`); pharmacy view row 6; lab view row 7; **nursing view needs row 9 and the doctor view's `notes` row 10 (both after review)**: until then drop the `nursing` view and the doctor `notes`/`labOrders` parts. Renumber nothing (no migration) | not ported |
| —   | Q5 race fixes                                     | Bookings and claims idempotency races                                                                                                                                                          | 671a4cb                                                                                                                                             | —          | no (already on `main`: 54ea7f3)   | —                                                                                                                                                                                                                                                                                                                                                                                  | on main    |
| —   | Demo only (never port)                            | Seed data, `DEMO.md`, Render, Oracle demo kit, shared-login protection, daily reset, codes on screen                                                                                           | see appendix A                                                                                                                                      | —          | **no**                            | —                                                                                                                                                                                                                                                                                                                                                                                  | —          |
| —   | Docs (never port)                                 | demo2 audit, phase rows, porting records, sign-in sheet                                                                                                                                        | see appendix A                                                                                                                                      | —          | no                                | —                                                                                                                                                                                                                                                                                                                                                                                  | —          |

## Conflicts to expect on `main`

Merge base `60e924b` (2026-11-23). Since then `main` gained the QA programme Q0–Q9, the staging and
release process, Oracle-only deployment (Render files and `DEMO.md` deleted) and dependency updates
(`git diff --stat 60e924b origin/main`: 186 files). Files that **both** sides changed, per row:

| Row            | Files `main` also changed (since `60e924b`)                                                                                                                                                                          | What to do                                                                                                                                                                                                                                                          |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1              | `package-lock.json` (518 lines: dependabot and npm updates)                                                                                                                                                          | Regenerate on `main` (row 1 notes)                                                                                                                                                                                                                                  |
| 2 (§1)         | `apps/web/src/app/Root.jsx` (`EnvironmentBanner`, 50249d0), `apps/web/src/lib/api-client.js` (a0eecf2)                                                                                                               | Keep both: `EnvironmentBanner` and `ServiceStatus`; the retry logic around `main`'s two-line change. `LoginPage.jsx` / `EmployeeLoginPage.jsx` carry demo hunks (`DEMO_MODE`, `@/lib/demo`) in the context: keep `main`'s, add only the "session ended" notice      |
| 2 (§2)         | none, but `patient-accounts/index.js` has demo hunks (`DEMO_NUMBER`) that `main` reverted                                                                                                                            | Take only the "no hospital product" check                                                                                                                                                                                                                           |
| 2 (§3)         | `apps/api/src/modules/hr-claims/service.js` (Q5 fix 54ea7f3)                                                                                                                                                         | Keep `main`'s Q5 lines; add the owner-approval limit                                                                                                                                                                                                                |
| 2 (§4)         | none in the commit's files, but `AppLayout.jsx` imports `@/lib/demo` (absent on `main`); `main`'s screen tests (`src/test/RecordedScreens.test.jsx` + fixtures, `*Screens.test.jsx`) and e2e specs walk the old menu | Remove the `DEMO_MODE` banner; update those tests to the grouped menu and the new page guards                                                                                                                                                                       |
| 2 (§5)         | `apps/api/scripts/seed-demo.js`; `e2e/tests/journeys.spec.js` was **deleted** on `main`                                                                                                                              | Keep `main`'s seed. The whole-rupee change (B19) breaks `main`'s `e2e/tests/loans.spec.js` (`'₹5,000.00 a month from salary'` → `'₹5,000 a month from salary'`). If the owner dashboard response changed shape, update `docs/openapi/healthos.yaml` (contract test) |
| 2 (§5b)        | `.gitleaks.toml` already allows `admin:admin` on `main`                                                                                                                                                              | Do **not** port `.gitleaksignore`                                                                                                                                                                                                                                   |
| 3              | `.prettierignore`, `.gitleaks.toml`, `docs/PROJECT_CONTEXT.md`, `docs/api.md`                                                                                                                                        | Add the lines by hand                                                                                                                                                                                                                                               |
| 4–10           | `apps/api/package.json`, `apps/web/package.json` (the `test:mgt`/`test:ops`/`test:platform` lists changed on `main`), `README.md`, `docs/PROJECT_CONTEXT.md`, `docs/api.md`                                          | Add each new test file to exactly one list (`npm run qa:check-tests`); docs by hand. Optional: document the new endpoints in `docs/openapi/healthos.yaml`; every documented operation must then be exercised with a 2xx in `contract.test.js`                       |
| 8 without 9–10 | the P8 commit edits files after P6/P7 (`permissions.js`, `navigation.js`, `access.js`, `App.jsx`, `OpsApp.jsx`, `product-boundaries.test.js`, `route-authorization.test.js`)                                         | Expect conflicts in these lines; keep only the P8 parts                                                                                                                                                                                                             |
| all            | `.semgrep/healthos.yml`, `apps/api/tests/static-security.test.js`, `apps/api/tests/db/*.sql`, `apps/api/tests/integration/migrations.test.js` (new on `main`)                                                        | New code must pass them: Semgrep rules, pgTAP schema checks, and every migration's `down` must roll back to an empty schema with no functions left                                                                                                                  |

## Migration numbering

- `main`'s last migration is `20261122000032_product_brand_names.js`; it has **no** migration after
  the merge base (also none on `qa`). The demo adds `20261206000033` … `20261206000039`. No
  timestamp collides and the order is the same, so rows 4–7 can keep their file names.
- **Rows 9 and 10 (migrations 38, 39) wait for a review.** If `main` gets any newer migration in the
  meantime (for example from a later feature), rename `…038_nursing_observations.js` and
  `…039_clinical_notes.js` to the next free timestamps on `main` when they are ported, so they run
  after everything already applied in production. Migration 39 depends on 33 (encounters) and 36
  (`pharmacy_dispenses`), not on 38; 38 depends on 34 (`ipd_admissions`). The demo databases are
  rebuilt every night, so a rename on `main` needs no change on the demo branches.
- Before each pull request run `main`'s `apps/api/tests/integration/migrations.test.js` (apply all,
  roll all back, apply again) and `npm run qa:db-tests`: they do not exist on the demo branches, so
  migrations 33–39 have not been checked by them yet.

## Keeping this file complete

**Every pull request into `demo_for_oracle` adds its rows here in the same pull request:** a
`demo2(port):` commit gets a master-table row (or extends one) with its commit, migrations, tests and
preconditions; a `demo2(demo-only):` commit gets its line in appendix A. Product changes and
demo-only changes never share a commit. To check that nothing is missing:

```bash
git log --reverse --no-merges --format='%h %ad %s' --date=short origin/main..origin/demo_for_oracle
```

Every hash it prints must appear in appendix A (a commit that adds its own line cannot know its
hash: it is listed by its subject).

# Round 1: 2026-11-24

This round fixed the owner's test report (`Suntek_Test_Report.xlsx`, 24 Nov) and the owner's
requests of the same day. It was built and tested on `demo2` (Render + Neon, fictional data).
**`main` goes to Oracle Cloud**, so every change below is listed as **port to main** or
**demo only (do not port)**.

No database migration was needed: permissions are defined in code
(`apps/api/src/modules/staff-access/permissions.js`), and everything else is code and seed data.

## How to bring it over (master-table row 2)

Branch from `main` and cherry-pick, then follow "How to port" at the top:

```bash
git checkout -b port/round1-2026-11-24 origin/main
git cherry-pick -x 0cf21a9 79ef54b 57b871f c7f6ff0 7f44c44
```

Then bring the **product parts** of `9557b61` by hand (section 1: only the web files), the e2e line
of `ac22214` into `main`'s `e2e/tests/loans.spec.js` (section 5b) and, optionally, the WhatsApp
retry-job guard of `e74fe2a` (`apps/api/src/api/v1/index.js` only; master-table row 2b). Skip
`14a961f` (demo seed). Where a cherry-pick touches a demo-only file (`apps/api/scripts/seed-demo.js`,
`demo-seed-more.js`, `demo-check-pages.js`, `DEMO.md`), keep `main`'s version of that file.

## 1. Sessions never end because the server is waking up (report B03): port the web part

**Problem.** A token refresh that failed with a network error, 502, 503 or 504 (server waking up,
deploy in progress, maintenance) signed the user out.

**Fix (port to main):**

- `apps/web/src/lib/api-client.js`: temporary failures retry with back-off for about 2 minutes;
  only a real rejection (401/403/400) ends the session. Reads that get `503 DEMO_REFRESHING` wait
  and retry (harmless on main: main never sends that code).
- `apps/web/src/components/ServiceStatus.jsx` (one app-wide notice while waiting),
  `apps/web/src/app/Root.jsx` (mounts it).
- `apps/web/src/lib/session-ended.js`, `features/auth/auth-context.jsx`, `LoginPage.jsx`,
  `EmployeeLoginPage.jsx`: when a session ends without the user signing out, the sign-in page
  says so. (The demo wording mentions the nightly reset; main shows "Your session ended".)

**Demo only (do not port):** `apps/api/src/demo/daily-reset.js` now runs the reseed as one child
process with a 200 MB heap cap. On the 512 MB free plan the old two-process reseed could run out
of memory, restart the service and start the reset again (B02 "keeps refreshing", B07).

## 2. Products a hospital doesn't use do not exist for it: port

Owner decision: **not purchased** and **cancelled ("we don't use it")** = invisible;
**suspended / expired / grace period** = visible but view only; **active / trial** = full use.

- `apps/api/src/modules/subscriptions/access.js`: `visible` is false for `none` and `cancelled`
  (`INVISIBLE_STATUSES`).
- `apps/api/src/modules/subscriptions/gate.js`: an invisible product leaves its router
  (`next('router')`), so **every route of it answers 404, reads included**, while shared routes
  (`/branches`, `/auth/me`, …) keep working. Read-only behaviour for suspended is unchanged.
- `apps/api/src/modules/patient-accounts/index.js`: the patient website does not find a hospital
  that has no hospital product (same message as a wrong code).
- `apps/web/src/app/App.jsx` (`RequirePermission`): opening a hidden product's page goes home,
  with no "no access" hint.
- `apps/web/src/platform/ProductsCard.jsx`: each status says what users will see
  ("Not purchased (hidden)", "Suspended (view only)", …).
- Tests: `apps/api/tests/integration/entitlement-gate.test.js`.

New products later (transport, …): add the product row, then give each menu item its `product`
in `apps/web/src/app/navigation.js` and gate its API router with `withProductGate`.

## 3. Tighter roles: port

Owner decisions: admin = everything except owner-only powers; clinic manager = clinic only;
the owner approves loans above HR's limit.

- `permissions.js`: new owner-only permissions `owner.dashboard` and `agreements.manage`;
  `payroll.approve` is owner-only. `organization_admin` = all except those three.
  `OWNER_ONLY_ROLES` now also holds `organization_admin` (an admin cannot create admins).
  Clinic manager loses `employees.read`, `attendance.read`, `leave.read`, `tasks.*`,
  `shift_requests.*` (keeps `users.read` to link a doctor to a login).
- `users.routes.js`: an admin can no longer disable or reset the password of another admin
  (protects against a peer account takeover).
- `analytics/index.js` (owner dashboard needs `owner.dashboard`),
  `agreements/routes.js` (list needs `agreements.manage`).
- Loans and advances (report B09): `hr-claims/service.js`, `hr-claims/loans.js`: HR approves up
  to its limit; the owner approves any amount. Web `features/claims/ClaimsPages.jsx`
  ("Needs owner approval" badge, owner can decide), `LoanPages.jsx` (wording).
- Also checked, no change needed: every staff route has a permission check or a scoped query
  (team leaders and managers see only their own team; nobody decides their own request).
- Tests: `tests/security-and-vulnerability.test.js`, `tests/integration/loans-finance.test.js`,
  `tests/integration/agreements.test.js`.

**Tell the hospitals on main:** existing admins lose the owner dashboard, payroll approval and
agreements; clinic managers lose HR pages. Make sure each hospital has an owner account.

## 4. Grouped menu, phone layout, check-in button, "Waiting for me": port

- `apps/web/src/app/navigation.js` (new): the whole menu in one place, in groups (Overview,
  Clinic, My work, Staff, Money, Settings), each page once, each role only what it uses, each
  product only when used. Also `homePath()` (first page per role) and `approvalSources()`.
- `apps/web/src/app/AppLayout.jsx` (rewritten): collapsible groups, a Menu button and slide-in
  menu on phones, a short header (account menu with theme, password, sign out), breadcrumbs and
  a Back button on inner pages (B11). The technical status card is gone (B04).
- `features/approvals/*` (new) + route `/approvals`: everything waiting for this person's
  decision, with counts (M04).
- `features/attendance/CheckInButton.jsx` (new) + `geo.js`: Check in / Check out in the header
  on every page for every employee: location check, then the code. **On main the code arrives
  by SMS**; the demo shows it in the window only because `SMS_DEMO_CODES` is on there.
- `components/ui.jsx` (`Card`): wide tables scroll inside the card; no page is wider than a
  phone (checked for every role at 390 px).
- `features/dashboard/DashboardPage.jsx`: short welcome with sections, only for roles without a
  main page.
- Page guards: `/users` needs `users.manage`, `/branches` `branches.manage`, `/owner`
  `owner.dashboard`, `/agreements` `agreements.manage` (also in `mgt/MgtApp.jsx`,
  `mgt/MgtLayout.jsx`).
- Tests: `apps/web/src/app/navigation.test.js` and updated web tests.

## 5. Report data and date fixes: port

| Report        | Fix                                                                                                                                                 | Files                                                                                                       |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Owner request | Tasks: start date and deadline not before today; deadline not before start (API + date pickers). Editing keeps an already-stored past date.         | `tasks/calc.js` (`taskDateError`), `tasks/routes.js`, `features/tasks/TasksPages.jsx`                       |
| B08           | "Today" in the organization's time zone (IST), not UTC, for tasks and the owner dashboard; the web uses the local date                              | `tasks/routes.js`, `analytics/index.js`, `features/tasks/format.js`                                         |
| B05           | New employee filter `working` = active + on notice, used by the Employees list, task assignment, messages and the employee form                     | `hr-employees/index.js`, `EmployeesPage.jsx`, `TasksPages.jsx`, `MessagesPages.jsx`, `EmployeeFormPage.jsx` |
| B06           | Owner dashboard uses the Tasks page's own calculation (`summarizeTasks`) and the six-month table's "days worked"                                    | `analytics/index.js`                                                                                        |
| B15           | In review and Cancelled shown apart; cancelled no longer "open"                                                                                     | `analytics/index.js`, `OwnerDashboardPage.jsx`, `TasksPages.jsx`                                            |
| B16           | Leave shows "Cancelled by employee", so the parts add up                                                                                            | same                                                                                                        |
| B12           | Instalment hint shows the last instalment that takes the remaining paise                                                                            | `ClaimsPages.jsx`                                                                                           |
| B13, B19      | Tiles size to their content; whole rupees when there are no paise (₹80,000)                                                                         | `OwnerDashboardPage.jsx`, `features/payroll/format.js`                                                      |
| B14, B20      | Plain labels: "Overtime starts after a full day plus (minutes)" with the result in hours; "Ignore a repeat tap within (seconds)"                    | `AdminAttendancePages.jsx`                                                                                  |
| B18           | PT state is a choice of the states that have a professional-tax rule (no invented list); a visible Save button                                      | `features/payroll/StatutoryPage.jsx`                                                                        |
| M02, M05      | Owner dashboard "Clinic" section: today's patients from the live queue, the month's totals and doctor-wise numbers (only with the hospital product) | `OwnerDashboardPage.jsx`                                                                                    |
| M10           | "Print / save as PDF" on the owner dashboard, with print styles                                                                                     | `OwnerDashboardPage.jsx`, `styles/index.css`                                                                |
| "Payroll ₹0"  | The owner dashboard shows a calculated run waiting for approval, separately from approved pay                                                       | `analytics/index.js`, `OwnerDashboardPage.jsx`                                                              |

Tests: `tests/task-calc.test.js`, `tests/integration/tasks.test.js`,
`tests/integration/task-review.test.js` (overdue tasks are now made by aging the deadline in the
database: the API rightly refuses past dates), `lib/money.test.js`.

## 5b. CI fixes found after pushing: port

- `e2e/tests/journeys.spec.js`: expects "₹5,000 a month" (whole rupees, B19). **On `main` this file
  was deleted** (QA Q1 split it into `e2e/tests/*.spec.js`): make the same change in `main`'s
  `e2e/tests/loans.spec.js` (`'₹5,000.00 a month from salary'` → `'₹5,000 a month from salary'`)
  with section 5.
- **Secret scan (gitleaks)** flagged `curl -u admin:admin` in `scripts/qa/sonar.sh` (SonarQube's
  documented default login on a throwaway localhost server inside CI; not a real credential). The
  demo branches ignore that one fingerprint in `.gitleaksignore`. **Nothing to port:** `main`'s
  `.gitleaks.toml` already allows `admin:admin` (checked 2026-12-07).

## 6. Demo data: demo only (do not port)

`apps/api/src/demo/daily-reset.js` has a `DEMO_SEED_VERSION`: when it changes, the next start
(deploy) reloads the demo instead of keeping the old data until 03:00 IST. Raise it with every
seed change on `demo_for_oracle`.

`apps/api/scripts/seed-demo.js` and `demo-seed-more.js`: six months of attendance with approved
payroll, a busy morning (people checked in today), varied reasons, Christmas and a hospital
holiday this month, overtime threshold fixed (it was 17 hours), tasks aged after creation.

## Report items with no code change

- **B01** ("Change your gender" task): not in the seed data; a visitor typed it on the live demo.
  It disappears at the next nightly reset.
- **B10** (links "point to the API address"): not a bug. The demo is one Render service named
  `healthos-demo2-api` that serves the website too, so the address contains "api"; opening a link
  in a new tab works. On main the website has its own address.
- **B17** (payroll pages slow): every payroll call answers in under 20 ms on a normal database.
  On the demo the delay is the free hosting waking up (Render free plan, Neon free compute
  pausing after a few idle minutes). Not an issue on the Oracle deployment.

## Not done in this round (owner decision: a later phase)

Billing and GST receipts, clinic revenue on the owner dashboard (M01, M03), WhatsApp/email daily
summary (M06), appointment reminders (M07), pharmacy stock (M08), lab reports (M09).

# Round 2: 2026-12-03 (demo only, nothing to port)

## 7. No "demo" wording anywhere in the demo

All of it is demo-only and must **not** be ported:

- Seed data (`scripts/seed-demo.js`, `demo-seed-more.js`): fictional surnames instead of "Demo",
  Sunrise Hospital, hospital code `sunrise`, logins `@sunrise.test`.
- `render.yaml`, `apps/web/src/lib/demo.js`, `apps/api/src/config/env.js`: hospital code `sunrise`;
  an old `demo2` value is read as `sunrise`.
- `apps/api/src/demo/daily-reset.js`: completion record `seed.completed`; the reset reloads a
  hospital the seed made under an earlier code. `scripts/bootstrap.js` leaves seeding to the reset.
- Demo-only screens (`DemoPanel.jsx`, `DemoCode.jsx`, `ServiceStatus.jsx`, the banner in
  `AppLayout.jsx`) and the demo code messages say "sample data" / "Quick sign-in".

**Check when porting round 1:** `ServiceStatus.jsx`, `LoginPage.jsx`, `EmployeeLoginPage.jsx` and
`CheckInButton.jsx` are ported in round 1 and their demo wording changed in round 2. On `main` keep
the product wording (for example "Your session ended").

# Round 3: 2026-12 HMS integration (P0–P8 built on `demo2`, 2026-12-06)

## 8. Hospital modules and employee profile

Source: `docs/roadmap/hms-integration-roadmap.md` (owner, 2026-12-06), from the prototype
`docs/reference/healthos-integrated-v2.1.html`. Built one phase at a time, each with its plan
approved first (`AGENTS.md`). Master-table rows 3–10 at the top give the porting order.

| Phase | Content                                                                                                                                                                                                                                    | Migration | Port to `main`                                                                                                                    | Commits                                  |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| P0    | Q5 race fixes from `main` (bookings, claims) · `minimatch` advisory · shared-login guard · demo deploy rehearsal (CI)                                                                                                                      | —         | Q5: already on main · advisory: yes · guard, rehearsal: no                                                                        | 671a4cb, 4cf72ec, 80cff13, 79788d9, docs |
| P1    | Employee **My profile** (`GET /me/profile`, view + inline change request)                                                                                                                                                                  | —         | yes                                                                                                                               | 0a0a2f0, docs                            |
| P2    | Encounters, wards, beds, **admissions and discharge**                                                                                                                                                                                      | 33, 34    | yes                                                                                                                               | 5919542, docs                            |
| P3    | **Billing and payments** (bills, line items, payments; GST rates as effective-dated data, owner 2026-12-06)                                                                                                                                | 35        | yes                                                                                                                               | 9448e74, docs                            |
| P4    | **Pharmacy and stock** (items, batches, movements, low stock, expiry; FEFO dispense billed to the open bill; roles pharmacist, lab_technician)                                                                                             | 36        | yes                                                                                                                               | 9e58b79, 8c470fb, docs                   |
| P5    | **Lab and radiology** (test catalogue, orders billed to the open bill, sample, results with abnormal flags, release; released results immutable; no report files)                                                                          | 37        | yes                                                                                                                               | 8bb076b, docs                            |
| P6    | **Nursing station** (vital signs, intake/output and notes for admitted patients; append-only with corrections; alert ranges as per-organization data, no thresholds or score in code)                                                      | 38        | **port only after legal/DPDP review** (clinical data; built on demo2 with fictional data, owner 2026-12-06)                       | 1aafe2c, docs                            |
| P7    | **Clinical consultations** (doctor's worklist, consultation notes draft → signed and immutable, addenda, prescriptions dispensed through P4, patient history filtered by permission; no diagnosis or dose rules in code)                   | 39        | **port only after legal/DPDP review and clinical sign-off** (clinical data; built on demo2 with fictional data, owner 2026-12-06) | 8a3a0ca, docs                            |
| P8    | **Hospital intelligence** (`GET /analytics/intelligence`, page `/intelligence`, cards on the owner dashboard and "Clinic today"; read-only aggregates; permission `intelligence.read`, each section also needs its module read permission) | —         | yes (its `nursing` and `clinical` sections only together with P6/P7; drop them from `SECTIONS` otherwise)                         | c1029ae, docs                            |
| each  | Demo records for the phase, `DEMO_MINIMUMS`, `DEMO_SEED_VERSION`, `DEMO.md`                                                                                                                                                                | —         | **no** (demo only)                                                                                                                |                                          |

Migration numbers: see "Migration numbering" at the top of this file (rows 9 and 10 may need new
timestamps when they are ported).

**Port checklist for every phase:** follow "How to port" at the top: cherry-pick its `demo2(port):`
commits onto a branch from `main`; run every check in `AGENTS.md` and `main`'s QA checks; write the
phase's lines in `docs/PROJECT_CONTEXT.md`, `docs/api.md` and `README.md` by hand; pull request into
`qa`, check on staging, then `qa` → `main`, release tag and production deploy.

# Branch `demo_for_oracle` (2026-12-07): demo only, never ported

`demo_for_oracle` = everything on `demo2` + the files that run the client demo on one Oracle Cloud
VM: `deploy/oracle/demo/` (compose, Caddyfile, api.Dockerfile, `.env.example`, scripts),
`docs/deployment/demo-for-oracle.md`, CI job `demo-oracle` and the branch in CI's push filter, a
blueprint test, and `.gitignore`/`.dockerignore` lines. **None of it goes to `main`.** The only shared
file touched is `deploy/oracle/scripts/make-db-certs.sh`: an optional folder argument, default
unchanged; not needed on `main`.

**Since 2026-12-07 (owner) `demo_for_oracle` is the client demo** and all new demo work lands here
directly (feature branch from `demo_for_oracle` → pull request into `demo_for_oracle`). `demo2` is a
frozen reference on Render and is not updated unless the owner asks; nothing flows from
`demo_for_oracle` into `demo2`.

# Appendix A: every commit on `demo_for_oracle` not on `main` (audit 2026-12-07)

Output of
`git log --reverse --no-merges --format='%h %ad %s' --date=short origin/main..origin/demo_for_oracle`
(59 commits at `26d9f4c`), each classified. **Port** = master-table row; **demo** = never ported;
**docs** = demo records, never ported unless a row says so; **on main** = nothing to do.

| Commit  | Date       | Subject (short)                                                              | Class                      | Row / note                                                                                              |
| ------- | ---------- | ---------------------------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------- |
| cccf43d | 2026-11-23 | fix the platform-console 401 (seed failed on Fridays)                        | demo                       | seed, daily reset, `DemoPanel.jsx`                                                                      |
| f2e033a | 2026-11-23 | seed every demo scenario, per-module minimums, CI check                      | demo                       | `demo-seed-more.js`, CI `demo-seed`, test helper `shift-clock.mjs` (used only by that job)              |
| 66de5d7 | 2026-11-23 | every page of every role has demo data, checked automatically                | demo                       | `demo-check-pages.js`                                                                                   |
| a083359 | 2026-11-23 | Update render.yaml                                                           | demo                       | Render                                                                                                  |
| fe988d6 | 2026-11-23 | Update render.yaml                                                           | demo                       | Render                                                                                                  |
| c05de97 | 2026-11-23 | one Render service serves the API and both websites                          | demo                       | `demo/websites.js`, `DEMO_SERVE_WEB`, `patientSiteUrl` in `lib/demo.js` (main has no `lib/demo.js`)     |
| e7763c7 | 2026-11-23 | pause background jobs while the nightly reset rebuilds the database          | demo                       | `core/jobs.js` pause is used only by the reset                                                          |
| e74fe2a | 2026-11-23 | switch WhatsApp off                                                          | demo + **port (optional)** | row 2b: only the retry-job guard in `api/v1/index.js`; render.yaml/DEMO.md are demo                     |
| eafa316 | 2026-11-23 | open the port before the demo reseed so Render does not cancel the deploy    | demo                       | `server.js` + reset (Render start-up)                                                                   |
| de2f1d2 | 2026-11-23 | 3+ leave requests, an advance and a loan per employee; new DEMO.md           | demo                       | seed                                                                                                    |
| 9557b61 | 2026-11-24 | the nightly reset no longer loops or signs people out                        | **port** (web) + demo      | row 2, §1                                                                                               |
| 0cf21a9 | 2026-11-24 | a product never bought or cancelled does not exist                           | **port**                   | row 2, §2                                                                                               |
| 79ef54b | 2026-11-24 | tighter roles; the owner approves loans above HR's limit                     | **port**                   | row 2, §3                                                                                               |
| 57b871f | 2026-11-24 | grouped menu, phone layout, one-tap check-in, 'Waiting for me'               | **port**                   | row 2, §4                                                                                               |
| c7f6ff0 | 2026-11-24 | fix the data and date issues from the test report                            | **port** (not the seed)    | row 2, §5                                                                                               |
| 14a961f | 2026-11-24 | richer demo data (six months, a busy morning, varied requests)               | demo                       | seed                                                                                                    |
| 7f44c44 | 2026-11-24 | owner dashboard shows payroll waiting for approval                           | **port**                   | row 2, §5                                                                                               |
| a001bc9 | 2026-11-24 | two owners and two admins; DEMO.md, PROJECT_CONTEXT, CHANGES-FOR-MAIN        | demo + docs                | seed and records                                                                                        |
| b49fcdf | 2026-11-24 | reload the demo on deploy when the seed version changes                      | demo                       | `DEMO_SEED_VERSION`                                                                                     |
| ac22214 | 2026-11-24 | CI green again: e2e whole rupees; gitleaks false positive                    | **port** (e2e line only)   | row 2, §5b (`.gitleaksignore` not needed on main)                                                       |
| 2956033 | 2026-12-03 | remove the word Demo from seeded names and records                           | demo                       | §7                                                                                                      |
| d1b9f05 | 2026-12-03 | hospital code sunrise, logins @sunrise.test                                  | demo                       | §7                                                                                                      |
| 68808df | 2026-12-03 | no 'demo' in any text the app shows                                          | demo                       | §7 (demo-code wording only; check §7 note when porting row 2)                                           |
| 9ee547c | 2026-12-03 | update cross-spawn to 7.1.2 (GHSA-ghv9-86vm-4v8m)                            | **port**                   | row 1 (**added 2026-12-07**: `main` still has 7.0.6)                                                    |
| 46b6bb9 | 2026-12-03 | DEMO.md: drop the note about the old hospital code                           | demo                       | —                                                                                                       |
| 6ee45a8 | 2026-12-03 | read an old demo2 hospital code as sunrise                                   | demo                       | `config/env.js` `DEMO_*`, `lib/demo.js`                                                                 |
| c812ec3 | 2026-12-03 | sign-in sheet (exports/sunrise-logins.xlsx)                                  | demo                       | —                                                                                                       |
| 4bc7dd6 | 2026-12-06 | audit of the branch before new features                                      | docs                       | `docs/audit/DEMO2_AUDIT_2026-12-06.md`, demo record                                                     |
| dc14e93 | 2026-12-06 | HMS integration roadmap, prototype and porting record                        | docs, **port with row 3**  | roadmap, prototype, `.prettierignore` lines (P3–P8 commits edit the roadmap)                            |
| 671a4cb | 2026-12-06 | bring main's Q5 idempotency race fixes (54ea7f3)                             | on main                    | —                                                                                                       |
| 4cf72ec | 2026-12-06 | update minimatch (GHSA-3924-r96c-gp9w)                                       | **port**                   | row 1 (`main` still has 11.0.9)                                                                         |
| 80cff13 | 2026-12-06 | protect the shared demo logins while the nightly reset is on                 | demo                       | `demo/protection.js` and its hooks in `users.routes.js`, `auth.service.js`, `platform`, `subscriptions` |
| 79788d9 | 2026-12-06 | CI job that rehearses the Render demo deploy                                 | demo                       | CI                                                                                                      |
| 913b1a9 | 2026-12-06 | P0 docs: hospital code, HMS decisions, no merging main                       | docs                       | —                                                                                                       |
| fe0fbb8 | 2026-12-06 | CI fixes: keep .env until compose is done; prototype storage key in gitleaks | demo, **port with row 3**  | only the `.gitleaks.toml` line for the prototype                                                        |
| 0a0a2f0 | 2026-12-06 | employee My profile                                                          | **port**                   | row 3                                                                                                   |
| cc039bf | 2026-12-06 | P1 check that every employee login reads /me/profile                         | demo                       | —                                                                                                       |
| e5d2805 | 2026-12-06 | P1 porting record                                                            | docs                       | —                                                                                                       |
| 5919542 | 2026-12-06 | HMS P2 encounters, wards, beds, admissions                                   | **port**                   | row 4                                                                                                   |
| c8c8da1 | 2026-12-06 | P2 demo wards, beds and admissions                                           | demo                       | —                                                                                                       |
| 9448e74 | 2026-12-06 | HMS P3 patient billing and payments                                          | **port**                   | row 5                                                                                                   |
| 8e54fba | 2026-12-06 | P3 demo tax rules, bills and payments                                        | demo                       | —                                                                                                       |
| 9e58b79 | 2026-12-06 | HMS P4 pharmacy inventory and FEFO dispensing                                | **port**                   | row 6                                                                                                   |
| efed25b | 2026-12-06 | P4 demo medicines, batches and dispenses; pharmacist logins                  | demo                       | —                                                                                                       |
| 8c470fb | 2026-12-06 | P4 pharmacy queries write the branch-local date inline                       | **port**                   | row 6                                                                                                   |
| 8bb076b | 2026-12-06 | HMS P5 lab and radiology                                                     | **port**                   | row 7                                                                                                   |
| 5dc07a1 | 2026-12-06 | P5 demo lab tests, orders and results                                        | demo                       | —                                                                                                       |
| 1aafe2c | 2026-12-06 | HMS P6 nursing station                                                       | **port after review**      | row 9                                                                                                   |
| 2a8636c | 2026-12-06 | P6 demo alert ranges and nursing readings                                    | demo                       | —                                                                                                       |
| 8a3a0ca | 2026-12-06 | HMS P7 clinical consultations                                                | **port after review**      | row 10                                                                                                  |
| 43c526a | 2026-12-06 | P7 demo consultation notes, prescriptions and a dispense                     | demo                       | —                                                                                                       |
| c1029ae | 2026-12-06 | HMS P8 hospital intelligence                                                 | **port**                   | row 8                                                                                                   |
| e9bcfa5 | 2026-12-06 | P8 intelligence page checks                                                  | demo                       | —                                                                                                       |
| acd3203 | 2026-12-06 | WIP demo_for_oracle: Oracle VM demo stack                                    | demo                       | Oracle demo kit                                                                                         |
| 0a67c27 | 2026-12-07 | six weeks of HMS demo history                                                | demo                       | `demo-seed-hms.js`                                                                                      |
| 749cc9c | 2026-12-07 | DEMO.md hospital history and HMS pages; sign-in sheet                        | demo                       | —                                                                                                       |
| 3fd5eeb | 2026-12-07 | sign-in sheet names the data PR (#79)                                        | demo                       | —                                                                                                       |
| 5770662 | 2026-12-07 | demo_for_oracle in README, DEMO.md, PROJECT_CONTEXT, CHANGES-FOR-MAIN        | docs                       | —                                                                                                       |
| 26d9f4c | 2026-12-07 | Oracle VM demo stack complete and verified                                   | demo                       | Oracle demo kit                                                                                         |
| 6527392 | 2026-12-07 | porting plan audit, branch roles: demo_for_oracle is the client demo         | docs                       | this file, branch-role docs                                                                             |
| f5f0f74 | 2026-12-07 | glass theme across the web app                                               | **port**                   | row 11                                                                                                  |
| 5e1226c | 2026-12-07 | README and PROJECT_CONTEXT describe the glass theme                          | **port** (docs)            | row 11                                                                                                  |
| 31dd2fa | 2026-12-07 | porting plan row 11 for the glass theme                                      | docs                       | this file                                                                                               |
| 7982774 | 2026-12-07 | count-up frames formatted without toFixed (money-safety scan)                | **port**                   | row 11                                                                                                  |
| 7dff16a | 2026-12-07 | Drawer and Toast keep the latest onClose in a ref                            | **port**                   | row 11                                                                                                  |
| 7123da0 | 2026-12-07 | WIP role analytics dashboards (superseded by 3b3cae9 and e83aebb)            | **port**                   | row 12                                                                                                  |
| df9dfc0 | 2026-12-07 | merge of the theme scan fix (7982774) into role analytics                    | merge                      | row 11 (`7982774`)                                                                                      |
| 3b3cae9 | 2026-12-07 | role analytics polish from the screenshot review                             | **port**                   | row 12                                                                                                  |
| e83aebb | 2026-12-07 | API docs and PROJECT_CONTEXT for the role analytics dashboards               | **port** (docs)            | row 12                                                                                                  |
| 0a34ffb | 2026-12-07 | role dashboards in the demo: spread morning queue, page checks, DEMO.md      | demo                       | `seed-demo.js`, `demo-check-pages.js`, `DEMO_SEED_VERSION`                                              |
| 97e0dae | 2026-12-07 | porting plan row 12 for the role analytics dashboards                        | docs                       | this file                                                                                               |

**Merge commits** (no own changes to port): PRs #34–#37 (2026-11-23 demo2 rounds), `d15e777`,
#68–#76 (HMS P0–P8), #79 (six-week data), `723079d` (demo2 into `demo_for_oracle`), and `dded1a2`,
which records `main`'s revert of PR #32 with `git merge -s ours`. **PR #32's own commits**
(`069b0e5`, `38af0b3`, `c1620fc`, `cce65c5`, `f1449f3`, 2026-11-22: the Render demo, daily reset, codes
on screen) are reachable from
`main` and so do not appear in the log above, but `main` reverted them (`f7c0370`): they are
**demo only** and must stay out of `main`.
