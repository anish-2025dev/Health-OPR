# QA testing pipeline

The automated testing pipeline for Suntek-HRS / Suntek-OPR (HealthOS). It is built on branch **`qa`**,
phase by phase, and merged into `main` when the owner decides. Q0–Q2 were merged on 2026-11-23
(owner request); later phases follow the same path.

## Branch rules

| Branch           | Role                                                                   | QA work                                                              |
| ---------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `main`           | The product (final deployment: Oracle VM)                              | Receives `qa` through a reviewed pull request when the owner decides |
| `demo2`          | Client demo, deployed on Render                                        | **Never touched**                                                    |
| `qa`             | QA testing area, created from `main` 60e924b                           | All pipeline work; takes new `main` work with `git merge main`       |
| `main-before-qa` | Backup: `main` exactly as it was before the first QA merge (`60e924b`) | Never changed; can be restored as `main` if ever needed              |

## Owner decisions (2026-11-23)

- The repository stays **private**; only **free** tools are used.
- **No Snyk:** dependencies are covered by Dependabot, `npm audit` and Trivy.
- **No CodeQL:** code scanning on a private repository needs GitHub's paid Code Security. The
  project's Semgrep rules (`.semgrep/`) are extended instead.
- **SonarQube:** SonarQube Cloud free plan, or a temporary SonarQube inside CI (decided in Q3).
- **ACID and concurrency tests use Vitest against real PostgreSQL**, the same tooling as the existing
  integration tests (not pytest).
- **Knex stays the only migration tool** (ADR 0005). No Flyway or Liquibase; the Knex migrations are
  tested instead. No SQLFluff (almost all SQL is written through Knex inside JavaScript).
- The pipeline **never deploys**. Its last job is a release gate that reports pass or fail.
- Heavy jobs (load tests, ZAP, image scans) stay off the fast checks so the private repository's free
  GitHub Actions minutes last.

## Phases

| Phase | Scope                                                                                                                                                                                                               | Status                         |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| Q0    | Foundation: CI on `qa`, `qa.yml` workflow, domain-list guard and test inventory, this document                                                                                                                      | **done**                       |
| Q1    | Browser E2E: 35 journeys in 11 files (staff, employee, patient, platform, security), axe on every page                                                                                                              | **done**                       |
| Q2    | Web screen tests: 186 web tests, coverage 40% → 82% lines (floors raised), fixtures recorded from the real API                                                                                                      | **done**                       |
| S     | Staging server and releases: staging/production kit, automatic staging deploys from `qa`, manual production deploys by tag, rollback, restore, health checks, alerts, STAGING banner (`docs/deployment/staging.md`) | **built**; VMs pending (owner) |
| Q3    | Static security: Dependabot, Trivy (dependencies, Dockerfiles, Compose, images), Semgrep rules, SonarQube                                                                                                           | planned                        |
| Q4    | Database: pgTAP schema checks (RLS forced, keys, NOT NULL, unique, immutability triggers), migration tests                                                                                                          | planned                        |
| Q5    | ACID and concurrency: atomic rollbacks, constraints, parallel bookings/tokens/leave/repayments, durability                                                                                                          | planned                        |
| Q6    | API black-box: OpenAPI spec, Postman collection run by Newman                                                                                                                                                       | planned                        |
| Q7    | Performance: k6 smoke, load, stress, spike; baseline first, thresholds set by the owner                                                                                                                             | planned                        |
| Q8    | Runtime security: OWASP ZAP baseline and authenticated API scan against the local stack                                                                                                                             | planned                        |
| Q9    | Reports and release gate: one summary per run, kept reports, a single required "QA gate" job                                                                                                                        | planned                        |

## Test layers today

| Layer                        | Tool                               | Location                                      | Runs in  |
| ---------------------------- | ---------------------------------- | --------------------------------------------- | -------- |
| Lint and format              | ESLint, Prettier                   | repository                                    | `ci.yml` |
| API unit                     | Vitest                             | `apps/api/tests/*.test.js`                    | `ci.yml` |
| Web unit and component       | Vitest, jsdom, Testing Library     | `apps/web/src/**/*.test.jsx`                  | `ci.yml` |
| API integration              | Vitest, Supertest, real PostgreSQL | `apps/api/tests/integration`                  | `ci.yml` |
| Browser E2E + accessibility  | Playwright, axe-core               | `e2e/`                                        | `ci.yml` |
| Secrets, dependencies, rules | gitleaks, `npm audit`, Semgrep     | `.gitleaks.toml`, `.semgrep/`                 | `ci.yml` |
| Deployment kit               | Docker Compose, backup, restore    | `deploy/oracle`                               | `ci.yml` |
| Domain lists and inventory   | `scripts/qa/check-test-lists.js`   | `apps/*/package.json` `test:mgt/ops/platform` | `qa.yml` |

Baseline measured on 2026-11-23 at `60e924b`: API unit 202/202, web 65/65, API integration 367/367
(lines 84.5%, branches 71.9%), E2E 4/4, web coverage 40.3% lines, `npm audit` 0 vulnerabilities.

## Workflows

- `.github/workflows/ci.yml`: the product's CI. It runs on pull requests and on pushes to `main` and
  `qa`.
- `.github/workflows/qa.yml`: QA-only jobs, added phase by phase. It runs on pushes and pull requests
  to `qa`.

GitHub only runs `schedule` triggers and offers the "Run workflow" button for workflow files on the
default branch (`main`). Until `qa` is merged, nightly or manual-only runs are not possible, so heavy
jobs will run on pushes to `qa` (which are less frequent than feature-branch pushes).

## Running the checks locally

```bash
npm run qa:check-tests
```

```bash
npm run lint && npm run format:check && npm test && npm run build
```

```bash
npm run test:integration --workspace apps/api
```

```bash
npm run e2e
```

The last two need PostgreSQL and Redis (`make up`).

## Browser journeys (Q1)

`npm run e2e` drops and recreates the throwaway `healthos_e2e_test` database, seeds it through the real
API (`e2e/seed.js`: two fictional hospitals, one login per role, a manager and an employee, a doctor
who sees patients all day, leave and payroll set-up, a platform admin), then runs every journey
against the real API, staff app and patient website.

| File                           | Journeys                                                                                                                                        |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth.spec.js`                 | staff sign-in/out; wrong password message; lockout after 5 failures; employee and receptionist blocked from HR/payroll (UI + API)               |
| `platform.spec.js`             | platform admin onboards a hospital; owner sets a password with the one-time link; the link works once                                           |
| `users.spec.js`                | owner adds a nurse; temporary password must be changed at first sign-in; nurse has no user management                                           |
| `clinic.spec.js`               | reception registration; duplicate warning (never merged); booking with token; walk-ins; doctor's queue; tracking link and display without names |
| `patient-site.spec.js`         | patient sign-in and registration; family member pending and not bookable; booking and cancelling; staff authorize the family member             |
| `hr-people.spec.js`            | HR adds an employee (duplicate mobile refused); bulk upload with the downloadable template                                                      |
| `attendance.spec.js`           | check-in refused outside the branch radius; check-in with the code inside it (simulated GPS)                                                    |
| `leave-tasks-messages.spec.js` | leave request approved by the reporting manager; task with review; important message with read receipts                                         |
| `loans.spec.js`                | employee loan request with evidence; HR approval within the limit; owner loan settings                                                          |
| `payroll.spec.js`              | payroll manager prepares (cannot approve); owner approves and the run locks; employee downloads the PDF payslip                                 |
| `security.spec.js`             | cross-hospital patient read/write/search refused (404); hospital B sees only itself; suspended product read-only; tokens not interchangeable    |

Rules of the harness:

- Each test starts with fresh sign-in counters and no earlier one-time codes (Redis database 3 and the
  E2E database only), because every journey signs in from localhost with the same fictional people.
  The limits themselves are covered by the API integration tests.
- No test depends on the time of day: bookings are made for tomorrow and the queue uses walk-ins.
- Locally, `npm run e2e` reuses servers already running on ports 4000, 5173 and 5174; CI always starts
  fresh ones.

### Accessibility

Every journey runs axe (WCAG 2.1 A and AA) on the pages it visits. Critical and serious violations
fail the journey, except known issues listed in `KNOWN_ISSUES` in `e2e/support/fixtures.js`.
`npm run qa:a11y-summary` (also a CI step) lists every finding by rule and page.

| Known issue (2026-11-23)                                                                                                                                                                                                       | Status                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| `color-contrast` (serious): about 130 elements (varies with data) below the WCAG AA 4.5:1 ratio on the dashboard, patient clinic page, patient profile, payroll run and platform hospitals pages (Sunset Arcade theme colours) | Reported to the owner; a product fix, not done on `qa` |

## Web screen tests (Q2)

Screens are rendered through the real router, auth and API clients; only `fetch` is replaced
(`apps/web/src/test/harness.jsx`). The responses come from fixtures **recorded from the real API**
with the fictional E2E data (`apps/web/src/test/recorder`, 51 screens), so tests use real response
shapes. Each test then checks what the screen sends back: request bodies, idempotency keys,
confirmations and reasons required before risky actions, and API error messages.

| File                                           | Covers                                                                                                                                                                                     |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `features/payroll/PayrollScreens.test.jsx`     | run creation, calculate, adjustments, delete, approve with confirmation, locked approved run, payments, salaries, set-up                                                                   |
| `features/payroll/StatutoryScreens.test.jsx`   | rule drafts (arbitrary test values, never real rates), state slabs, approve/delete/end, employee settings                                                                                  |
| `features/requests/WorkforceScreens.test.jsx`  | shift/profile decisions, employee shift request, correction approve/reject, attendance rules, geofenced check-in                                                                           |
| `features/auth/InviteAndImport.test.jsx`       | invite link (valid, expired), bulk upload check → import, errors, empty file                                                                                                               |
| `patient/PatientSite.test.jsx`                 | patient sign-in (code, wrong code), join hospital, booking, cancel with confirmation, family member, consent, privacy request                                                              |
| `features/patients/PrivacyScreens.test.jsx`    | family link authorization, duplicate decisions with reasons, privacy requests, notices, matching settings                                                                                  |
| `features/clinic/ClinicScreens.test.jsx`       | booking with idempotency key, priority walk-in, queue actions with reasons, close day, doctor's limited view, tracking without names, duplicates on registration, patient profile, doctors |
| `platform/PlatformConsole.test.jsx`            | console sign-in error, onboarding with code suggestion, suspend with reason, sign-in link, SMS fallback, subscriptions, agreements                                                         |
| `features/org-structure/AdminScreens.test.jsx` | branches and geofence, users (reset password shown once, disable, form validation), holidays, structure, WhatsApp number, analytics                                                        |
| `test/RecordedScreens.test.jsx`                | every recorded screen renders with real API data and shows no error                                                                                                                        |

Coverage floors (`apps/web/vite.config.js`): lines 78, statements 76, functions 70, branches 66
(measured 2026-11-23: 82.1 / 80.6 / 74.9 / 70.6). CI fails below them.

## Rules for new tests

- A new unit test file must be added to exactly one of `test:mgt`, `test:ops` or `test:platform` in its
  workspace's `package.json`; `npm run qa:check-tests` fails otherwise.
- Fictional data only. No real patient or employee data in tests, fixtures, reports or screenshots.
- Every new module still needs a cross-tenant test in `apps/api/tests/integration` (AGENTS.md).
- New screen tests use `src/test/harness.jsx` and recorded fixtures; record new screens with the
  recorder rather than writing large mock responses by hand.
- New browser journeys go in `e2e/tests`, use the helpers in `e2e/support/fixtures.js`, call
  `a11y('page name')` on each new page, and must not depend on the time of day.
