# QA testing pipeline

The automated testing pipeline for Suntek-HRS / Suntek-OPR (HealthOS). It is built on branch **`qa`**,
phase by phase, and merged into `main` only when the owner decides it is complete.

## Branch rules

| Branch  | Role                                         | QA work                                                        |
| ------- | -------------------------------------------- | -------------------------------------------------------------- |
| `main`  | The product (final deployment: Oracle VM)    | Not changed until the owner approves merging `qa`              |
| `demo2` | Client demo, deployed on Render              | **Never touched**                                              |
| `qa`    | QA testing area, created from `main` 60e924b | All pipeline work; takes new `main` work with `git merge main` |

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

| Phase | Scope                                                                                                            | Status   |
| ----- | ---------------------------------------------------------------------------------------------------------------- | -------- |
| Q0    | Foundation: CI on `qa`, `qa.yml` workflow, domain-list guard and test inventory, this document                   | **done** |
| Q1    | Browser E2E: grow from 4 to about 20 critical journeys (staff, employee, patient, platform), accessibility (axe) | planned  |
| Q2    | Web component tests: raise web coverage (about 40% lines) to an agreed target                                    | planned  |
| Q3    | Static security: Dependabot, Trivy (dependencies, Dockerfiles, Compose, images), Semgrep rules, SonarQube        | planned  |
| Q4    | Database: pgTAP schema checks (RLS forced, keys, NOT NULL, unique, immutability triggers), migration tests       | planned  |
| Q5    | ACID and concurrency: atomic rollbacks, constraints, parallel bookings/tokens/leave/repayments, durability       | planned  |
| Q6    | API black-box: OpenAPI spec, Postman collection run by Newman                                                    | planned  |
| Q7    | Performance: k6 smoke, load, stress, spike; baseline first, thresholds set by the owner                          | planned  |
| Q8    | Runtime security: OWASP ZAP baseline and authenticated API scan against the local stack                          | planned  |
| Q9    | Reports and release gate: one summary per run, kept reports, a single required "QA gate" job                     | planned  |

## Test layers today

| Layer                        | Tool                               | Location                                      | Runs in  |
| ---------------------------- | ---------------------------------- | --------------------------------------------- | -------- |
| Lint and format              | ESLint, Prettier                   | repository                                    | `ci.yml` |
| API unit                     | Vitest                             | `apps/api/tests/*.test.js`                    | `ci.yml` |
| Web unit and component       | Vitest, jsdom, Testing Library     | `apps/web/src/**/*.test.jsx`                  | `ci.yml` |
| API integration              | Vitest, Supertest, real PostgreSQL | `apps/api/tests/integration`                  | `ci.yml` |
| Browser E2E                  | Playwright                         | `e2e/`                                        | `ci.yml` |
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

## Rules for new tests

- A new unit test file must be added to exactly one of `test:mgt`, `test:ops` or `test:platform` in its
  workspace's `package.json`; `npm run qa:check-tests` fails otherwise.
- Fictional data only. No real patient or employee data in tests, fixtures, reports or screenshots.
- Every new module still needs a cross-tenant test in `apps/api/tests/integration` (AGENTS.md).
