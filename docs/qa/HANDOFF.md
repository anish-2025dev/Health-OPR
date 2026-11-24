# Handoff: Health-OPR QA work (state on 2026-11-24, after Q5)

Give this file to a new Claude session as its starting point. **The repository is the source of
truth.** If anything here disagrees with the code, `docs/PROJECT_CONTEXT.md` or `docs/qa/README.md`,
trust those and check with `git log`. This file lives in `docs/qa/HANDOFF.md` on `qa`.

## 1. What we are building

- **Product:** Suntek-HRS (HR, payroll, attendance) and Suntek-OPR (hospital outpatient operations):
  a multi-tenant SaaS for Indian hospitals.
  - Backend: Node 22, Express 5, PostgreSQL 17 with forced row-level security, and Redis.
  - Frontend: React 19 and Vite.
- **Owner:** Anish (GitHub `anish-2025dev`). The repository `anish-2025dev/Health-OPR` is private.
  - The GitHub account connected to Claude is `Negi270804` (Nikhil Negi), so PR merges appear under that name.
  - Every commit is authored as `Anish <206599248+anish-2025dev@users.noreply.github.com>` and keeps
    the `Co-Authored-By: Claude …` and `Claude-Session` trailers. Set this per repository with
    `git config user.name` and `git config user.email`.
- **Current work:** the **QA pipeline**: automated tests and checks, built phase by phase (Q0–Q9) on
  branch `qa`. Plus a **staging and release kit** for the final deployment on Oracle Cloud VMs.
- **Read first:**
  - `AGENTS.md` (the hard rules)
  - `docs/PROJECT_CONTEXT.md`
  - `docs/qa/README.md` (every QA phase in detail)
  - `docs/deployment/staging.md`
  - `docs/operations/release-process.md`

## 2. Branch rules (owner decisions)

| Branch                     | Role                                                                | Rule                                                                      |
| -------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `main`                     | The product. Deployed only on Oracle Cloud (VMs pending)            | Changes **only by pull requests the owner approves**. Never push directly |
| `demo2`                    | Client demo on Render                                               | **Never touch**                                                           |
| `main-before-qa`           | Backup of `main` before the first QA merge (`60e924b`)              | Never change                                                              |
| `qa`                       | QA work; staging deploys from it once the VM exists                 | Changed only by pull requests from feature branches. No force pushes      |
| `wip/q5-concurrency-tests` | Old unfinished Q5 draft, replaced by `feature/q5-concurrency-tests` | The owner can delete it                                                   |

**Workflow:** feature branch → checks from AGENTS.md → pull request into `qa` → watch CI and fix
until green → the owner merges. Do not open pull requests into `main` unless the owner asks.

**Owner's standing instruction (2026-11-24):** "complete all the steps one by one without my input",
using free tools only, keeping the repository private, and never touching `demo2`. Stop and ask only
for something **very important**: patient safety, privacy, payroll correctness, legal matters, or a
destructive or irreversible change.

## 3. Owner decisions

- **Tools:** free only.
  - No Snyk.
  - No CodeQL (paid on private repositories), so the project's Semgrep rules are extended instead.
- **SonarQube:** SonarQube Cloud free plan, with tests and fixtures excluded. Until the `SONAR_TOKEN`
  secret is added, CI runs a temporary SonarQube inside the job.
- **Dependabot:** weekly; npm, GitHub Actions, Docker and Compose; pull requests into `qa`.
  Security-update pull requests go to `main`, as GitHub requires.
- **What blocks CI:**
  - Dependency and configuration scans (Trivy) block on HIGH or CRITICAL.
  - The image scan blocks on HIGH or CRITICAL findings **that have a fix**, in images built here.
    PostgreSQL, Redis and unfixed findings are only reported.
- **Reminder:** owner review of the reported findings on **8 December 2026, 10:00 IST**. A scheduled
  reminder exists in the original session.
- **Tests and tools:**
  - Transaction and concurrency (ACID) tests use Vitest on real PostgreSQL, not pytest.
  - Knex is the only migration tool (ADR 0005).
- **Staging and releases:**
  - Staging is a permanent VM, separate from production, deployed automatically from `qa`.
  - Production is deployed by hand from a release tag on `main`.
  - Alerts go by GitHub email and Telegram. Staging shows a STAGING banner.

## 4. Done (each merged into `qa` by pull request, CI green)

| Phase  | What                                                                                                                                                                                 | Pull request                         |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| Q0     | CI runs on `qa`; `qa.yml`; `npm run qa:check-tests` (every unit test file in exactly one domain list)                                                                                | merged; Q0–Q2 reached `main` via #38 |
| Q1     | 35 Playwright browser journeys, with axe accessibility checks on every page                                                                                                          | #38                                  |
| Q2     | Web screen tests: 65 → 188 tests, web coverage 40% → 82%                                                                                                                             | #38                                  |
| S      | Staging and release kit: `DEPLOY_ENV`, releases tagged by commit, rollback, restore, `reset-staging.sh`, health checks, alerts, STAGING banner                                       | on `qa`                              |
| Fix    | CI `staging-kit` job: `sudo -E` was refused on the runner, so the job now uses `sudo env …`. The staging rehearsal passed for the first time                                         | #39                                  |
| **Q3** | Static security: Dependabot; Trivy (pinned image) for dependencies, Dockerfiles, Compose (custom rules in `.trivy/checks`) and images; 10 new Semgrep rules with examples; SonarQube | **#40**                              |
| **Q4** | Database: 30 pgTAP checks (RLS forced, keys, types, statutory rules, immutability guards); migration cycle test                                                                      | **#41**                              |
| Render | Oracle Cloud only: Render/Neon files removed from `qa`/`main`; `demo2` keeps its own Render files and is never touched                                                               | **#42**                              |
| **Q5** | Transactions and concurrency: 9 race tests and an atomic-rollback test; two idempotency bugs fixed (see `docs/qa/README.md`); durability test                                        | Q5 pull request into `qa`            |

### What Q3 changed in the product

All of this is on `qa`, and all of it was tested in CI.

- **Web images run as non-root.**
  - Caddy runs as uid 10001. `update.sh` and `rollback.sh` hand the certificate volumes to that user
    before each start (`web_volumes_owner` in `deploy/oracle/scripts/lib.sh`).
  - Caddy also has `skip_install_trust`.
  - The nginx image is now `nginx-unprivileged`, listening on port 8080.
- **Base images upgraded:** Caddy 2.8 → 2.11 and nginx 1.27 → 1.30, with `apk upgrade`. The old
  images had about 70–100 fixable HIGH/CRITICAL findings.
- **npm removed** from the API runtime image (its bundled packages had 10 HIGH findings).
- **Development Compose:** PostgreSQL and Redis now listen on `127.0.0.1` only.
- **Browser test fix:** the task journey waits for "Put on hold" before "Send for review" (a timing
  race). This also revealed a small **product bug**: if "Send for review" is tapped while "Start" is
  still saving, the completion form closes. Not fixed, because QA changes tests only. Owner to decide.

### Findings reported to the owner (no action taken)

- **SonarQube's first in-CI report:**
  - About 40,400 lines analysed; the quality gate passed; coverage 43% (unit and screen tests only).
  - 92 issues, mostly "sort() without a compare function".
  - The payroll S930 finding is a false positive.
  - The two `Math.random` uses are fallbacks for request IDs only.
- **Two tables with `organization_id` but no forced RLS:** `patient_account_clinics` (ADR 0009) and
  `platform_audit_logs`. Both are platform-level by design and pinned as named exceptions in
  `apps/api/tests/db/01_schema.sql`.

## 5. Q5 (transactions and concurrency): done

See `docs/qa/README.md`, section "Transactions and concurrency (Q5)". The tests found two product
bugs, fixed in the Q5 pull request: booking retries during a running request got an error, and
parallel claim retries got a 500 (and a claim key could return another employee's claim).

## 6. Remaining phases (from `docs/qa/README.md`)

| Phase | Scope                                                                                                             |
| ----- | ----------------------------------------------------------------------------------------------------------------- |
| Q5    | Transactions and concurrency: **done** (section 5)                                                                |
| Q6    | API contract: **done** (OpenAPI for the critical flows, contract test, Newman in `qa.yml`)                        |
| Q7    | Performance: **postponed** (owner, 2026-11-24) until the Oracle staging VM exists; never against production/demo2 |
| Q8    | Runtime security: **done** (ZAP signed-in API scan + passive scan of the production-like stack, in `qa.yml`)      |
| Q9    | QA gate: **done** (one `QA gate` check per pull request; no duplicate runs after merges)                          |

After Q9, or when the owner decides, a pull request from `qa` into `main`, reviewed by the owner.

**Scope advice (2026-11-24):** Q6 in reduced scope first (OpenAPI for the critical flows, Newman
against the CI stack). Q7: only a small k6 smoke baseline against the throwaway CI stack until the
Oracle staging VM exists; load, stress and spike tests never run against production or the `demo2`
demo. Q8 after Q6 (ZAP uses the Q6 spec). Q9 last; making the gate a required check is an owner
setting in branch protection.

## 6b. Environments (owner, 2026-11-24)

- Target environments: **dev** (local / Codespaces), **QA = staging** (Oracle VM, deployed from
  `qa`), **production** (Oracle VM, release tags on `main`). The VMs do not exist yet.
- Only live deployment today: the `demo2` demo on Render
  (`https://healthos-demo2-api-6m1j.onrender.com`). `main` is not deployed on Render.
- GitHub Settings → Environments shows many `<branch> - <Render service>` entries. Render's GitHub
  integration writes them, not our workflows. All except the live demo2 services are old and unused
  (`demo - healthos-demo-*`, the `-iqs4` duplicates, `main - healthos-demo2-*`). The owner can delete
  them there and remove the unused services in the Render dashboard.
- Proposed, awaiting the owner: add deliberate GitHub environments `staging` and `production`
  (production needing approval) to the deploy workflows.

## 7. Owner actions still pending

- **Require the `QA gate` check** (GitHub → Settings → Branches → add a rule for `qa` and for `main` →
  "Require status checks to pass before merging" → search `QA gate`).
- **Actions minutes:** check usage under Settings → Billing (free private allowance: 2,000 a month).
- **Branches to delete (all merged into `qa`):** `feature/q3-static-security`,
  `feature/q4-database-tests`, `fix/staging-kit-ci-env`, `staging-kit`,
  `chore/oracle-only-deployment`, `wip/q5-concurrency-tests` (and `feature/q5-concurrency-tests`
  once merged). The session's git access cannot delete branches.
- **SonarQube Cloud:** set it up and add the `SONAR_TOKEN` secret, following
  `docs/qa/sonarqube-cloud.md`. Organization `anish-2025dev`, project `anish-2025dev_Health-OPR`,
  Automatic Analysis turned off.
- **Dependabot:** turn on alerts and security updates in the repository settings. Dependabot starts
  once `.github/dependabot.yml` reaches `main`.
- **Oracle Cloud:**
  - Switch to Pay As You Go with a budget alert.
  - Create two Arm VMs (production and staging), reserve their IP addresses and add four DNS records.
  - Create the `deployer` user on each VM.
- **GitHub secrets and variables:**
  - `STAGING_SSH_HOST`, `STAGING_SSH_KEY`, `STAGING_SSH_KNOWN_HOSTS`
  - `STAGING_APP_URL`, `STAGING_PATIENT_URL`
  - The matching `PRODUCTION_*` values
  - `PRODUCTION_DEPLOYERS`
  - `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`
- **Undecided:**
  - How long database backups are kept.
  - Whether to fix the task-form product bug (section 4).

## 8. Checks before any pull request (AGENTS.md)

```bash
npm run lint && npm run format:check && npm test && npm run build && npm run qa:check-tests
npm run test:integration --workspace apps/api    # needs PostgreSQL and Redis (make up)
npm run e2e
npm run qa:db-tests                              # needs pgTAP and pg_prove locally
```

Also run `shellcheck` on `deploy/oracle/scripts` and `scripts/qa`, and `actionlint` on the workflows.

**Last results (2026-11-24, on `qa` after Q4):**

| Check                         | Result |
| ----------------------------- | ------ |
| API unit tests                | 225    |
| Web tests                     | 188    |
| API integration tests         | 371    |
| pgTAP checks                  | 30     |
| Browser journeys              | 35     |
| Rule tests (`semgrep --test`) | 11/11  |

All passed, and all CI jobs were green on PR #41.

**Container notes:** the cloud container has no Docker daemon. Local PostgreSQL 16 and Redis were
started by hand (data in `/var/tmp/healthos-pg`). Anything that needs Docker is proven only by CI:
images, the stack rehearsals, Trivy images and the temporary SonarQube.
