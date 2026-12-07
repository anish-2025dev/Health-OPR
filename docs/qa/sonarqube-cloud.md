# SonarQube Cloud set-up (owner, once)

QA Q3 analyses the code with SonarQube. Until the steps below are done, the `sonar` job in
`.github/workflows/qa.yml` starts a temporary SonarQube inside CI and reports in the job summary and the
`sonar-report` file. Once the `SONAR_TOKEN` secret exists, the same job sends the analysis to SonarQube
Cloud instead, where results, history and pull-request comments are kept. Nothing else changes.

The repository stays private. The free plan analyses private projects up to **50,000 lines of code**;
this project, with tests and fixtures excluded (`sonar-project.properties`), was about **40,000 lines**
in November 2026. Check the figure on SonarSource's pricing page when you sign up, because plans change.

## Steps

1. Go to <https://sonarcloud.io> and choose **Log in with GitHub**, using the `anish-2025dev` account.
2. **Create an organization** → **Import an organization from GitHub** → choose the personal account
   `anish-2025dev`. When GitHub asks where to install the SonarQube Cloud app, choose **Only select
   repositories** → `Health-OPR`.
3. Choose the **Free** plan. Keep the organization key **`anish-2025dev`**. If SonarQube Cloud gives a
   different key, add it as a repository variable `SONAR_ORGANIZATION` (GitHub → Settings → Secrets and
   variables → Actions → Variables).
4. **Analyze new project** → tick `Health-OPR` → **Set up**. The project key must be
   **`anish-2025dev_Health-OPR`** (the default). If it differs, tell Claude so `sonar-project.properties`
   is changed to match.
5. For "new code", choose **Previous version** (the default) unless you prefer a number of days.
6. **Turn off Automatic Analysis**: project → **Administration → Analysis Method** → switch off
   "Automatic Analysis" and pick **GitHub Actions**. CI does the analysis (with coverage); both cannot
   run at once.
7. Create the token: when the GitHub Actions tutorial shows a `SONAR_TOKEN` value, copy it (or create
   one under **My Account → Security → Generate Tokens**).
8. In GitHub: **Health-OPR → Settings → Secrets and variables → Actions → New repository secret**,
   name `SONAR_TOKEN`, paste the value. Never put the token anywhere else.
9. Optional: project → **Administration → Branches and Pull Requests** → set the long-lived branches
   pattern to `(main|qa)` so `qa` keeps its own history.

The next push or pull request to `qa` then analyses on SonarQube Cloud. If that job fails with a
message about the plan (for example branch analysis not being available on the free plan, or the
line limit), remove nothing: delete the `SONAR_TOKEN` secret to go back to the in-CI server and tell
Claude the message.

## What is analysed

- `apps/api/src`, `apps/api/scripts`, `apps/web/src`, `scripts`, `deploy/oracle`.
- Excluded: every test file (`*.test.js`, `*.test.jsx`, `*.spec.js`), `apps/web/src/test/**`, all
  `fixtures` folders, build output, coverage, `node_modules`, and the server's real settings.
- Coverage comes from the API unit tests and the web screen tests (lcov). Deployment scripts and
  migrations are excluded from the coverage figure.
- The quality gate is **reported, not enforced** for now. After the two-week review the owner decides
  whether a failed gate should fail CI.
