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
- **SonarQube (2026-11-24):** SonarQube Cloud free plan with tests and fixtures excluded; a temporary
  SonarQube inside CI while the `SONAR_TOKEN` secret is missing or the code is over the free limit.
- **Dependabot (2026-11-24):** weekly version updates for npm, GitHub Actions and Docker, as pull
  requests into `qa`; security-update pull requests go to `main`, as GitHub requires.
- **Blocking (2026-11-24):** dependency and configuration scans block from the start; the image scan
  blocks on HIGH/CRITICAL vulnerabilities that have a fix and reports the rest. The owner reviews the
  reported findings two weeks after Q3 is merged.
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
| Q3    | Static security: Dependabot, Trivy (dependencies, Dockerfiles, Compose, images), Semgrep rules, SonarQube                                                                                                           | **done** (2026-11-24)          |
| Q4    | Database: pgTAP schema checks (RLS forced, keys, NOT NULL, unique, immutability triggers), migration tests                                                                                                          | **done** (2026-11-24)          |
| Q5    | ACID and concurrency: atomic rollbacks, constraints, parallel bookings/tokens/leave/repayments, durability                                                                                                          | **done** (2026-11-24)          |
| Q6    | API black-box: OpenAPI spec, Postman collection run by Newman                                                                                                                                                       | **done** (2026-11-24)          |
| Q7    | Performance: k6 smoke, load, stress, spike; baseline first, thresholds set by the owner                                                                                                                             | **postponed**                  |
| Q8    | Runtime security: OWASP ZAP baseline and authenticated API scan against the local stack                                                                                                                             | **done** (2026-11-24)          |
| Q9    | Reports and release gate: one summary per run, kept reports, a single required "QA gate" job                                                                                                                        | **done** (2026-11-24)          |

## Test layers today

| Layer                        | Tool                                | Location                                      | Runs in  |
| ---------------------------- | ----------------------------------- | --------------------------------------------- | -------- |
| Lint and format              | ESLint, Prettier                    | repository                                    | `ci.yml` |
| API unit                     | Vitest                              | `apps/api/tests/*.test.js`                    | `ci.yml` |
| Web unit and component       | Vitest, jsdom, Testing Library      | `apps/web/src/**/*.test.jsx`                  | `ci.yml` |
| API integration              | Vitest, Supertest, real PostgreSQL  | `apps/api/tests/integration`                  | `ci.yml` |
| Browser E2E + accessibility  | Playwright, axe-core                | `e2e/`                                        | `ci.yml` |
| Secrets, dependencies, rules | gitleaks, `npm audit`, Semgrep      | `.gitleaks.toml`, `.semgrep/`                 | `ci.yml` |
| Dependencies, Docker, images | Trivy (pinned image)                | `scripts/qa/trivy.sh`, `.trivy/`              | `ci.yml` |
| Code quality and security    | SonarQube Cloud / temporary server  | `sonar-project.properties`                    | `qa.yml` |
| Dependency updates           | Dependabot                          | `.github/dependabot.yml`                      | GitHub   |
| Deployment kit               | Docker Compose, backup, restore     | `deploy/oracle`                               | `ci.yml` |
| Domain lists and inventory   | `scripts/qa/check-test-lists.js`    | `apps/*/package.json` `test:mgt/ops/platform` | `qa.yml` |
| Database schema and guards   | pgTAP (`pg_prove`)                  | `apps/api/tests/db/*.sql`                     | `qa.yml` |
| Knex migrations              | Vitest, real PostgreSQL             | `tests/integration/migrations.test.js`        | `ci.yml` |
| API contract (schemas)       | OpenAPI 3.1, ajv, real PostgreSQL   | `docs/openapi`, `contract.test.js`            | `ci.yml` |
| API black-box                | Newman, Redocly CLI (pinned images) | `qa/newman`, `scripts/qa/newman.js`           | `qa.yml` |
| Runtime security (DAST)      | OWASP ZAP 2.17 (pinned image)       | `qa/zap`, `scripts/qa/zap.js`                 | `qa.yml` |

Baseline measured on 2026-11-23 at `60e924b`: API unit 202/202, web 65/65, API integration 367/367
(lines 84.5%, branches 71.9%), E2E 4/4, web coverage 40.3% lines, `npm audit` 0 vulnerabilities.

## Workflows and the QA gate (Q9)

- `.github/workflows/ci.yml`: the product's CI, and the entry point for every run.
- `.github/workflows/qa.yml`: the QA jobs (SonarQube, pgTAP, test inventory, API contract, ZAP). Not
  triggered on its own: `ci.yml` calls it (job `qa`) on every pull request, into `qa` or `main`.
- **`QA gate`** (last job of `ci.yml`, `scripts/qa/gate.js`): waits for every job of the run, writes one
  summary table (each job and its result) at the top of the run's summary page, and fails if any job
  failed or was cancelled. On a pull request every job must succeed. This is the one check to require
  before merging (owner: GitHub → Settings → Branches → rule for `qa` and for `main` → "Require status
  checks to pass" → `QA gate`).

| Event                                      | What runs                                                                                  |
| ------------------------------------------ | ------------------------------------------------------------------------------------------ |
| Pull request (into `qa` or `main`)         | everything: `ci.yml` jobs and the `qa.yml` jobs, then `QA gate`                            |
| Push to `qa` (a merge), staging not set up | only `QA gate` (nothing to repeat: the pull request ran everything)                        |
| Push to `qa`, staging set up               | the `ci.yml` jobs, then `deploy-staging` (staging deploys need a full pass on that commit) |
| Push to `main`                             | the `ci.yml` jobs (production deploys require a passing CI run on the release commit)      |

Why: the repository is private, so Actions minutes come from the free monthly allowance (2,000
minutes on GitHub Free). A pull request costs roughly 60–80 job-minutes; before Q9 the push after
each merge into `qa` repeated all of it. Reports are kept as run artifacts for 14 days (`e2e-report`,
`sonar-report`, `trivy-images`, `newman-report`, `zap-*-report`), and each job writes its own section
of the run summary.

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

```bash
npm run qa:openapi-lint && npm run qa:newman
```

The integration tests, `e2e` and `qa:newman` need PostgreSQL and Redis (`make up`); the two Q6
commands use Docker unless `REDOCLY_BIN` / `NEWMAN_BIN` point at local binaries.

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

## Static security (Q3)

| Check                                                                                                                               | Blocks CI?                                              | Where                                     |
| ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ----------------------------------------- |
| `npm audit --audit-level=high`                                                                                                      | yes                                                     | `ci.yml` security                         |
| Trivy dependencies: `package-lock.json`, dev dependencies included (`npm run qa:trivy-deps`)                                        | yes, HIGH/CRITICAL                                      | `ci.yml` security                         |
| Trivy configuration: Dockerfiles (built-in checks) and Compose files (project checks in `.trivy/checks`; `npm run qa:trivy-config`) | yes, HIGH/CRITICAL                                      | `ci.yml` security                         |
| Trivy images: every image of the production stack, after the deploy-kit job builds it                                               | images built here: fixable HIGH/CRITICAL; rest reported | `ci.yml` deploy-kit, `trivy-images` file  |
| Semgrep project rules (`.semgrep/healthos.yml`), each proven by examples (`npm run qa:semgrep-test`)                                | yes, ERROR rules                                        | `ci.yml` security                         |
| Semgrep registry rules (`p/javascript`, `p/nodejsscan`, `p/react`)                                                                  | no (report)                                             | `ci.yml` security                         |
| SonarQube: Cloud with `SONAR_TOKEN`, otherwise a temporary server in CI (`docs/qa/sonarqube-cloud.md`)                              | no (report; quality gate shown)                         | `qa.yml` sonar, `sonar-report` file       |
| Dependabot version updates, weekly into `qa`                                                                                        | n/a                                                     | `.github/dependabot.yml` (active on main) |

- **Trivy runs from its official image pinned by digest** (`scripts/qa/trivy.sh`), never the
  `aquasecurity/trivy-action` or `setup-trivy` GitHub Actions: their tags were hijacked in March 2026
  (CVE-2026-33634). Trivy 0.69.4 was malicious and must never be used. Update the digest by hand to a
  release at least two weeks old. Running locally needs Docker.
- **Images:** PostgreSQL and Redis are report-only because only their maintainers can rebuild them
  (in 2026-11, `postgres:17-alpine` carries 26 HIGH and 1 CRITICAL findings in its bundled `gosu`
  helper and `libxml2`); Dependabot proposes their new tags. The API and web images are built here,
  so their fixable findings block. Q3 fixed what the first scans found: the web images ran as root
  (Caddy now runs as uid 10001; nginx uses the unprivileged image on port 8080), Caddy 2.8 and nginx
  1.27 had about 70–100 fixable HIGH/CRITICAL findings each (now 2.11 and 1.30 with `apk upgrade`),
  and the API image kept npm, whose bundled packages had 10 HIGH findings (npm is removed from the
  runtime image; the API never runs it). The development Compose file published PostgreSQL and Redis
  on every network interface; they now listen on `127.0.0.1`.
- **Accepted findings** go in `.trivyignore.yaml` with a reason and an expiry date (at most 90 days);
  when it passes, the finding blocks again. Today: Caddy's bundled `golang.org/x/net` (CVE-2026-78661,
  fixed only by a Caddy release), until 2027-01-23.
- **Semgrep rules added in Q3** (instead of CodeQL): request bodies read without zod; request objects
  passed to the database; `jwtVerify` without pinned algorithms; weakened cookie flags; secrets
  compared with `===`; MD5/SHA-1; `child_process` in the API; open redirects; secret-looking `VITE_*`
  variables; hardcoded statutory payroll rates and ceilings. The log rule covers every key in
  `REDACT_PATHS`. Every rule has `ruleid:` and `ok:` examples in `.semgrep/healthos.js`; add both when
  adding a rule.
- Static tests of all of the above: `apps/api/tests/static-security.test.js`.

## Database (Q4)

`npm run qa:db-tests` (`scripts/qa/db-tests.sh`) creates a throwaway database owned by the API role,
applies every migration as that role, installs pgTAP in its own `tap` schema and runs
`apps/api/tests/db/*.sql` with `pg_prove` (30 checks). Locally it needs pgTAP and `pg_prove`
(`apt-get install postgresql-17-pgtap libtap-parser-sourcehandler-pgtap-perl`); CI uses a throwaway
`postgres:17` container pinned by digest.

| File            | Checks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `01_schema.sql` | RLS enabled and forced on every table with `organization_id` (exceptions named: `patient_account_clinics`, ADR 0009; `platform_audit_logs`); a policy on each, filtering on `app.current_organization_id`; `organization_id` NOT NULL and in a foreign key; the exact list of platform-wide tables; API role not superuser and no BYPASSRLS; primary keys; uuid ids with `gen_random_uuid()`; no float or money types; money columns numeric; timestamptz only; jsonb not json; `statutory_rules` columns |
| `02_guards.sql` | the nine immutability and append-only triggers exist unchanged; on fictional rows (rolled back): an approved payroll run cannot be changed or deleted, a draft one can; an approved statutory rule cannot be edited, re-dated or deleted but can be closed; a draft one can be deleted; audit log entries cannot be changed or deleted; every guard function raises                                                                                                                                       |

`tests/integration/migrations.test.js` (in `npm run test:integration`) checks every migration file
name and that each exports `up` and `down`, then applies all 32, rolls all back to an empty schema
(no tables or functions left), applies them again and requires an identical catalog (columns,
constraints, indexes, RLS, policies, triggers, functions), and that a second `migrate:latest` changes
nothing.

Both were checked against planted faults: a tenant table without RLS, a float column and a dropped
payroll trigger each fail the expected checks.

When the schema legitimately changes: a new platform-wide table or RLS exception must be added to
the lists in `01_schema.sql` on purpose (and explained in its migration); a new guard trigger must be
added to `02_guards.sql`.

## Transactions and concurrency (Q5)

`apps/api/tests/integration/concurrency.test.js` (in `npm run test:integration`) sends many requests
at once with `Promise.all` to the real API and PostgreSQL. Each test states what must hold however
the requests interleave:

| Race                                                        | Must hold                                                                                      |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| One booking sent 5 times at once with one `Idempotency-Key` | one appointment; every response returns it                                                     |
| 8 walk-ins at once                                          | 8 different, consecutive tokens                                                                |
| The same patient added to the queue 4 times at once         | queued once; the others `ALREADY_BOOKED`, never a 5xx                                          |
| 4 one-day leave requests at once against a quota of 2       | exactly 2 accepted, the others `INSUFFICIENT_BALANCE`                                          |
| One claim sent 5 times at once with one `idempotencyKey`    | stored once; every response returns it. Another employee reusing the key: `409`, not the claim |
| 5 loan repayments of ₹3,000 at once against ₹10,000         | exactly 3 accepted; never more than the outstanding amount                                     |
| Payroll approval refused half-way (a loan balance changed)  | atomic: run still `calculated`, no repayment rows, no audit entry, no payslip message          |
| The same payroll approved 3 times at once                   | approved once; each loan deducted once; one audit entry; one payslip message                   |

What it found (fixed in the same change):

- A booking retried while the first request was still running got `SLOT_FULL`/`ALREADY_BOOKED`
  instead of the booking, because the key was checked before the doctor lock. The key is now checked
  again under the lock (`bookAppointment`, `addWalkIn`).
- Parallel claim retries got a 500 from the unique index. The insert now uses
  `ON CONFLICT DO NOTHING` and returns the stored claim. The key lookup also checks the employee, so
  a key cannot return another employee's claim.

Durability: committed work survives a crash only while PostgreSQL's write-ahead-log settings keep
their defaults. `tests/deployment-blueprint.test.js` fails if the Oracle stack turns off `fsync`,
`synchronous_commit` or `full_page_writes`, or stops keeping the data on the `db_data` volume.

## API contract (Q6)

`docs/openapi/healthos.yaml` (OpenAPI 3.1) describes the critical flows: health, staff and employee
sign-in, patients, doctors and slots, booking with `Idempotency-Key`, the queue, leave, financial
requests and payroll runs (24 operations), plus the common error envelope. It lists the fields clients
rely on; a response may add fields, but removing or renaming one, changing its type, or sending money
as a JSON number breaks the contract. `docs/api.md` remains the full endpoint list.

| Check                                                     | What fails it                                                                                                                                          |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tests/integration/contract.test.js` (13 tests, `ci.yml`) | a response that does not match its schema, a status code the spec does not list, a documented path the app no longer has, an operation never exercised |
| `npm run qa:openapi-lint` (Redocly, `qa.yml`)             | an invalid description or any lint warning (rules in `redocly.yaml`)                                                                                   |
| `npm run qa:newman` (Newman, `qa.yml`)                    | any of the 112 assertions in `qa/newman/healthos.postman_collection.json` against the running API                                                      |

The Newman run seeds the E2E database (`e2e/seed.js`, fictional), starts the API, and checks from
outside: 401 without or with a tampered token, the same 401 for a wrong password, an HttpOnly refresh
cookie, another hospital's patient as 404 (not 403), employees refused staff data (403), a malformed id
never a 500, booking and claim retries returning the original, money as strings, no stack traces or
SQL in errors, and every answer within 2 s. The collection and `qa/newman/e2e.postman_environment.json`
import into Postman for manual exploration of a local stack. Locally, without Docker:
`NEWMAN_BIN=/path/to/newman npm run qa:newman` and `REDOCLY_BIN=/path/to/redocly npm run qa:openapi-lint`.

All three were checked against planted faults: a changed field type, a renamed path, a route missing
from the spec, a lint warning and a wrong expected value each fail.

When an endpoint in the spec changes, update the spec in the same pull request; when adding a critical
endpoint, describe it in the spec and exercise it in `contract.test.js` (the last test fails otherwise).

## Runtime security (Q8)

OWASP ZAP (free) scans running copies of the system, only throwaway ones started inside the CI job,
never a real server or the `demo2` demo. Two jobs in `qa.yml`, ZAP from an image pinned by digest:

| Job            | What ZAP does                                                                                                                                                                                                     | Plan                   |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `zap-api`      | Active scan, signed in as the fictional E2E owner: every operation in `docs/openapi/healthos.yaml` is attacked (injection, malformed input, header tricks); a guard request to `/auth/me` must answer `200` first | `qa/zap/api-scan.yaml` |
| `zap-baseline` | Passive scan of the production-like stack (`deploy/oracle`: Caddy, API, web, throwaway settings): crawls the staff site, the patient site and public API answers for headers, cookies, caching and leaks          | `qa/zap/baseline.yaml` |

`scripts/qa/zap-summary.js` is the gate: a **High**-risk alert fails the job unless it is listed with a
reason in `qa/zap/accepted.json` (empty; entries need the owner's agreement); Medium, Low and
informational alerts are reported in the job summary and the `zap-*-report` files (JSON and HTML, kept
14 days). Same policy as the Trivy image scan.

First run (2026-11-24, local, ZAP 2.17.0): the API scan sent about 12,000 attack requests, signed in;
**no 5xx answer**, no High, Medium or Low alert (two informational). Most attacks end in `400` (the
zod validation rejects them) or `429` (sign-in rate limits). The first draft attached the token with a
replacer rule that ZAP did not apply, so nearly every request was a `401`; the plan now uses ZAP's
built-in `ZAP_AUTH_HEADER_VALUE` and the `/auth/me` guard fails the scan if that ever happens again.
Checked against planted faults: a bad token and a High alert each fail.

Locally without Docker: `ZAP_BIN=/path/to/ZAP_2.17.0/zap.sh npm run qa:zap-api` (needs Java 17+,
PostgreSQL and Redis), then `npm run qa:zap-summary`. The baseline scan needs the `deploy/oracle` stack
(Docker), so it runs in CI. There the staff site is `app.localhost`, not `localhost`: Java (ZAP) sends
no TLS server name for a host without a dot, and Caddy then has no certificate to offer.

## Performance (Q7): postponed

Owner decision (2026-11-24): skipped for now. Load, stress and spike results only mean something on a
production-like server, and the Oracle staging VM does not exist yet; load tests never run against
production or the `demo2` demo. Resume when staging is live: a baseline first, then thresholds set by
the owner.

## Rules for new tests

- A new unit test file must be added to exactly one of `test:mgt`, `test:ops` or `test:platform` in its
  workspace's `package.json`; `npm run qa:check-tests` fails otherwise.
- Fictional data only. No real patient or employee data in tests, fixtures, reports or screenshots.
- Every new module still needs a cross-tenant test in `apps/api/tests/integration` (AGENTS.md).
- New screen tests use `src/test/harness.jsx` and recorded fixtures; record new screens with the
  recorder rather than writing large mock responses by hand.
- New browser journeys go in `e2e/tests`, use the helpers in `e2e/support/fixtures.js`, call
  `a11y('page name')` on each new page, and must not depend on the time of day.
