# Repository cleanup plan (after the 2026-12-07 release)

Status: **approved by the owner on 2026-12-07**, being carried out one pull request into `qa` at a
time. Owner answers: delete the listed branches; keep `demo2` as it is (still deployed and used by
testers); approve the docs list and the renames; SonarQube and the Semgrep registry rules stay report
only; the contrast fix may change colours. Branches are deleted only from the approved list, each kept
as an `archive/<name>` tag first.

Facts are from `main` at `2725e9c` (the release merge), checked on 2026-12-07.

## Summary

| Area                       | Found                                                                                     | Proposal                                                   |
| -------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Branches                   | 29 on GitHub; 23 fully contained in `main`; 3 open Dependabot PRs, 2 of them already done | Keep `main`, `qa`, `demo_for_oracle`; archive-tag the rest |
| Docs                       | 60 `.md` files; 24 not linked from anywhere; stale references to deleted files            | ~27 files to remove or merge; fix the references           |
| Leftover files             | 1 old HTML reference page; "demo" names on code that `main` really uses                   | Remove the page; rename for clarity (no behaviour change)  |
| Tests (integrity audit)    | No skipped or deleted tests; 14 files changed assertions in the release                   | 11 follow owner decisions; 3 loosened → tighten; 1 doc fix |
| Checks that do not fail CI | Semgrep registry rules, SonarQube gate, production monitor smoke step                     | Owner decides: keep as reports, or make them fail CI       |

## Phase 1: branches

### 1a. Delete after an `archive/<name>` tag: fully contained in `main`

All of these point at commits already in `main`'s history, so deleting them loses nothing.

| Branch                                                                                                 | What it was                                     |
| ------------------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| `release/from-demo`                                                                                    | the 2026-12-07 release (PR #83, merged)         |
| `fix/migrations-test-drop`                                                                             | test fix (PR #85, merged)                       |
| `feature/hms-p0-foundation` … `feature/hms-p8-intelligence` (9 branches)                               | HMS phases, merged into the demo, now in `main` |
| `feature/hms-demo-density`, `feature/main-port-audit`, `feature/theme-glass`, `feature/role-analytics` | demo features, now in `main`                    |
| `docs/handoff-pause-2026-11-24`                                                                        | pause hand-off note (merged)                    |
| `main-before-qa`                                                                                       | safety copy of `main` from 2026-11-23           |

### 1b. Close the pull request, then delete

| PR / branch                                                  | Why                                                      |
| ------------------------------------------------------------ | -------------------------------------------------------- |
| #77 `dependabot/github_actions/qa/actions/checkout-7`        | `main` and `qa` already use `actions/checkout@v7`        |
| #66 `dependabot/github_actions/qa/actions/upload-artifact-7` | `main` and `qa` already use `actions/upload-artifact@v7` |

### 1c. Owner decides

| Branch                               | Contents                                                                                                           | Recommendation                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| #78 `dependabot/npm…minor-and-patch` | 17 npm minor/patch updates into `qa`                                                                               | **Keep**; review and merge as a normal dependency PR after this cleanup        |
| `docs/release-from-demo-plan`        | the release plan and decisions D1–D5 (2 commits, not in `main`)                                                    | Archive-tag and delete: the release is done and D1–D5 are in `PROJECT_CONTEXT` |
| `claude/elegant-feynman-99xbsu`      | architecture package (blueprint, spec, roadmap, ADRs 0012–0023, PDFs) and a `CLAUDE.md` (3 commits, not in `main`) | Use it as input for Phase 5, then archive-tag and delete                       |
| `demo_for_oracle`                    | the client demo; everything in it is now in `main`                                                                 | Keep while the client demo runs; delete when the demo ends                     |
| `demo2`                              | frozen reference of the old Render demo                                                                            | Turn into the tag `archive/demo2` and delete (only if you lift the freeze)     |

## Phase 2: documentation (decision D4: each branch keeps only its own docs)

### 2a. Remove or merge into the current docs

| Files                                                                                                                                                                                                                                                                                 | Why                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `docs/audit/` (14 files, 2026-11-21/22)                                                                                                                                                                                                                                               | audit of the system as it was before the restructuring; superseded. Move the still-true facts into `PROJECT_CONTEXT`                                         |
| `docs/IMPLEMENTATION_PLAN.md`                                                                                                                                                                                                                                                         | the original build plan; every phase is done                                                                                                                 |
| `docs/qa/HANDOFF.md`                                                                                                                                                                                                                                                                  | hand-off at the 2026-11-24 pause; nothing links to it                                                                                                        |
| `docs/architecture/`: `overview`, `platform-control-plane`, `security-baseline`, `security-review`, `suntek-ecosystem-phase-0-audit`, `suntek-mgt-architecture`, `suntek-ops-architecture`, `target-deployment-topology`, `migration-plan-and-risk-analysis`, `integration-contracts` | 10 overlapping files, most unlinked and written before the release. Replace them with **one** current `docs/architecture/README.md`; keep `tenancy-model.md` |
| `docs/roadmap/hms-integration-roadmap.md`                                                                                                                                                                                                                                             | HMS P0–P8 are built and released; keep one `docs/roadmap.md` for what is next                                                                                |
| `docs/reference/healthos-integrated-v2.1.html`                                                                                                                                                                                                                                        | old reference page                                                                                                                                           |

### 2b. Fix what stays

- **Broken references:** `AGENTS.md`, `PROJECT_CONTEXT` and the HMS roadmap still name `CHANGES-FOR-MAIN.md`, `DEMO.md` and the
  `DEMO2_AUDIT` file, which are no longer on `main`. `PROJECT_CONTEXT` mentions Render or Neon 31 times; the product runs on
  Oracle Cloud only.
- **A contradiction:** the decisions table in `PROJECT_CONTEXT` still says "owners do **not** approve loans" (2026-11-21), but
  the 2026-11-24 decision, the code and the tests say the owner approves loans above HR's limit. Update the table.
- **`PROJECT_CONTEXT.md` (1,044 lines):** keep the current state and the decisions; replace the dated history blocks with
  one short "decision log" section.
- **Keep as they are:** `README.md`, `AGENTS.md`, `docs/api.md`, `docs/adr/`, `docs/requirements/`, `docs/deployment/`,
  `docs/operations/`, `docs/qa/README.md`, `docs/qa/sonarqube-cloud.md`, the spec JSON, and the READMEs inside `apps/`.

Result: about 60 → 33 Markdown files, every one linked from `README.md` or `AGENTS.md`.

## Phase 3: leftover files and names in the code

No behaviour changes in this phase.

- **"demo" names on code that `main` really uses.** `core/demo.js`, `components/DemoCode.jsx` and
  `tests/integration/demo-codes.test.js` are the staging feature that shows sign-in codes on screen. `seed-demo.js`,
  `demo-seed-more.js`, `demo-seed-hms.js` and `demo-check-pages.js` create and check the fictional sample hospital.
  Rename them to "staging codes" and "sample hospital" (`seed:sample`), so nobody mistakes them for client-demo code.
  `no-demo-runtime.test.js` keeps guarding the real demo-only features.
- **Neon in comments.** `knexfile.js` and `core/db.js` mention Neon's pooler; reword them for PostgreSQL on Oracle.
  Migrations are never edited, even where a comment says `demo2`.
- `deployment-blueprint.test.js` names `render.yaml` only to check that it stays absent. Keep it.

## Phase 4: test integrity audit

The concern was that tests were changed just to get a merge through. What was checked on `main`:

- `.skip`, `.only`, `.todo`, `fixme`: **none**.
- Deleted test files in the release: **none**.
- Coverage floors: **never lowered** (API 78/75/78/64, web 78/76/70/66, since 2026-11-21).
- Every test assertion the release removed or changed (14 files).

### 4a. Changed because an owner decision changed the behaviour (correct; no action)

| Test                                                       | Change                                                                     | Decision                                      |
| ---------------------------------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------- |
| `agreements.test.js`                                       | the admin no longer sees agreements                                        | 2026-11-24: agreements are owner-only         |
| `entitlement-gate.test.js`                                 | a product never bought answers 404, not 403                                | 2026-11-24: products not bought are invisible |
| `loans-finance.test.js`, `Workforce.test.jsx`              | the owner may approve loans above the HR limit                             | 2026-11-24                                    |
| `security-and-vulnerability.test.js`                       | owner-only powers; clinical authorship for doctors only; more checks added | 2026-11-24 and HMS P7                         |
| `task-review.test.js`                                      | deadlines can no longer be set in the past                                 | 2026-11-24: task dates not before today       |
| `App.test.jsx`, `Employees.test.jsx`, `Workforce.test.jsx` | menu names; technical status only in the platform console                  | 2026-11-24 grouped menu; report B04           |
| `money.test.js`, loan texts                                | whole rupees shown without ".00" (paise still shown)                       | round-1 fixes                                 |
| e2e `auth`, `platform`                                     | users land on their role's home page                                       | 2026-11-24: role-based first page             |

### 4b. Loosened. Tighten them (Phase 4 PR)

| Test                                                           | What was loosened                                                                       | Fix                                                                                      |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `apps/web/src/app/Surfaces.test.jsx`                           | `getByRole` → `getAllByRole(...).length > 0` for the Employees/Attendance/Payroll links | assert the exact number of links (menu + breadcrumbs), or scope to the menu              |
| `e2e/tests/users.spec.js`                                      | after first sign-in, only "signed in and not on /login" is checked                      | assert the nurse's exact home page                                                       |
| `e2e/support/fixtures.js`: `KNOWN_ISSUES = ['color-contrast']` | 128 elements on 7 pages fail WCAG AA contrast and do not fail the test                  | done: measured mid-animation; axe now waits, the list is empty (no colour change needed) |

### 4c. Real test bugs found and fixed this week (keep)

- Leave race test: read the wrong leave year from about 8 December (PR #83).
- Nursing audit check: searched metadata holding random UUIDs for "118", failing about 1 run in 70 (PR #88).
- Migrations test: could not drop its database while autovacuum ran (PR #85).
- Staging release rehearsal: deployed the old release onto the new schema (PR #83).

### 4d. Still open

- The nursing integration test "out-of-range readings are flagged" failed once locally and then passed. Find the root
  cause; "flaky" is not one.

### 4e. Checks that report but do not fail CI (owner decides)

| Check                                          | Today                                                | Option                                                |
| ---------------------------------------------- | ---------------------------------------------------- | ----------------------------------------------------- |
| Semgrep registry rules (`ci.yml`)              | report only; the project's own Semgrep rules do fail | keep as a report (registry rules are noisy)           |
| SonarQube quality gate (`scripts/qa/sonar.sh`) | report only, as documented in `docs/qa/README.md`    | make a failed gate fail CI once the baseline is clean |
| Production monitor smoke step (`monitor.yml`)  | does not fail the job; it opens an incident instead  | keep (correct for a monitor)                          |

## Phase 5: one repository, several products (separate plan, after Phases 1–4)

Goal: Suntek-HRS (HR), Suntek-OPR (hospital) and later retail or factory products in **one repository**, as one
modular monolith with clear product boundaries, and the option of a separate database per product later.

1. Folders: `apps/api/src/modules/{core,hrms,health}` (core = identity, organizations, subscriptions, audit, notifications),
   each product with its own migrations folder and test list. The test lists `test:mgt`, `test:ops` and `test:platform` already split this way.
2. A lint rule: a product imports only from `core`, never from another product.
3. Use the ADRs on `claude/elegant-feynman-99xbsu` (0012 hybrid modular monolith, 0014 schema per context, 0013 outbox) as
   input; adopt only what is needed now.
4. A new product such as retail starts as `modules/retail` with its own migrations and gate code, reusing `core`.

The detailed plan (files, migration order, tests) comes for approval after the cleanup.

## Order of work

| Step | Pull request into `qa`                                                        | Needs from the owner                     |
| ---- | ----------------------------------------------------------------------------- | ---------------------------------------- |
| 1    | none (GitHub only): archive tags, delete branches, close #77 and #66          | approval of the lists in Phase 1         |
| 2    | `chore/docs-cleanup`: Phase 2                                                 | approval of the file list                |
| 3    | `chore/sample-names`: Phase 3                                                 | approval of the new names                |
| 4    | `test/tighten-assertions`: Phase 4b and the nursing root cause                | none                                     |
| 5    | `fix/contrast`: the colour fixes, then `color-contrast` leaves `KNOWN_ISSUES` | approval of the colour changes (visible) |
| 6    | Phase 5 plan document                                                         | review                                   |

Then `qa` → `main` as usual. After the cleanup, the owner runs the check commands on the clean `main` with several AI
tools, and the findings are verified here before any change.
