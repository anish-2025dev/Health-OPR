# Changes made on `demo2` to bring to `main`

`demo2` is the client demo; `main` is the product. Features are built and shown on `demo2` first,
then ported to `main` by cherry-picking **only the product commits**. This file is the porting
record: every round lists what to port and what is demo only.

| Round                                  | Status on `demo2`       | Port to `main`                         |
| -------------------------------------- | ----------------------- | -------------------------------------- |
| 1. 2026-11-24 test report and requests | done                    | **not ported yet** (sections 1–5b)     |
| 2. 2026-12-03 no "demo" wording        | done                    | nothing to port (demo only, section 7) |
| 3. 2026-12 HMS integration             | planned, phase by phase | each phase listed in section 8         |

**Commit rule from round 3 on:** product changes and demo-only changes never share a commit.
Product commits start with `demo2(port):`, demo-only commits (seed data, `DEMO.md`, Render, demo
switches) with `demo2(demo-only):`. List all port commits of a round with:

```bash
git log --reverse --format='%h %s' origin/main..origin/demo2 --grep='^demo2(port):'
```

# Round 1: 2026-11-24

This round fixed the owner's test report (`Suntek_Test_Report.xlsx`, 24 Nov) and the owner's
requests of the same day. It was built and tested on `demo2` (Render + Neon, fictional data).
**`main` goes to Oracle Cloud**, so every change below is listed as **port to main** or
**demo only (do not port)**.

No database migration was needed: permissions are defined in code
(`apps/api/src/modules/staff-access/permissions.js`), and everything else is code and seed data.

## How to bring it over

`demo2` = `main` + demo-only files. **Never merge `demo2` into `main`.** Port the product changes by
cherry-picking the commits below onto a feature branch from `main`, then open a pull request:

```bash
git checkout -b port/demo2-2026-11-24 origin/main
git cherry-pick 0cf21a9 79ef54b 57b871f c7f6ff0 7f44c44
```

Then bring the **product parts** of `9557b61` by hand (see section 1: only the web files). Skip
`14a961f` (demo seed). Where a cherry-pick touches a demo-only file (`apps/api/scripts/seed-demo.js`,
`demo-seed-more.js`, `demo-check-pages.js`, `DEMO.md`), keep `main`'s version of that file.

Before the pull request, as always:

```bash
npm run lint && npm run format:check && npm test && npm run build
```

```bash
npm run test:integration --workspace apps/api
```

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

- `e2e/tests/journeys.spec.js`: expects "₹5,000 a month" (whole rupees, B19). Port with section 5.
- **Secret scan (gitleaks) fails on every branch** since QA commit `670c03e`
  (`scripts/qa/sonar.sh`, branches `qa`, `feature/q*`, `chore/*`, …): it flags `curl -u admin:admin`,
  SonarQube's documented default login on a throwaway localhost server inside CI. Not a real
  credential. CI checks out all branches, so the finding breaks `demo2` and `main` too. Fix
  applied on `demo2`: `.gitleaksignore` with that one fingerprint. Add the same file on `main`
  and `qa` (or change the script to read the login from a variable) when you review it.

## 6. Demo data: demo only (do not port)

`apps/api/src/demo/daily-reset.js` has a `DEMO_SEED_VERSION`: when it changes, the next start
(deploy) reloads the demo instead of keeping the old data until 03:00 IST. Raise it with every
seed change on `demo2`.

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

# Round 3: 2026-12 HMS integration (in progress)

## 8. Hospital modules and employee profile

Source: `docs/roadmap/hms-integration-roadmap.md` (owner, 2026-12-06), from the prototype
`docs/reference/healthos-integrated-v2.1.html`. Built one phase at a time, each with its plan
approved first (`AGENTS.md`). Fill in the commits when a phase lands.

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

Migration numbers are the next free ones on both branches (both end at 32 on 2026-12-06). If
`main` adds a migration first, renumber the ported file before merging so the order is the same
everywhere.

**Port checklist for every phase:** cherry-pick its `demo2(port):` commits onto a branch from
`main`; run every check in `AGENTS.md`; copy the phase's lines from `docs/PROJECT_CONTEXT.md`,
`docs/api.md` and `README.md`; open a pull request into `main` for the owner.

# Branch `demo_for_oracle` (2026-12-07): demo only, never ported

`demo_for_oracle` = `demo2` + the files that run the same client demo on one Oracle Cloud VM:
`deploy/oracle/demo/` (compose, Caddyfile, api.Dockerfile, `.env.example`, scripts),
`docs/deployment/demo-for-oracle.md`, CI job `demo-oracle` and the branch in CI's push filter, a
blueprint test, and `.gitignore`/`.dockerignore` lines. **None of it goes to `main`** (or into
`demo2`). The only shared file touched is `deploy/oracle/scripts/make-db-certs.sh`: an optional folder
argument, default unchanged; not needed on `main`. New demo work reaches `demo_for_oracle` from
`demo2` by pull request, never the other way.
