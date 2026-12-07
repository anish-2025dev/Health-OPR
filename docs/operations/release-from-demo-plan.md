# Plan: bring `demo_for_oracle` to `main` in one release

Status: **approved by the owner on 2026-12-07 (decisions in section 7). Waiting for D3: work starts
after the owner has run `demo_for_oracle` on Oracle Cloud.** No code has been changed for it yet.
Written 2026-12-07 after an analysis of both branches.

Owner's question: instead of porting the 12 rows of `CHANGES-FOR-MAIN.md` one by one, can
`demo_for_oracle` itself become the next `main` (through `qa`, as `main`'s release process requires),
so less code has to be written? Short answer: **yes, with three changes**. Strip the demo-only parts,
decide what happens to P6/P7, and merge `main` in once so its own work is kept. A literal overwrite
of `main` is not an option (section 2).

## 1. What the analysis found

Measured on 2026-12-07 at `main` = `f4c738e`, `demo_for_oracle` = `22ec488` (after PRs #80–#82),
common ancestor `60e924b` (2026-11-23).

### 1.1 What `main` has that `demo_for_oracle` lacks

40 commits of its own (65 with merges), 186 files, +22,875 / −1,711 lines:

| Area                  | What                                                                                                                                                                                                                                                                                                              |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| QA programme Q0–Q9    | about 70 web screen-test files replaying recorded API responses (coverage floor 78% lines), 12 Playwright specs with accessibility checks, pgTAP schema checks, Knex migration cycle test, OpenAPI contract + Newman, concurrency tests, Semgrep rules, Trivy, SonarQube, OWASP ZAP, one QA gate per pull request |
| Release process       | `qa` branch and staging server, production only by release tag, `deploy-production.yml`, `monitor.yml`, `docs/operations/release-process.md`                                                                                                                                                                      |
| Oracle production kit | health checks and alerts, `rollback.sh`, `restore.sh`, staging reset timer, `lib.sh` checks, `EnvironmentBanner` (staging marker in the web app)                                                                                                                                                                  |
| Removed               | `render.yaml`, `render.decoupled.yaml` (Oracle Cloud only), `DEMO.md`, `docs/deployment/demo-setup.md`, `e2e/tests/journeys.spec.js`                                                                                                                                                                              |
| Dependencies          | Dependabot (Node and Redis majors held), npm minor/patch updates, GitHub Actions v7                                                                                                                                                                                                                               |
| Product fixes         | two idempotency races (Q5, `54ea7f3`): booking retry under the doctor lock, parallel claim retries. **Already in `demo_for_oracle`** (`IDEMPOTENCY_KEY_REUSED` in `clinic/service.js` and `hr-claims/service.js`)                                                                                                 |

`qa` holds nothing that `main` lacks (`main` is 3 merge commits ahead of `qa`).

### 1.2 What `demo_for_oracle` has that `main` lacks

93 commits (with merges), 292 files, +44,809 / −1,566 lines: every row of `CHANGES-FOR-MAIN.md`
(security updates, round 1 fixes, HMS P1–P8 with migrations 33–39, glass theme, role analytics),
plus the demo runtime listed in 1.4.

### 1.3 Trial merge (local, thrown away afterwards; nothing pushed)

`main` merged into a copy of `demo_for_oracle`: **15 conflicts**, none in API business code.

| File                                                                                    | Kind                                               |
| --------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `.github/workflows/ci.yml`                                                              | both changed                                       |
| `.gitignore`, `.prettierignore`, `AGENTS.md`, `README.md`                               | both changed                                       |
| `docs/PROJECT_CONTEXT.md` (3 places)                                                    | both changed                                       |
| `apps/api/package.json`, `apps/web/package.json`, `package-lock.json`                   | both changed                                       |
| `apps/api/tests/deployment-blueprint.test.js`                                           | both changed                                       |
| `apps/web/src/app/Root.jsx` (`EnvironmentBanner` vs theme)                              | both changed                                       |
| `DEMO.md`, `docs/deployment/demo-setup.md`, `e2e/tests/journeys.spec.js`, `render.yaml` | deleted on `main`, changed on the demo: **delete** |

`clinic/service.js` and `hr-claims/service.js` (main's Q5 fixes) merged without a conflict.

Tests on the trial merge, with every conflict resolved the demo's way (so a few failures were
expected):

| Suite                     | Result                                                                                                                                                                                                                               |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Web unit and screen tests | **297 / 297 pass** (45 files, including `main`'s recorded screen tests)                                                                                                                                                              |
| API unit tests            | 323 / 328. The 5 failures are the Render blueprint, the staging/production workflow and the Trivy/Semgrep CI checks: they read `ci.yml` and `render.yaml`, which kept the demo's version. They pass once `main`'s versions are taken |
| API integration tests     | **536 / 536 pass** (51 files, including `main`'s concurrency tests). `contract.test.js` did not load: `ajv` comes with `main`'s `package.json`, which was not installed                                                              |
| Not run                   | `main`'s 12 Playwright specs, pgTAP checks, ZAP, Semgrep/Trivy/Sonar, production build                                                                                                                                               |

The web result is better than expected: `main`'s screen tests find elements by role and text, which
the theme did not change. **The Playwright specs are the open risk**: they walk the menus, and the
menus changed (grouped menu in round 1, new HMS pages, My analytics).

### 1.4 Demo-only code that must not reach `main`

| Where                                                    | What                                                                                                                                                                                                                                |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/src/demo/` (`daily-reset.js`, `protection.js`) | nightly wipe and reseed of the whole database; locks the shared logins. Wired in `app.js`, `server.js`, `auth.service.js`, `users.routes.js`, `platform/index.js`                                                                   |
| `apps/api/src/config/env.js`                             | `DEMO_ALL_CODES`, `DEMO_RESET_DAILY`, `DEMO_DATABASE_NAME`, `DEMO_SERVE_WEB`, `withDemoSingleService`, the `demo2` → `sunrise` mapping of `DEMO_HOSPITAL_CODE`                                                                      |
| `apps/api/src/modules/patient-accounts/`                 | `DEMO_NUMBER` hunks that `main` reverted                                                                                                                                                                                            |
| web                                                      | `lib/demo.js`, `components/DemoPanel.jsx`, `DEMO_MODE` in `AppLayout.jsx`, both login pages, `api-client.js`, `PrivacyPage.jsx`, `clinic/format.js`                                                                                 |
| scripts                                                  | `demo-seed-more.js`, `demo-seed-hms.js`, `demo-check-pages.js`, `demo-rehearsal-check.js`, the demo's changes to `seed-demo.js`                                                                                                     |
| deployment and records                                   | `deploy/oracle/demo/`, `render.yaml`, `DEMO.md`, `docs/deployment/demo-setup.md`, `docs/deployment/demo-for-oracle.md`, `exports/sunrise-logins.xlsx`, `CHANGES-FOR-MAIN.md`, demo allowances in `.gitleaks.toml`/`.gitleaksignore` |
| tests                                                    | `demo-reset.test.js`, the demo cases in other tests                                                                                                                                                                                 |

`SMS_DEMO_CODES` and `core/demo.js` are already on `main` and stay as `main` has them.

**Safety finding.** `env.js` on the demo does **not** refuse `DEMO_ALL_CODES`, `DEMO_RESET_DAILY`
or `DEMO_SERVE_WEB` when `APP_ENV` is `staging` or `production`. The only guard on the nightly wipe
is that `DEMO_DATABASE_NAME` must equal the connected database's name. If this code reached `main`,
one wrong line in a production `.env` could wipe a hospital's database. So step 2 removes the code,
and adds a guard test so it cannot come back.

### 1.5 P6 (nursing) and P7 (clinical notes) cannot simply be cut out

They wait for a legal/DPDP review (and clinical sign-off for P7), and `main`'s pilot decision keeps
clinical notes out of scope. But other features read their tables:

- `intelligence.repository.js` (P8) and `role-analytics.repository.js` read `nursing_observations`
  and `clinical_notes`;
- the pharmacy page shows **prescriptions to dispense** (P7);
- `permissions.js` and `ops.routes.js` register them.

There is also **no per-hospital switch** for these modules today: `product_modules` is only the
platform catalog, and no route checks it. Decision D1 chooses what to do.

### 1.6 Database changes in the release

Migrations 33–39 (and 40 if D1 = A). They only create tables and add catalog rows. The changes to
existing tables touch tables created in the same release (`encounters`, `ipd_admissions`,
`pharmacy_dispenses`), except **36, which widens the `user_role_assignments` role check** for
`pharmacist` and `lab_technician`. Old code ignores new tables and roles, so **going back to the
previous release by code alone works**; the migrations do not need to be undone.

`main` is **not live yet** (PROJECT_CONTEXT: "build complete, not yet live", synthetic data only),
so this is the cheapest moment for a large release.

## 2. Why not overwrite `main`

- Overwriting would **delete `main`'s 40 commits** (1.1): the QA programme, the release process and
  the production kit.
- It would **ship the demo runtime** (1.4) to real hospitals: codes on screen for any number,
  the nightly wipe, shared logins, Render files.
- It would **ship P6/P7** before the legal review.

The route below gets the same saving (one merge instead of 12 port rounds) without those losses.

## 3. The route

Branch roles are unchanged: `demo_for_oracle` is never merged into `main` and `main` is never merged
into a demo branch. `main` is merged into a **new release branch**, which is neither.

| Step | What                                                                                                                                                                                                                                                                                                                                                     | Done when                                         |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| 0    | The owner checks the Oracle demo and answers D1–D5                                                                                                                                                                                                                                                                                                       | decisions recorded in this file                   |
| 1    | Create `release/from-demo` from `demo_for_oracle` (tip at that moment; the commit is recorded here)                                                                                                                                                                                                                                                      | branch pushed                                     |
| 2    | **Strip the demo** (one commit per area, list in 1.4). Add a guard test that fails if `DEMO_ALL_CODES`, `DEMO_RESET_DAILY`, `DEMO_SERVE_WEB`, `DemoPanel` or `lib/demo` appears in `apps/*/src`                                                                                                                                                          | guard test passes; `npm test` green               |
| 3    | **P6/P7** as decided in D1                                                                                                                                                                                                                                                                                                                               | see D1                                            |
| 4    | **Merge `origin/main` once** into `release/from-demo`. Resolve the 15 conflicts (1.3): take `main`'s CI, Render deletions and `deployment-blueprint` checks; keep both sides in `Root.jsx` (theme and `EnvironmentBanner`); combine `package.json` scripts and the `test:mgt/ops/platform` lists; regenerate `package-lock.json`; merge the docs by hand | no conflict markers; `check-test-lists.js` passes |
| 5    | **Make every one of `main`'s checks pass**: the `AGENTS.md` gate, integration tests, the OpenAPI contract (add the new HMS and analytics endpoints that are critical flows), the 12 Playwright specs (update menu paths and add the HMS pages), pgTAP (RLS enabled and forced on every new table), Semgrep, Trivy, ZAP, build                            | the full QA gate is green locally and in CI       |
| 6    | **Docs**: `PROJECT_CONTEXT.md` (one merged history: migrations 33–39 on `main`), README, `.env.example` (demo variables removed), `docs/api.md`, `AGENTS.md`, release notes listing every migration and new role                                                                                                                                         | reviewed by the owner                             |
| 7    | **PR `release/from-demo` → `qa`**. The owner reviews; staging deploys from `qa`. On staging: run the migrations on a restored copy of the latest backup, smoke test, one walkthrough per role, and a **rollback drill** (`rollback.sh` to the previous tag)                                                                                              | staging healthy; drill passed                     |
| 8    | **PR `qa` → `main`**, release tag `vYYYY.MM.DD`, manual "Deploy to production" (backup first, as `update.sh` does)                                                                                                                                                                                                                                       | production health checks green                    |
| 9    | Mark rows 1–12 of `CHANGES-FOR-MAIN.md` "released in vYYYY.MM.DD". Later demo changes go to `main` through that table again, as before                                                                                                                                                                                                                   | table updated on `demo_for_oracle`                |

Size: step 2 touches about 25 files, step 4 about 15, step 5 is unknown until the Playwright
specs run (the main open risk). Each step is its own commit so the owner can review it separately.

## 4. Failure modes and how they are caught

| What can go wrong                            | Caught by                                                                                      | Recovery                                                       |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Demo code left behind                        | the guard test (step 2) and a `grep` in the PR checklist                                       | remove before merge                                            |
| A demo-only behaviour hides in a "port" file | the review of the step 2 commits against appendix A of `CHANGES-FOR-MAIN.md`                   | remove before merge                                            |
| Main's work lost in a conflict               | every one of `main`'s tests must pass (step 5); diff of `main`..release reviewed for deletions | restore from `main`                                            |
| Cross-tenant leak in a new module            | cross-tenant integration tests (already there for every HMS module), pgTAP RLS checks          | block the release                                              |
| A migration fails on real data               | step 7 runs them on a restored backup                                                          | fix forward before `main`                                      |
| Problem found after production deploy        | health checks and alerts (`main`'s kit)                                                        | `rollback.sh` to the previous tag; the database can stay (1.6) |
| P6/P7 reachable before the legal review      | D1's tests (switch off by default, 403 when off)                                               | block the release                                              |

## 5. Design check (before any code)

- **What it is**: a one-time release operation run by one person, not a running component.
  Throughput does not matter; reversibility and completeness do.
- **Invariants**: no demo setting or code in `main`; every tenant table has RLS enabled and forced;
  money stays `numeric`; finalized payroll untouched (no payroll changes in this release); P6/P7
  not usable before D1's condition is met.
- **Authorization**: unchanged model; the route-authorization test already requires a permission on
  every new route; new roles `pharmacist` and `lab_technician` are documented in PROJECT_CONTEXT.
- **Repeatable**: Knex runs each migration once under its lock; the release branch can be rebuilt
  from its recorded starting commits if a step goes wrong.
- **Observability**: `main`'s health timer, alerts and smoke script cover the deploy; the staging
  rehearsal proves them before production.

## 6. Decisions for the owner

| #   | Question                                               | Options                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Recommendation                                                                                                                                                                  |
| --- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | P6 nursing and P7 clinical notes                       | **A.** Keep the code and migrations 38/39; add a per-hospital module switch (migration 40, tenant table with RLS), **off by default** for `nursing` and `clinical`: their routes answer 403, their menus are hidden, the analytics leave them out; a Suntek super admin turns them on only after the review. **B.** Remove P6/P7 and their parts of P8, role analytics and pharmacy (more edits; reverted work must be redone later). **C.** Hold the whole release until the legal/DPDP review and clinical sign-off | **A**, because the switch is also useful for every other module a hospital has not bought. It is a legal/compliance item, so it needs your explicit approval (AGENTS.md rule 8) |
| D2  | One release or two                                     | one release (everything), or two (round 1 + theme + analytics first, then HMS)                                                                                                                                                                                                                                                                                                                                                                                                                                        | **one**: `main` is not live, and two releases mean two merges of the same conflicts                                                                                             |
| D3  | Start before or after the owner checks the Oracle demo | before / after                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | **after**, so fixes found in the demo are on the branch first                                                                                                                   |
| D4  | `CHANGES-FOR-MAIN.md` after the release                | keep on the demo branches only / also copy to `main`                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | **demo branches only**; `main` gets release notes                                                                                                                               |
| D5  | Seed data on `main`                                    | keep `main`'s `seed-demo.js` / add a small HMS sample (wards, beds, tests, medicines) for staging                                                                                                                                                                                                                                                                                                                                                                                                                     | **add a small HMS sample**, fictional and flagged for staging only, so the HMS pages can be tested on staging                                                                   |

## 7. Owner's decisions (2026-12-07)

| #   | Decision                                                                                                                                                                                                                                                                                                                                                                     |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **A**: keep P6/P7, add the per-hospital module switch, off by default for `nursing` and `clinical` until the legal/DPDP review (and clinical sign-off for P7)                                                                                                                                                                                                                |
| D2  | Left to the engineer: **one release**                                                                                                                                                                                                                                                                                                                                        |
| D3  | **Wait** until the owner has run `demo_for_oracle` on Oracle Cloud; fixes found there go into `demo_for_oracle` first                                                                                                                                                                                                                                                        |
| D4  | Each branch keeps only the documents that belong to it: `CHANGES-FOR-MAIN.md`, `DEMO.md` and the demo deployment guides stay on the demo branches; `main` gets release notes                                                                                                                                                                                                 |
| D5  | Add an HMS sample for **staging only** that works end to end and looks like a real hospital: fictional but realistic wards, beds, occupancy, tests, medicines with batches and expiry, bills and payments over several weeks. The seed refuses to run when `APP_ENV=production`, and a test proves it                                                                        |
| —   | Owner's order of work: (1) this release; (2) a cleanup plan (unused documents and files, merged branches, one repo kept tidy for several products); (3) check commands; (4) the owner runs them with several AI tools; (5) findings verified against the code; (6) the change path agreed. File cleanup waits until after this release; the checks run on the updated `main` |
