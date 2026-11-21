# Deployment audit (Phase 0, read-only)

Inspected on 2026-11-21: `render.yaml`, `render.decoupled.yaml`, `.github/workflows/ci.yml`,
`origin/main`, `origin/demo`, `docs/deployment/*`. The Render and Neon dashboards were **not** accessed;
live service URLs other than the API are not recorded in the repository.

## 1. Branches and what is deployed

| Branch                | Head                                                              | Deploys to                                                  | Notes                                                                                          |
| --------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `main`                | `72bc277` "Patients: inactive or merged patients leave the queue" | **Pilot** (Render Starter; `autoDeployTrigger: checksPass`) | Migrations 1–13 only                                                                           |
| `demo`                | `219cba9` merge of `main`                                         | **Free demo** (`healthos-demo-*`, own Neon project)         | Same code as `main`, demo `render.yaml`                                                        |
| `agentic-development` | `d2b0fdc`                                                         | Nothing                                                     | Suntek "phases 0–9", tasks/claims/device/shift/profile backend, migrations 14–17. Not deployed |
| `ccr-db9bce37-2qpnkc` | `6789bb0`                                                         | Nothing                                                     | `agentic-development` + workforce screens and fixes (this session)                             |

So `docs/PROJECT_CONTEXT.md` §16 statements such as "Phase 9 Production & Staging Verification:
Completed" and "deployment runbooks verified for production launch" are **not supported by evidence**:
none of that work has been deployed to any environment, and no staging environment exists. Commit
`0f16641` also has a placeholder commit message. These should be corrected in Phase 1.

## 2. Services defined

| File                                                         | Services                                                                                                                                                                          | Paid plans      |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| `render.yaml` on `main` (deployed)                           | `healthos-api` (Starter), `healthos-web`, `healthos-patient`, `healthos-redis` (free)                                                                                             | 1 × Starter     |
| `render.yaml` on this branch                                 | the four above **plus** `suntek-mgt-api` (Starter, `PRODUCT_MODE=mgt`), `suntek-mgt-web`, `suntek-ops-api` (Starter, `PRODUCT_MODE=ops`), `suntek-ops-web`, `suntek-platform-web` | **3 × Starter** |
| `render.decoupled.yaml` (not used by Render unless selected) | `suntek-mgt-api`, `suntek-mgt-web`, `suntek-ops-api`, `suntek-ops-web`, `suntek-patient-web`, `suntek-platform-web`, `suntek-redis`                                               | 2 × Starter     |

**Risk if this branch is merged into `main` as it is:** a Blueprint sync creates two more Starter APIs
and four static sites (extra monthly cost), and all three APIs run `npm run db:migrate` in their build
against whatever `DATABASE_URL` each is given. If they share the pilot database, three services migrate
the same schema (Knex's lock serializes them, but a failed migration blocks all three). This needs an
owner decision before merging (MIGRATION_RISK_REGISTER R-3).

## 3. Build, health and rollback

- API build: `npm ci && npm run db:migrate && npm run bootstrap`; start `npm run start`; health check
  `/api/v1/health`; readiness `/api/v1/health/ready` (DB + Redis).
- Static sites: security headers and CSP set in `render.yaml` (`X-Frame-Options DENY`, CSP
  `default-src 'self'`, etc.).
- Migrations run in the build step, so a bad migration fails the deploy before traffic moves. There is no
  down-migration rehearsal on a Neon branch in CI.
- Rollback: Render "rollback to previous deploy" restores code, not schema. Runbook:
  `docs/operations/runbook.md`.
- Restore drill: `docs/operations/runbook.md` describes a monthly Neon point-in-time restore drill, and
  `docs/roadmap.md` lists "restore drill" as done for the pilot, but no evidence (date, restored branch,
  row counts) is stored in the repository. Treat backup recovery as **unverified** until a dated drill
  record exists.

## 4. CI (`.github/workflows/ci.yml`)

| Job                                     | What it runs                                                                            | Gap                                                                                                                                                                                                                                                  |
| --------------------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint & format                           | `npm run lint`, `npm run format:check`                                                  | —                                                                                                                                                                                                                                                    |
| Unit tests (matrix mgt/ops/platform)    | `npm run test:<domain>`: **hard-coded file lists**                                      | Two web test files are in no list and **never run in CI**: `apps/web/src/lib/money.test.js`, `apps/web/src/features/tasks/Workforce.test.jsx`. Any new test file is silently skipped unless added to a list. Fix: run `npm test` (all files) as well |
| Build (matrix mgt/ops/patient/platform) | `npm run build:<surface>`                                                               | The **default staff build** (`npm run build`, `dist/`), which `healthos-web` deploys, is not built in CI                                                                                                                                             |
| Services and migrations                 | Docker Compose Postgres + Redis, `db:migrate`, `test:integration`, readiness smoke test | Integration queue tests fail between 23:55 and 00:00 IST (TEST_BASELINE T-1)                                                                                                                                                                         |
| Secret scan                             | gitleaks v8.21.2 (Docker)                                                               | —                                                                                                                                                                                                                                                    |

No `npm audit`, SAST (Semgrep), OWASP ZAP, E2E (Playwright) or load test (k6) jobs exist.
