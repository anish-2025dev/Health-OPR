# HealthOS: complete project context

**Read this first.** It is the single source of truth for what HealthOS is, what has been built, the
decisions taken and why, and where everything lives. It is written from the code and Git history, not
from memory. If this file and the code ever disagree, **the code wins**: fix this file in the same
change. Update it whenever a feature, decision, setting or deployment fact changes.

**Last checked against the code:** 2026-12-07, `main` after the release from the demo (PR #84).

## 0. Current state

- **Branches and process (owner, 2026-12-07).** `main` is the product; `qa` is staging. Work goes on a
  feature branch → pull request into `qa` → pull request `qa` → `main` → release tag → manual
  production deploy (`docs/operations/release-process.md`). Client demos live on their own branches
  and are **never merged into `main`**, and `main` is never merged into them:
  - `demo_for_oracle`: the client demo on one Oracle Cloud VM (fictional data, nightly reset).
  - `demo2`: the earlier demo on Render, **frozen** (not updated), still deployed and used by testers.
  - Demo-only code (nightly wipe, shared-login protection, every code on screen, demo login panel)
    never enters `main`; `apps/api/tests/no-demo-runtime.test.js` fails if it does.
- **Release 2026-12-07 (PRs #83–#85).** Everything built on the demo branches came to `main` in one
  release: hospital operations HMS P2–P8 (visits and inpatient care, billing, pharmacy, lab and
  radiology, nursing station, consultation notes and prescriptions, hospital intelligence), role
  analytics dashboards, the glass theme and the round-1 fixes, with migrations 33–40.
- **Nursing and clinical notes are off for every hospital (decision D1).** A Suntek platform admin
  switches them on per hospital (platform console "Modules" card, migration 40,
  `subscriptions/modules.js`) only after a legal/DPDP review, and for clinical notes also clinical
  sign-off. While off, their permissions are removed and their routes answer `403 MODULE_DISABLED`.
- **Sample hospital (decision D5).** `npm run seed:sample` creates a fictional hospital with six weeks of
  hospital data: in development, on staging with `-- --allow-deployed`, and **never in production**
  (`scripts/seed-guard.js`).
- **Deployment: Oracle Cloud only** (`deploy/oracle`): staging from `qa`, production from release tags
  on `main` (§12). Staging deploys only once the repository variable `STAGING_SSH_HOST` and its
  secrets are set (`docs/deployment/staging.md`); until then a merge into `qa` deploys nothing.
  The final deployment starts from a new, empty database. No Render or Neon configuration remains in
  the repository; a test fails if it returns.
- **QA pipeline** (`docs/qa/README.md`; every pull request is judged by one `QA gate` job): unit tests
  split by product (`test:mgt`, `test:ops`, `test:platform`), integration tests against PostgreSQL 17
  and Redis 7 (tenant isolation, RLS, concurrency, migrations up/down, OpenAPI contract), pgTAP schema
  and guard checks, Playwright journeys with axe accessibility checks, Newman, Semgrep, Trivy,
  gitleaks, OWASP ZAP and SonarQube. SonarQube and the Semgrep registry rules report only (owner,
  2026-12-07). Performance tests (Q7) wait for the staging VM.
- **Measured 2026-12-07** (release branch): lint and format clean; API unit 314, web unit 299,
  integration 551, pgTAP 30, Playwright 35, all passing; builds pass.
- **Open items:** §13. The repository cleanup after the release is done (2026-12-08; the approved
  plan, `docs/operations/cleanup-plan.md`, is in git history).

### Decision log (most recent first; details in §3 and §8)

- **2026-12-13** (branch `demo_for_oracle` only) The owner chose to rebuild the client demo from
  `qa` (M5–M8 and the QR registration fix) so the new code can be seen before `qa` → `main`: a
  one-time exception to "never merge between demo and product", recorded in AGENTS.md rule 5. The
  demo-only parts (`apps/api/src/demo/*`, demo login panel, `deploy/oracle/demo`, DEMO.md) are back
  on the new folder layout; the nightly reset runs `scripts/seed-sample.js`; the "every code on
  screen" switch (`DEMO_ALL_CODES`) is now `allCodesOnScreen` in `core/staging-codes.js`. The Render
  files stay removed. Two sample-seed fixes found on the way also belong on `qa` (see
  CHANGES-FOR-MAIN.md): a sample leave never crosses 31 December (the API refuses it, so the reset
  failed from mid-December), and past payroll runs are made for the branch, because branch-limited
  payroll managers see only their branches' runs since M1b.
- **2026-12-12** M8: a fictional third product that exists only in the tests
  (`apps/api/tests/proof-product/`) is added the way a real one is: its own folder plus one entry in
  `CATALOG_ENTRIES` (`apps/api/src/products/catalog.js`, data only) and one loader line in
  `registry.js`, its own migration and RLS table. It works
  with all products in one process and alone (`PRODUCT_MODE=proof`), and a test checks the
  production catalog never contains it. Real processes per mode run side by side and every route in
  the snapshot is checked against the path-to-product map (`tests/integration/route-map.js`). The
  checklist for a new product is `docs/architecture/adding-a-product.md`.
- **2026-12-12** Receptionists reach the clinic QR page again (owner request): the "Patient
  privacy" menu item shows with `patients.manage`, the page's own rule, as in the old OPR-only
  menu. M6e had moved that build onto the shared menu, which used `privacy.manage`, so reception
  lost the way to the QR code patients scan to register without typing the hospital code. They
  still see only the "Family links" and "Clinic QR page" tabs.
- **2026-12-12** M7 (D4): the platform console calls an organization a "client" (list, onboarding,
  detail), because a client can be an HRS-only company; platform API messages say "Client not
  found". Hospital-only places (module switches, Suntek-OPR, patient site) keep "hospital". URLs
  are unchanged.
- **2026-12-12** M6f: builds, the CI test and build matrices and the test-list check come from the
  API product catalog (`scripts/products.js`); the web product list is generated from it by
  `vite.config.js` (`virtual:web-products`, `virtual:web-routes`), so a product's own build holds
  only that product. `build:mgt` and `build:ops` are replaced by `node scripts/products.js build`.
- **2026-12-12** M6e: the hand-written HRS-only and OPR-only route trees are removed. Every web
  build runs the same staff app (`App build="app" | "mgt" | "ops"`) with pages, guards and menu
  from the registry and the page-permission table; the single-product builds keep their own name
  and flat menu (manifest `shell`).
- **2026-12-12** M6d: each product's pages are listed in `apps/web/src/products/<key>/routes.jsx`;
  the combined app builds their routes with `shell/product-routes.jsx`, and each page's guard is
  its row in the M6a page-permission table. No URL or guard changed.
- **2026-12-15** (owner requests on phone layout): the **Profile menu closes** on a click outside
  it or on Escape (focus returns to its button), like other apps, and its panel is solid rather
  than see-through. While the phone menu or a side panel is open, the **page behind it does not
  scroll**. On phones the account button shows **only the initials** ("Profile" stays in its name
  for screen readers). The platform console's header puts Sign out on the first row on phones.
  **Small buttons and card links are at least 44 px tall on phones** (36 px and 20 px before);
  from the `sm` width up they keep their compact size. A branch's **"Use my current location"**
  worked on the demo when the browser allowed location; when location is blocked it now says how to
  allow it (before: only "Location permission was denied.").
- **2026-12-15** (role-by-role review; owner decisions D3–D6 the same day): the employee form
  fills its manager and login selects only after their lists load. On phones the theme switch is
  in the Profile menu, the queue shows each patient's next step (other actions under "More"), and
  long lists start short (leave 10, bills 25, a doctor's recent notes 5) with a one-line count;
  a doctor's unsigned notes come first. The owner's "Waiting for you" shows 3 and counts the rest
  by type. The nursing station puts out-of-range patients first and folds calm ones to one line;
  **nurses land on the nursing station** (manifest `firstPages` takes an optional `when(auth)`).
  My attendance lists days up to today only (corrections stay on week offs and holidays, since
  staff may work them). Managers see **"My team today"** on Waiting for me (`GET /attendance/team`
  adds `today`; manifest slot `approvalsCards`). Leave decisions stay one at a time (D6) with a
  shorter "Ask a question" and one reply form at a time. **Reports** (D3) replaces the Analytics
  menu item: one row of tabs (Hospital, Clinic, Workforce, in the address); whoever opens Reports no
  longer sees a separate Hospital intelligence item (manifest slot `reportTabs`). The employee page
  links to the person's attendance month and back. **HR managers read payroll** (D1: salaries,
  runs, payslip downloads; never prepare, approve or pay) for the same branches as their HR role,
  organization-wide HR for every branch; a payroll manager's own HR role never widens what they may
  change (`payrollScope`). **Finance** gets a read-only **Money overview** (D2, `/money`): hospital
  collections and outstanding bills, payroll per month, totals only for its branches (shared
  permission `finance.totals`; `GET /analytics/money/hospital` and `/analytics/money/payroll`). D4 (09:40 on a 09:00 shift is a half day) and D5
  (a late patient can still be checked in and seen) needed no change.
- **2026-12-14** (owner decision): working days between an employee's joining date and the day the
  record was added (`employees.created_at`, in the branch's time zone) are **not recorded**: no
  attendance data exists, so they are **unpaid (loss of pay) but never "absent"**, because absences
  can carry penalties (standing orders treat long or habitual absence as misconduct). Status
  `not_recorded` in the month view and daily register; payroll counts it as LOP. Approved leave still
  covers such a day, and HR can still mark a day in the register. The sample seed dates its
  employees' records from their joining date.
- **2026-12-14** (owner decisions after the end-to-end review): (1) a check-in **more than 2 hours
  before the shift starts** is allowed (emergencies, swapped shifts) but the employee confirms it
  first ("Your shift starts at 22:00. Check in anyway?") and HR sees the day as **outside shift**
  (`earlyMinutes`, `outsideShift` on every attendance day, computed from the stored first check-in
  and shift start; no new column; `OUTSIDE_SHIFT_EARLY_MINUTES` in `hr-attendance/calc.js`, not yet a
  setting). (2) A successful save is confirmed with a toast where a form showed nothing. (3) The
  consultation note asks "You have unsaved changes. Leave anyway?" before the tab closes or an in-app
  link is followed (the browser's own Back is not covered: BrowserRouter has no blocker), and always
  shows "Draft saved at <time>" or "Unsaved changes.". (4) The owner dashboard shows a "Finish
  setting up" checklist with warnings, e.g. a branch without an attendance location. (5) The doctor's
  login list puts Doctor-role users first; the hours editor labels each field.
- **2026-12-14** (owner decision): payroll **approved before its period ends** (e.g. on the 25th) no
  longer stops attendance for the rest of the month. The approval locks only the days before the
  approval date (branch time); later days are still recorded. That run paid them, so days that turn
  out unpaid (absent, half day, no check-out, reduced hours, not recorded, unpaid leave) are **listed**
  on the next month's run (`UNPAID_AFTER_APPROVAL` warning) for HR to adjust by hand; nothing is
  deducted automatically (owner's choice: "list only"). Before, the whole month locked and staff
  could not check in or out after an early approval (found in the end-to-end test).
- **2026-12-14** (owner requests on layout and downloads): HR can **export one employee's
  attendance month** as CSV (`GET /attendance/export?month=&employeeId=`, from the employee's
  attendance page) and download **one employee's payslip** from an approved payroll run with a clear
  "Download payslip" button. The account circle at the top right says **"Profile"** and opens a menu
  with the person's profile ("My profile & shifts" for employees, moved out of the side menu; a new
  "My profile" page at `/account/profile` for staff without an employee record), change password and
  sign out. Long pages show **one section at a time in tabs** kept in the address (`?tab=`): Leave
  (Requests, Calendar, Balances, Settings), Loans & claims (Requests, Reports, Loan settings), Change
  requests (Shift, Profile) and My attendance (This month, My correction requests). The owner
  dashboard's **month sections are short summaries** that open in place ("Show details"; printing
  shows them all). **Waiting for you** rows show the reason, when it was asked, the approval step,
  the leave days left after the request, and corrections as a plain sentence ("Asks to set check-out
  to 17:30 on 28 Nov; check-in stays as it is"). Long lists (pharmacy medicines, patients,
  admissions, audit log) show **25 rows and "Show more"**; search and filters are unchanged.
- **2026-12-14** (UI review refinements, batch 5; no owner decision needed, wording and
  accessibility only): a doctor's **My queue** row for a patient in consultation links to "Write
  note"; every layout has a **"Skip to content"** link and each page sets the browser tab title
  ("My profile · Suntek"); **Staff in today** says "Nobody checked in yet" before anyone is in;
  late arrivals read "3h 30m late"; counts read "1 day"/"3 days" instead of "day(s)"; empty task and
  change-request lists say what is empty; pharmacy says **"Usable stock"** for unexpired stock;
  the phone menu button names what its number counts; registering a patient confirms the new patient
  number; **page titles match their menu labels** (Reception & queue, Send messages, Loans &
  advances, Loans, advances & claims, Departments & shifts; the menu now says Loan payouts and My
  messages); a disabled "Book appointment" or leave "Send request" says what it is waiting for.
- **2026-12-14** (owner decisions on the clinic journey review): (1) staff of a **suspended
  organization** keep the sign-in message "This account is not active. Contact your admin." (no
  change). (2) The pharmacy offers **no Dispense on a fully dispensed prescription line** (dispensed
  quantity at or above the prescribed quantity); a part-filled line shows "Dispensed 4 of 10" and
  offers the rest. Lines without a prescribed quantity stay the pharmacist's call. The pharmacy API
  itself does not refuse a further dispense. (3) The **same person may enter and release a lab
  result** (no two-person rule: small labs often have one technician on a shift). The owner asked
  for this to be researched rather than decided: NABL (ISO 15189) puts review and release with the
  lab's **authorized signatory**, whose competence NABL verifies, and the Clinical Establishments
  rules say a report with a medical diagnosis or opinion is signed by a registered medical
  practitioner (MBBS or pathologist), while a numbers-only report in a basic lab need not be. So the
  control that matters is _who_ may release, not that it is a second person. The result card and
  the release question now name who entered the result. Not built: limiting release to users the
  hospital marks as authorized signatories; that needs the hospital's legal adviser and is open.
- **2026-12-12** M6c: the web registry (`apps/web/src/products/registry.js`, one manifest per
  product in `src/products/<key>/manifest.js`) gives the menu, first pages, product visibility,
  header items, approval sources and owner dashboard cards. Shared web code imports no product
  feature any more; the web boundary test has no exceptions. No screen changed.
- **2026-12-11** M6a (plan rule 5, decision 11): `apps/web/src/app/page-permissions.js` lists every
  staff page with who may open it and the permission of each action on it; a page's guard is the
  permission its main API call needs. `page-permissions.test.jsx` opens every page of every build
  (combined, HRS-only, OPR-only) by direct URL as a user who may and one who may not. Guards
  corrected where a build differed (**owner approved 2026-12-12**): combined app
  `/branches` and `/users` open with `branches.read` and `users.read` (menus unchanged), and
  `/attendance/employees/:id` needs `attendance.read` or being a manager; HRS-only build payroll
  setup, salaries and statutory open with `payroll.read`, employee details with `employees.read`,
  attendance requests with `attendance.manage` or being a manager, and analytics with
  `employees.read` and `attendance.read`.
- **2026-12-11** M5 (plan decisions 3 and 32): employee sign-in with a mobile code is an HRS sign-in
  method. Its code moves to `apps/api/src/products/hrs/modules/employee-sign-in/`, and HRS builds the
  OTP service. URLs, bodies and rate limits are unchanged; the routes are also served under
  `/api/v1/mgt/auth/employee/*`. **Behaviour change:** an organization that does not use HRS (never
  bought or cancelled) gets no code; the answer is the same as for an unknown company or number.
  Read-only HRS (suspended, expired) still signs in. A process that does not serve HRS
  (`PRODUCT_MODE=ops` or `platform`) answers 404. Owner, 2026-12-12: no organization without HRS used
  employee sign-in, so nobody loses access.
- **2026-12-09** M4 (API folders move, plan §6), one pull request per module family. M4a: shared
  modules (`agreements`, `audit`, `authentication`, `branches`, `organizations`, `platform`,
  `staff-access`, `subscriptions`, `platform.routes.js`) move from `apps/api/src/modules/` to
  `apps/api/src/shared/`. Only file paths and import lines change; Semgrep rule paths follow.
  M4b: HRS people and payroll (`device`, `hr-*`, `org-structure`, `otp`, `people-analytics`) move to
  `apps/api/src/products/hrs/modules/`, and `mgt.routes.js` becomes `products/hrs/routes.js`.
  M4c: HRS `tasks`, `messages`, `reminders` and `retention` move there too; with that, the
  "shared" reminders and retention modules, which only served HRS (C4, C5), are HRS code.
  M4d: OPR `clinic`, `patients`, `patient-accounts`, `notifications` and `whatsapp` move to
  `apps/api/src/products/opr/modules/`.
  M4e: the other OPR modules (`billing`, `clinical`, `encounters`, `intelligence`, `ipd`, `lab`,
  `nursing`, `pharmacy`, `role-analytics`) follow, `ops.routes.js` becomes `products/opr/routes.js`,
  and `apps/api/src/modules/` is gone (its README is now `apps/api/src/README.md`).
  M4f: product code no longer uses `withSystem` (the RLS bypass). Cross-hospital reads before a
  tenant is known go through nine named lookups in `apps/api/src/shared/system-lookups.js`, each
  one fixed query returning only its listed fields (tested). Patient-account tables have no RLS, so
  their queries use a plain transaction. **Owner decision 2026-12-09, known follow-up:** four
  lookups read product tables (`queue_entries`, `whatsapp_channels`, `whatsapp_inbound_events`,
  `claim_attachments`); this is a recorded exception in `tests/product-boundaries.test.js`. When
  HRS and OPR are separated into their own apps or databases, move each lookup into its product.
- **2026-12-09** M3 (plan M3a and M3b, decision 15): migrations 41 and 42. Role keys and module
  switches now point at catalogs (`roles`, `product_modules`) by foreign key instead of CHECK lists.
  No permission and no API response changed; what a role may do stays in code. The catalog holds
  14 roles (the plan said 15; the code has 14).
- **2026-12-09** M2c: product hooks. HRS adds the employee record to the signed-in context through
  its `authContext` hook (C2); a failing hook fails the request, as before. The platform console's
  employee and patient counts come from each product's `usage` counter (C6), each limited to 2
  seconds: a counter that fails or is too slow shows `null` for its own figure only. Analytics
  sections moved into their products (`people-analytics/sections.js`, `clinic/analytics.js`) with
  URLs unchanged (C3). Route, audit and role snapshots unchanged.
- **2026-12-09** Actions minutes: a CI run costs about 46 billed minutes on the private
  repository. Pull requests are opened as **drafts**, which run no CI job (`ci.yml`); marking one
  "Ready for review" starts the full run. The owner runs CI in a window (the repository made public
  for 1–2 hours) and merges afterwards. Related work is combined into few pull requests.
- **2026-12-15** (owner decision, Actions minutes): CI can run on the **owner's own computer** (a
  self-hosted runner). Every job in `ci.yml` and `qa.yml` runs where the repository variable
  `CI_RUNNER` says (`self-hosted`); without it, on GitHub's `ubuntu-latest`. Dependabot's runs, the
  uptime monitor and the production deploy always stay on GitHub's machines. A job hook
  (`scripts/ci/runner-job-hook.sh`) removes what each job leaves behind. Setup:
  `docs/ci/self-hosted-runner.md`; checked in `tests/static-security.test.js`.
- **2026-12-09** M2b: role files split per product. HRS and OPR permissions and roles live in
  `apps/api/src/products/<key>/permissions.js`, shared ones in `staff-access/shared-permissions.js`,
  combined by `src/products/roles.js`. No permission of any role changed.
- **2026-12-09** M2a: API product registry (`apps/api/src/products/`). Each product has a data file
  and an index (services, router, jobs); the registry mounts the routers, applies the product gate
  and builds only what `PRODUCT_MODE` serves. An unknown mode refuses to start; an HRS-only process
  no longer builds the OPR notifier and WhatsApp processor, and an OPR-only process no longer runs
  HRS jobs. No change in production (`all`); the route snapshot is unchanged.
- **2026-12-09** M1c: owner's access decisions (plan M1a notes 2–4). **Owner and admin roles cover
  the whole organization**: the API refuses them limited to a branch, and such a stored row grants
  nothing. **A payroll manager is limited to branches** (`BRANCH_ONLY_ROLES`): it must be assigned
  with a branch, sees and runs only those branches' payroll (`auth.payrollBranchIds`, separate from
  the general branch scope so other roles never widen it; HR reads payroll since D1, 2026-12-15), and cannot change configuration that
  applies to every branch (payroll settings, components, policies, statutory rules: owner/admin
  only, `hr-payroll/scope.js`). Payroll runs for the whole organization are owner/admin only. An
  organization-wide payroll manager assigned earlier stops working until a branch is assigned; a
  global payroll role may come later. **Patient website:** a hospital without Suntek-OPR is "not
  on our platform at the moment" for visitors (404, same as an unknown code); a patient who already
  joined still sees it and their history, with booking hidden (`servicesOpen: false`).
- **2026-12-09** Owner answers to the plan's questions (plan section 15): restore targets **RPO 24
  hours, RTO 8 hours** to start (daily backup copied off the server plus a timed, manually tested
  restore); **all patient-related information must be separable from HRS** later (records, phone
  numbers, sign-in codes, sessions, hospital links), so the patient-account tables are now OPR data,
  not shared (LEGAL: TO VERIFY by a lawyer whether separation is ever required); starting budget
  per API copy about **1 vCPU, 1 GB, at most 5 PostgreSQL connections**, applied when copies are
  split and raised with measured traffic. Patient data inventory: plan section 15a.
- **2026-12-09** M1b PR 2: roles follow products (R1, R2). Roles of products an organization does
  not use are not listed or assignable; existing assignments stay stored but grant nothing (no
  permissions, roles or branch scope) until the product is used again. `/auth/me` lists only used
  products. Closes the leak where an HRS-only company's Clinic manager could read the staff list.
- **2026-12-09** M1b PR 1: the product gate fails closed. A product missing from the catalog gives
  `503 PRODUCT_NOT_CONFIGURED` with an error log on staff, patient and WhatsApp paths (it was let
  through: finding G1); a database error stays an error. Dead `42P01` catch in doctors removed.
- **2026-12-09** M1a guard rails (tests only, nothing moved): boundary rules for imports, tables and
  `withSystem` (`apps/api/tests/product-boundaries.test.js`, web too); snapshots of routes with
  class and product, audit actions, role permissions, undocumented routes (may only shrink) and the
  database objects; a subscription-state matrix per route class; WhatsApp entry points; high-risk
  routes across organizations and branches, by root path and alias. Open questions they raised:
  plan section 7, "M1a notes".
- **2026-12-09** Multi-product plan approved (ADR 0012, `docs/architecture/multi-product-plan.md`,
  version 6, after three reviews: `docs/architecture/multi-product-reviews.md`). One repository, one
  API image, one database; products in their own folders behind a registry. Fixed first (M1b): the
  gate fails closed for a product missing from the catalog, permissions of roles from products a
  client does not use are switched off, and `/auth/me` lists only used products. Go-live gates for
  real data: tested restore meeting RPO 24 h / RTO 8 h, MFA for privileged accounts, the RLS bypass not
  switchable by the app's normal login, and the security review. Nothing implemented yet; M0 is docs
  only.
- **2026-12-07** D1–D5 for the release: nursing and clinical notes per hospital, off by default; one
  release; the owner tested the demo on Oracle first; each branch keeps only its own docs; a realistic
  sample hospital for staging, refused in production. No Undo on approvals (no approve endpoint can be
  reversed). Role analytics dashboards. SonarQube stays report-only.
- **2026-12-06** HMS P0–P8 built with fictional data; GST rates are effective-dated data per category,
  never constants (sample rates to be verified with a tax adviser); new roles `pharmacist` and
  `lab_technician`; dispensing medicine adds a line to the patient's open bill.
- **2026-11-24** Products never bought or cancelled are invisible (API 404, no menus); suspended stays
  view only. The admin has everything except the owner-only `owner.dashboard`, `agreements.manage` and
  `payroll.approve`, and cannot create admins. The clinic manager sees no HR data. **The owner
  approves loans above HR's limit.** Grouped menu, role-based first page, "Waiting for me" inbox,
  check in/out in the header, task start and deadline not before today (IST). Oracle Cloud only.
- **2026-11-23** `qa` branch and the QA programme (Q0–Q9); permanent staging VM separate from
  production; production deploys only from release tags.
- **2026-11-22** Product names Suntek-HRS (`SUNTEK_MGT`) and Suntek-OPR (`SUNTEK_OPS`); one Oracle
  Cloud Always Free VM with PostgreSQL on the same server.
- Earlier decisions: §3.

---

## 1. What HealthOS is

A multi-tenant SaaS for hospitals, clinics and nursing homes in **India**. One deployment serves many
hospitals ("organizations"), each completely isolated. It covers two halves:

- **Clinic side:**
  - patient registration (reception, patient website, WhatsApp);
  - family members on one phone, duplicate review, privacy notices and consent;
  - doctors and schedules, appointments, walk-ins, tokens, live queue, patient tracking link and
    waiting-room display;
  - clinic dashboard, analytics.
- **Staff side:**
  - employees and company structure;
  - attendance (geofence + SMS OTP), leave;
  - payroll from attendance, statutory rules, payslips;
  - messages to employees, workforce analytics.

Plus a **platform console** for the operator's own team to onboard hospitals.

Status: **build complete, not yet live**. Synthetic data only, until the legal, payroll and SMS items
in §13 are done and the Oracle deployment (§12) is running.

## 2. People, repository, deployment

| Item                | Value                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repository          | `github.com/anish-2025dev/health-opr`. **Branch `main`** = the product (feature branch → PR into `qa` → `qa` → `main` → release tag; owner merges). **`demo_for_oracle`** = the client demo; **`demo2`** = frozen reference. The original spec mentioned `Negi270804/Hlt-OPR`, which was inaccessible                                                                                              |
| Product owner       | The user in the build conversations (account owner of the repo)                                                                                                                                                                                                                                                                                                                                    |
| Hosting (final)     | **Oracle Cloud Always Free VM** (Mumbai or Hyderabad), Docker Compose from `deploy/oracle`: Caddy (HTTPS, both websites, `/api` proxy), API, PostgreSQL 17, Redis. Not created yet (owner action)                                                                                                                                                                                                  |
| Hosting (temporary) | None for the product. The client demos run from their own branches: `demo_for_oracle` (Oracle VM) and the frozen `demo2` (Render, used by testers)                                                                                                                                                                                                                                                 |
| Live API URL        | Product: not deployed yet (Oracle VMs pending). Demos: see their own branches                                                                                                                                                                                                                                                                                                                      |
| Live web URLs       | Product: none yet (Oracle VMs pending)                                                                                                                                                                                                                                                                                                                                                             |
| CI                  | GitHub Actions `.github/workflows/ci.yml`: lint, format, unit tests per product, all surface builds; services job (migrations, integration tests, readiness smoke); Playwright E2E; npm audit + Trivy + Semgrep (rules proven by examples); **gitleaks** secret scan; `deploy-kit` (production stack, backup, restore drill, Trivy image scan); `staging-kit`. `qa.yml`: test inventory, SonarQube |

## 3. Product decisions made by the owner (do not silently reverse)

| Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Where recorded                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Stack: "MERN-style" but **PostgreSQL** chosen over MongoDB (relational, RLS, money, transactions) → effectively PERN                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | ADR 0002, 0003                                                           |
| Deploy on **one Oracle Cloud Always Free VM, database on the same server** (owner, 2026-11-22; replaces the earlier Render + Neon plan)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `deploy/oracle`, `docs/deployment/oracle-cloud.md`                       |
| **Attendance**: no QR. Employee opens app → taps Check in → server verifies phone location inside branch radius (**default 10 m**, per branch) → SMS OTP to the employee's own mobile → saved only if **both** pass. First mark = in, second = out                                                                                                                                                                                                                                                                                                                                                                                                                                       | `docs/requirements/hr-attendance-leave-payroll.md` §2.3                  |
| Logins: staff = **email + password**; employees = **company code + mobile + OTP** (account auto-created on first OTP sign-in); patients = **phone + OTP** on the patient website                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | ADR 0008, 0009                                                           |
| HR and clinic built **in parallel**; **day rate basis chosen by admin** (calendar / working / fixed days); **leave approval levels configurable per leave type** (1 or 2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | HR requirements doc                                                      |
| Employees see their own OT, leave, late entries, holidays, half days; admins configure deductions/policies; payslips from attendance (late + half-day deductions)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | HR requirements doc                                                      |
| **No statutory rates hardcoded**; the org's adviser enters and approves effective-dated rules                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | ADR 0007                                                                 |
| Medical history / clinical notes: **out of scope for the pilot** (built as HMS P6/P7 with fictional data, owner decision 2026-12-06). **2026-12-07 decision D1:** the code ships to `main` with the release from the demo, but nursing and clinical notes are **off for every hospital** until Suntek switches them on per hospital (platform console, migration 40) after a legal/DPDP review, and for clinical notes also clinical sign-off                                                                                                                                                                                                                                            | This file                                                                |
| **Patient website on its own address**; one patient account can join many hospitals with each hospital's code (once); each hospital keeps its own records. **Cross-hospital history sharing is a future, consent-based feature, not built**                                                                                                                                                                                                                                                                                                                                                                                                                                              | ADR 0009                                                                 |
| **WhatsApp may register patients** (owner reversed the original "never creates profiles" rule on 2026-11-13), with privacy notice first and family members pending staff check                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | ADR 0010                                                                 |
| **Platform console** for onboarding hospitals with one-time owner invite links                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | ADR 0011                                                                 |
| **Bulk employee upload** from Excel/CSV                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `docs/api.md`                                                            |
| Git policy: work on a feature branch; product changes go by PR into `qa`, then `qa` → `main` (**the owner reviews and merges**); demo work goes by PR into `demo_for_oracle` (2026-12-07). Never merge `main` into a demo branch or a demo branch into `main`; never update `demo` or `demo2` (frozen) unless the owner asks                                                                                                                                                                                                                                                                                                                                                             | `AGENTS.md`, conversations 2026-11-21 and 2026-12-07                     |
| **2026-11-22 uploads:** only **claim/loan evidence** is uploaded (tasks and leave stay text); files go to the **cheapest object storage, never PostgreSQL** (S3-compatible adapter: Oracle Object Storage, Cloudflare R2, AWS S3); photos compressed in the browser to about 1 MB, PDFs up to 5 MB, 3 per request; insurance/other evidence deleted **90 days after the decision**, loan/advance evidence **60 days after full repayment**; detailed payroll is **kept** until the payroll adviser confirms a period (then an owner reminder + download before deletion)                                                                                                                 | `modules/hr-claims/attachments.js`, `integrations/storage`, migration 28 |
| **2026-11-21 loans and advances:** the owner switches loans and salary advances on or off **separately** (off by default) and sets the **most HR may approve** for each; HR approves up to the limit and **the owner approves above it** (changed 2026-11-24; until then owners did not approve) (a lower amount is allowed) and sets the number of months; the money is paid out **in one go** and a **Finance** user records the expected date, then the paid date and reference; repayment is a **fixed monthly payroll deduction** starting the month after payout (last month takes the remainder); terms are fixed at approval, so later setting changes never alter earlier loans | `modules/hr-claims/loans.js`, migration 26                               |
| **2026-11-21 sign-in codes:** employee sign-in and attendance codes go on **WhatsApp from one Suntek number**; if WhatsApp fails, SMS is used only when the organization's **SMS fallback** is on (owner or Suntek can switch it; on by default); employee numbers are entered by HR and need no extra verification (patient number changes do, P8)                                                                                                                                                                                                                                                                                                                                      | `modules/otp`, `docs/owner-decisions.md`                                 |
| **2026-11-22 brand:** the products are named **Suntek-HRS** (HR, code `SUNTEK_MGT`) and **Suntek-OPR** (hospital operations, code `SUNTEK_OPS`); "HealthOS" is shown as **Suntek** in the app. New hexagon "S" logo in the Sunset colors (`apps/web/public/logo.svg`, also the favicon). Internal identifiers (product codes, `PRODUCT_MODE`, folders, cookie and package names) keep their old names on purpose                                                                                                                                                                                                                                                                         | migration 32, `apps/web/public/logo.svg`                                 |
| **2026-11-22 P7 decisions:** department managers see only their own department plus their own reports (Q-11); a team is the people under the same manager or team leader (Q-12); task and leave details stay text in the database, only claim/loan evidence is uploaded                                                                                                                                                                                                                                                                                                                                                                                                                  | `auth.departmentScope`, `docs/owner-decisions.md`                        |
| **2026-11-21 deployment decision:** `demo` is obsolete and will be deleted after `main` is complete (treat it as non-existent; never merge into it); the current Render deployment of `main` is temporary; the final deployment is Azure or Oracle Cloud (cheaper one) on a **new database**, with no data carried over                                                                                                                                                                                                                                                                                                                                                                  | Owner, conversation 2026-11-21                                           |
| **2026-11-22 decisions:** no Render: the product will run locally, then deploy to **Oracle Cloud** (chosen later the same day: Always Free VM, database on the same server; no paid service without approval); no staging environment for now; demo clients will **register again** on the real product (no subscription backfill); a new agreement version must be **re-accepted** before the product can be used; a second device is allowed (device registration is information only); max two active employee sessions                                                                                                                                                               | `docs/owner-decisions.md`                                                |
| **2026-11-23 staging and releases:** permanent staging VM (Oracle Always Free, separate from production) deployed automatically from `qa`; production only by a manual "Deploy to production" run with a release tag on `main` that passed CI, by people in `PRODUCTION_DEPLOYERS`; alerts by GitHub email and Telegram; STAGING banner (build setting `VITE_ENV_LABEL`); Oracle account to be on Pay As You Go with a budget alert                                                                                                                                                                                                                                                      | `docs/deployment/staging.md`, `docs/operations/release-process.md`       |
| **2026-11-23 QA pipeline:** repository stays **private**; only free tools (no Snyk; Semgrep instead of CodeQL, which needs paid Code Security on private repos; SonarQube Cloud free plan or a temporary in-CI SonarQube); ACID/concurrency tests in **Vitest on real PostgreSQL** (not pytest); Knex stays the only migration tool (no Flyway/Liquibase, ADR 0005); heavy jobs (k6, ZAP, image scans) kept off the fast per-push path                                                                                                                                                                                                                                                   | `docs/qa/README.md`                                                      |

## 4. Architecture in one page

```
apps/api   Node 22, Express 5, ESM JavaScript, zod, pino, Knex + pg, ioredis, jose (JWT),
           @node-rs/argon2, pdfkit (payslips), yazl (ZIP). Modular monolith: routes → service → SQL.
apps/web   React 19, Vite 8, Tailwind 4, TanStack Query, react-router 8, qrcode, read-excel-file.
           ONE codebase, THREE surfaces:
             staff/employee app   (default build → dist/)       also serves /platform and /invite
             patient website      (VITE_APP_SURFACE=patient → dist-patient/; contains no staff code)
           Root.jsx lazy-loads the right surface; each build ships only its own code.
Postgres   Shared tables + organization_id + FORCED row-level security on every tenant table.
Redis      Rate limits only (fails open; DB lockouts still protect logins).
```

**Tenancy (the most important rule):**

- Every tenant table has `organization_id`, with RLS **enabled and forced**. The policy is
  `app.rls_bypass='on' OR organization_id = app.current_organization_id`.
- Handlers run queries in `withTenant(db, orgId, fn)`, which sets the transaction-local tenant id, and
  **also** filter by `organization_id` in SQL.
- `withSystem()` (bypass) is only for pre-tenant lookups: login by email, refresh token,
  organization by code, patient tracking code, WhatsApp number → hospital, invite token. It is also
  used for tables that span organizations (patient accounts, which are OPR data; platform console
  aggregates) and the WhatsApp
  retry sweep.
- The API refuses to start in production as a superuser or BYPASSRLS database role.

**Four separate kinds of login.** Each has its own token audience and key, and they are not
interchangeable:

| Who                        | How                                        | Token / cookie                                                                                                                                                                                                                    |
| -------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hospital staff & employees | email+password, or company code+mobile+OTP | aud `healthos`, cookie `hos_refresh` (path `/api/v1/auth`), 15-min access token, rotating refresh with reuse detection; **employee OTP sign-ins: at most 2 active sessions, a third ends the oldest** (owner decision 2026-11-22) |
| Patients                   | phone + OTP on patient website             | aud `healthos-patient`, cookie `hos_patient_refresh` (path `/api/v1/patient-auth`), 30 days                                                                                                                                       |
| Platform admins (operator) | email+password at `/platform`              | aud `healthos-platform`, cookie `hos_platform_refresh` (path `/api/v1/platform/auth`), 7 days                                                                                                                                     |
| Patient tracking link      | unguessable 16-char code in URL, no login  | shows token/position only, never names                                                                                                                                                                                            |

CSRF: cookie-based endpoints require the header `X-Requested-With: healthos-web`.

## 5. Database migrations (`apps/api/src/db/migrations`)

| #   | File                           | Adds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | tenancy_foundation             | organizations, branches, users, user_role_assignments, auth_sessions, audit_logs (append-only)                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 2   | org_structure_and_employees    | departments, designations, shifts, holidays, employees; branch lat/long + `geofence_radius_m` (default 10)                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 3   | attendance                     | otp_challenges, attendance_policies, attendance_punches, attendance_days, attendance_regularizations                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 4   | leave                          | leave_types, leave_balance_adjustments, leave_requests                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 5   | payroll                        | payroll_settings, salary_components, salary_structures(+lines), pay_policies, payroll_runs, payroll_items, payroll_adjustments; immutability triggers                                                                                                                                                                                                                                                                                                                                                                        |
| 6   | statutory                      | statutory_rules (immutable when approved), employee_statutory                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 7   | patients_consent               | patient_settings, privacy_notice_versions, contacts, patients, contact_patient_links, consents, patient_duplicate_flags, data_principal_requests                                                                                                                                                                                                                                                                                                                                                                             |
| 8   | appointments_queue             | doctors, doctor_schedules, doctor_time_off, appointments, queue_counters, queue_entries                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 9   | patient_accounts               | patient_accounts, patient_account_otps, patient_account_sessions, patient_account_clinics (OPR patient identity across hospitals, no tenant RLS)                                                                                                                                                                                                                                                                                                                                                                             |
| 10  | whatsapp_notifications         | whatsapp_channels, whatsapp_inbound_events, whatsapp_conversations, notification_log                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 11  | employee_messages              | employee_messages, employee_message_recipients                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 12  | platform_admin                 | platform_admins, platform_sessions, platform_audit_logs, user_invites (tenant RLS)                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 13  | whatsapp_registration          | allows `whatsapp` as patient registration / link channel                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 14  | tasks                          | tasks, task_comments (tenant RLS forced)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 15  | employee_claims                | employee_claims (tenant RLS forced)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 16  | device_shift_profile           | employee_device_registrations, shift_change_requests, profile_update_requests (tenant RLS forced)                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 17  | decouple_doctors_department    | `doctors.department_id` FK `ON DELETE SET NULL` (defect: nulls `organization_id` too; fixed by 18)                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 18  | composite_tenant_foreign_keys  | composite `(organization_id, …)` FKs for the 18 single-column references in 14–16; `tasks (organization_id, id)` unique; fixes 17 with `SET NULL (department_id)`                                                                                                                                                                                                                                                                                                                                                            |
| 19  | team_leader_role_key           | allows `team_leader` in `user_role_assignments.role_key` (role existed in code but could not be assigned)                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 20  | canonical_tenant_policies      | recreates the RLS policies of the six tables from 14–16 in the canonical form (`NULLIF`/`COALESCE`, explicit `WITH CHECK`); the old ones could fail system-mode queries with `invalid input syntax for type uuid`                                                                                                                                                                                                                                                                                                            |
| 21  | products_subscriptions         | `products`, `product_modules` (seeded: SUNTEK_MGT, SUNTEK_OPS, SUNTEK_TRANSPORT planned), `organization_subscriptions` (tenant RLS), `subscription_history` (append-only, tenant RLS); no backfill                                                                                                                                                                                                                                                                                                                           |
| 22  | product_agreements             | `product_agreements` (versions; published text immutable; one published per product) and `agreement_acceptances` (tenant RLS, append-only, SHA-256 of the accepted text)                                                                                                                                                                                                                                                                                                                                                     |
| 23  | initial_agreement_drafts       | a simple first agreement per product as an unpublished **draft** marked for Suntek review (not legal advice)                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 24  | subscription_notifications     | 3-day expiry warning delivery records (unique per subscription, kind, expiry; statuses pending/sent/partly_sent/no_channel/failed/cancelled; tenant RLS)                                                                                                                                                                                                                                                                                                                                                                     |
| 25  | otp_channels                   | `organizations.otp_sms_fallback` (default on; owner or Suntek switch) and `otp_challenges.channel` (whatsapp/sms/demo) for employee sign-in codes sent from one Suntek WhatsApp number                                                                                                                                                                                                                                                                                                                                       |
| 26  | loan_finance                   | owner loan/advance switches and HR limits on `organizations`; approval terms, Finance payout and repayment start on `employee_claims`; append-only `claim_repayments` (payroll or manual, one payroll deduction per request per month); role `finance_manager` allowed                                                                                                                                                                                                                                                       |
| 27  | patient_phone_change           | patient OTPs get `purpose` (`login` / `phone_change`) and `account_id`, so a phone-change code is bound to the account and the exact new number and can never sign in                                                                                                                                                                                                                                                                                                                                                        |
| 28  | claim_attachments              | metadata of claim evidence files kept in object storage (type, size, SHA-256, name, retention `delete_after`/`deleted_at`); tenant RLS; files are never in the database                                                                                                                                                                                                                                                                                                                                                      |
| 29  | message_priority               | `employee_messages.priority` (`normal` / `important`); important messages are shown first and highlighted                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 30  | leave_approvers                | `leave_types.approver` (`manager`, `manager_then_hr`, `hr`, `owner`; old 2-level types become `manager_then_hr`) and `leave_requests.info_*` (approver asks a question, the employee answers, the request stays pending)                                                                                                                                                                                                                                                                                                     |
| 31  | task_review_reminders          | `tasks.requires_review` and status `in_review` (assigner approves or sends back); `task_reminders` (one per task, kind and deadline; tenant RLS) for the hourly due-soon/overdue reminders                                                                                                                                                                                                                                                                                                                                   |
| 32  | product_brand_names            | product display names Suntek-Mgt → **Suntek-HRS**, Suntek-ops → **Suntek-OPR** (codes unchanged); unpublished agreement drafts renamed too; published agreements never edited                                                                                                                                                                                                                                                                                                                                                |
| 33  | hospital_operations_foundation | `product_modules` rows for Suntek-OPR (`ipd` active; clinical, diagnostics, nursing, billing, pharmacy planned) and `encounters` (patient visits: opd/ipd/emergency, open → admitted → discharged, or closed; tenant RLS forced)                                                                                                                                                                                                                                                                                             |
| 34  | ipd_admissions                 | `wards`, `beds` (available/occupied/maintenance; same-branch composite FKs), `ipd_admissions` (admitted/discharged/transferred; partial unique indexes: one active admission per bed and per patient; unique idempotency key; tenant RLS forced). Nursing observations: migration 38                                                                                                                                                                                                                                         |
| 35  | patient_billing                | `tax_rules` (GST per category as effective-dated data; approved = immutable, trigger), `bill_number_counters`, `patient_bills` (draft/finalized/partially_paid/paid/cancelled; one draft per patient and branch), `bill_line_items` (rate snapshot; changes only on a draft, never edited: trigger), append-only `bill_payments` (unique idempotency key); `billing` module active                                                                                                                                           |
| 36  | pharmacy_inventory             | roles `pharmacist`, `lab_technician` allowed; `inventory_items` (per branch: name, generic name, form, strength, unit, reorder level, sale price, active), `inventory_batches` (batch no., expiry, quantity ≥ 0), `pharmacy_dispenses` (unique idempotency key, bill and bill line), append-only `inventory_movements` (receive/dispense/adjust/expire/return; triggers); `pharmacy` module active                                                                                                                           |
| 37  | diagnostics_lab                | `diagnostic_tests` (code, lab/radiology, sample type or modality, price, org-wide or per branch), `diagnostic_test_parameters` (unit, numeric/text, low/high range, printed range), `diagnostic_orders` (patient, optional visit/admission, priority, status, idempotency key per test, bill and bill line), `diagnostic_results` (findings, impression, comment) and `diagnostic_result_values` (value, flag, range snapshot); triggers keep released/cancelled orders and their results final; `diagnostics` module active |
| 38  | nursing_observations           | `vital_alert_ranges` (per organization and vital: low/high numeric(6,1), unit, note; the organization's own data, none created by the migration), `nursing_observations` (admission + patient + branch composite FK to `ipd_admissions`; temperature, pulse, resp. rate, BP, SpO2, pain 0–10, blood sugar, intake/output, note; input-bound CHECKs; unique idempotency key; `corrects_id` + reason, one correction per reading); trigger: append-only and only for `admitted` admissions; `nursing` module active            |
| 39  | clinical_notes                 | `clinical_notes` (encounter + patient + branch composite FK; doctor and author; sections, free-text ICD-10, follow-up date; draft/signed; one draft per doctor and encounter), `clinical_note_addenda` (append-only, signed notes only), `prescriptions` (one per note) and `prescription_items` (free-text lines, optional pharmacy item); triggers: signed notes and prescriptions immutable, notes never deleted; `pharmacy_dispenses.prescription_item_id` (same patient via composite FK); `clinical` module active     |
| 40  | organization_module_switches   | per-hospital switches for `nursing` and `clinical` (owner decision D1): one row per organization and module with `enabled`, `reason` (5–500 chars) and the Suntek platform admin who changed it; **no row = off**; tenant RLS forced. While off, the module permissions are removed at sign-in and its routes answer `403 MODULE_DISABLED`                                                                                                                                                                                   |
| 41  | shared_roles_catalog           | plan M3a: `roles` catalog (platform table, no RLS), the 14 roles with their product (empty for owner and admin); `user_role_assignments.role_key` gets a foreign key to `roles.code` instead of the CHECK list. Stops before any change if a stored role is not in the catalog. Forward-only once a role outside the 14 is assigned                                                                                                                                                                                          |
| 42  | shared_module_switch_catalog   | plan M3b: `product_modules.switchable` (set for OPR `nursing` and `clinical`); `organization_module_switches.product_id` (NOT NULL) with a foreign key `(product_id, module_code)` to the module catalog instead of the CHECK list. Triggers: only switchable modules take a switch; `switchable` cannot be turned off while a hospital has the module on, and only in system mode. **No row = off** is unchanged                                                                                                            |

**Deployment status of migrations:** 1–32 are on `main`; 33–40 (HMS P2–P7 and the module switches) come to `main` with the release from the demo (`release/from-demo`, 2026-12-07). Nursing (38) and clinical notes (39) ship **switched off for every hospital**: Suntek turns them on per hospital (migration 40) only after the legal/DPDP review, and for clinical notes also after clinical sign-off. The old `demo` branch has 1–13 only and is
not updated. On the Oracle VM the one-shot `migrate` service applies them before the API starts. The final deployment starts from a **new, empty database** and runs every migration once,
so no data from earlier hosting is carried over (the old Neon check, Q-16, is closed).

IDs are UUIDs; money is `numeric` and handled as strings or BigInt paise; timestamps are `timestamptz`;
`date` columns come back as `'YYYY-MM-DD'` strings (pg type parser).

## 6. API map (`/api/v1`; full list in `docs/api.md`)

| Mount                                                                                                                            | Module (`apps/api/src/shared/…` or `products/<key>/modules/…`) | Purpose                                                                                                                                                                                                         |
| -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/health`                                                                                                                        | `api/v1/health.routes.js`                                      | liveness `/health`, readiness `/health/ready`                                                                                                                                                                   |
| `/auth`                                                                                                                          | authentication                                                 | staff login/refresh/logout/me/change-password; employee OTP login; **invite** `/invite/:token`, `/invite/accept`                                                                                                |
| `/organizations`, `/branches`, `/users`, `/audit-logs`                                                                           | organizations, branches, staff-access, audit                   | org settings, branches + geofence, users & roles, audit                                                                                                                                                         |
| `/departments` `/designations` `/shifts` `/holidays`                                                                             | org-structure                                                  | company structure                                                                                                                                                                                               |
| `/shift-requests`, `/me/shift-requests`                                                                                          | org-structure/shift-requests                                   | shift change requests (temporary, permanent, swap)                                                                                                                                                              |
| `/hr/employees` (+ `/import`, `/:id/device`)                                                                                     | hr-employees, device                                           | employees; bulk upload; device registration & reset                                                                                                                                                             |
| `/me/profile`                                                                                                                    | hr-employees/self-profile                                      | employee's own profile (read-only; no pay, bank or statutory data)                                                                                                                                              |
| `/hr/profile-requests`, `/me/profile-requests`                                                                                   | hr-employees/profile-requests                                  | profile update requests & HR approval queue                                                                                                                                                                     |
| `/tasks`, `/me/tasks`                                                                                                            | tasks                                                          | task allocation, monitoring, employee task dashboard, deadlines & comments                                                                                                                                      |
| `/hr/claims`, `/me/claims`                                                                                                       | hr-claims                                                      | financial requests: insurance, salary advance, loans & repayment                                                                                                                                                |
| `/attendance`, `/me`                                                                                                             | hr-attendance                                                  | admin attendance; self attendance (start → OTP → confirm)                                                                                                                                                       |
| `/leave`, `/me/leave`                                                                                                            | hr-leave                                                       | leave admin; own leave                                                                                                                                                                                          |
| `/payroll`, `/payroll/statutory`, `/me/payslips`                                                                                 | hr-payroll, hr-statutory                                       | payroll runs, payslips PDF/ZIP/CSV, statutory rules                                                                                                                                                             |
| `/messages`, `/me/messages`                                                                                                      | messages                                                       | messages to employees; inbox                                                                                                                                                                                    |
| `/patients`, `/privacy`                                                                                                          | patients                                                       | patients, contacts/family links, consent; notices, duplicates, data requests, matching settings                                                                                                                 |
| `/doctors`, `/appointments`, `/queue`                                                                                            | clinic                                                         | schedules, slots, booking, walk-ins, queue actions, summary, visits                                                                                                                                             |
| `/encounters`                                                                                                                    | encounters                                                     | patient visits (OPD/IPD/emergency); open, edit, close                                                                                                                                                           |
| `/ipd/wards`, `/ipd/beds`, `/ipd/admissions`                                                                                     | ipd                                                            | wards, beds, bed board, admit, transfer, discharge (row locks, idempotency keys)                                                                                                                                |
| `/billing/bills`, `/billing/tax-rules`                                                                                           | billing                                                        | patient bills, lines with GST from tax rules (rate snapshot), finalize, cancel, payments (row lock, idempotency key)                                                                                            |
| `/pharmacy/items`, `/pharmacy/batches`, `/pharmacy/dispenses`, `/pharmacy/alerts`                                                | pharmacy                                                       | medicines per branch, batches by expiry, receive/adjust/write off, stock ledger, FEFO dispensing billed to the patient's open bill (idempotency key), low-stock and expiry alerts                               |
| `/lab/tests`, `/lab/orders`                                                                                                      | lab                                                            | test catalogue; order tests billed to the patient's open bill (idempotency key); collect, start, result, release, cancel; worklist with counts                                                                  |
| `/nursing/patients`, `/nursing/admissions/:id/observations`, `/nursing/observations/:id/correct`, `/nursing/ranges`              | nursing                                                        | ward patients with latest readings and flags; record readings (idempotency key, admitted only); a stay's chart; append-only corrections; per-organization alert ranges                                          |
| `/clinical/worklist`, `/clinical/consultations`, `/clinical/notes`, `/clinical/prescriptions`, `/clinical/patients/:id/timeline` | clinical                                                       | doctor's worklist; start/continue a consultation (opens the OPD encounter); draft notes (author only), sign (immutable), addenda; signed prescriptions for the pharmacy; patient history filtered by permission |
| `/analytics`                                                                                                                     | analytics, intelligence                                        | `/workforce`, `/clinic`, `/owner` (full organization statistics), `/intelligence` (HMS P8 hospital figures, Suntek-OPR only)                                                                                    |
| `/integrations`                                                                                                                  | whatsapp                                                       | hospital WhatsApp number, notification log                                                                                                                                                                      |
| `/webhooks/whatsapp`                                                                                                             | whatsapp                                                       | Meta webhook (signature-verified)                                                                                                                                                                               |
| `/platform`                                                                                                                      | platform                                                       | operator console (separate login)                                                                                                                                                                               |
| `/patient-auth`, `/patient`                                                                                                      | patient-accounts                                               | patient sign-in; my hospitals / join by code                                                                                                                                                                    |
| `/public/clinics/:code/…`                                                                                                        | patients/portal.routes.js                                      | patient website per hospital: profiles, consent, privacy requests, doctors, slots, booking, cancel                                                                                                              |
| `/public/track/:code`                                                                                                            | clinic                                                         | live tracking link                                                                                                                                                                                              |

Other building blocks:

- `integrations/sms`: adapters `msg91` (Flow API), `console` (dev: prints OTPs to the API
  terminal) and `memory` (tests).
- `integrations/whatsapp`: adapters `meta` (Cloud API), `console` and `memory`.
- `modules/otp`: employee OTPs, HMAC-hashed.
- `modules/notifications`: consent-aware appointment confirmations (WhatsApp template → SMS →
  none), logged.

## 7. Roles and permissions (`modules/staff-access/permissions.js`; each product's roles in `src/products/<key>/permissions.js`)

| Role                                   | Permissions                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| organization_owner, organization_admin | everything in their own organization (owner decision 2026-11-22: owners keep full permissions; platform-wide controls stay with Suntek super admins) **except `clinical.write`/`clinical.sign`**: clinical authorship belongs to doctors (HMS P7)                                                                                                                                                                                                  |
| clinic_manager                         | branches.read, users.read, holidays.read, employees.read, attendance.read, leave.read, patients.read/manage, privacy.manage, doctors.manage, appointments.read/manage, queue.manage, tasks.read/manage, shift_requests.read/manage, ipd.read/manage, ipd.notes, billing.read/manage/pay, pharmacy.read/manage/dispense, lab.* (all six), nursing.read/record/manage, clinical.read, prescriptions.read (reads signed notes; never writes or signs) |
| hr_manager                             | branches.read, users.read, holidays.read, org_structure.manage, employees.read/manage, attendance.read/manage, leave.read/manage, payroll.read (read only, the payroll of their HR branches; D1, 2026-12-15), tasks.read/manage, claims.read/manage, shift_requests.read/manage, profile_requests.read/manage (**no patients**)                                                                                                                    |
| payroll_manager                        | branches.read, holidays.read, employees.read, attendance.read, leave.read, payroll.read/manage/pay (**no approve, no patients**); **branch-only**: payroll of its branches, no org-wide runs or configuration                                                                                                                                                                                                                                      |
| department_manager                     | branches.read, holidays.read **only**; sees and manages tasks and shift requests of **their own department** (`auth.departmentScope`, from their employee record) plus team rights from "reports to" (Q-11 decided 2026-11-22)                                                                                                                                                                                                                     |
| team_leader                            | branches.read, holidays.read **only**; team rights come from "reports to" (owner decision: team leaders see only their own team). Assignable from migration 19                                                                                                                                                                                                                                                                                     |
| finance_manager                        | claims.disburse and finance.totals (D2, 2026-12-15: money totals, read only) **only**: sees approved loans/advances with minimum fields and records the payout (expected date, paid date, reference). Cannot decide, cannot see other requests, payroll or patients. Assignable from migration 26                                                                                                                                                  |
| receptionist                           | branches.read, holidays.read, patients.read/manage, appointments.read/manage, queue.manage, ipd.read/manage (admit, transfer, discharge, bed maintenance; **no ipd.notes**: never sees admission notes or discharge summaries), billing.read/manage/pay, lab.read/order (**no lab.results**: status only)                                                                                                                                          |
| doctor                                 | branches.read, holidays.read, patients.read, appointments.read, queue.manage (**own queue only**, can't cancel), ipd.read/manage, ipd.notes, billing.read (reads bills; no charges or payments), pharmacy.read, lab.read/order/results (no processing or release), nursing.read (reads vitals; does not record), clinical.read/write/sign and prescriptions.read (writes and signs **only their own** notes)                                       |
| nurse                                  | branches.read, holidays.read, patients.read, appointments.read, queue.manage, ipd.read, ipd.notes (reads the bed board; does not admit or discharge), pharmacy.read, lab.read/results, nursing.read/record (records vitals and nursing notes, corrects readings), clinical.read and prescriptions.read (reads signed notes)                                                                                                                        |
| pharmacist                             | branches.read, holidays.read, patients.read (only to find the patient being dispensed to), pharmacy.read/manage/dispense, prescriptions.read (signed prescriptions only, never the note). No billing, appointments, IPD or HR. Assignable from migration 36                                                                                                                                                                                        |
| lab_technician                         | branches.read, holidays.read, patients.read, lab.read/results/process/release (collect samples, enter and release results; **does not order** or change the catalogue). No billing, appointments, IPD, pharmacy or HR. Assignable from migration 36                                                                                                                                                                                                |
| employee                               | holidays.read (+ own attendance/leave/payslips/messages/tasks/claims/requests via employee link)                                                                                                                                                                                                                                                                                                                                                   |

- **Managers** are simply employees whom others "report to". They get "My team", leave and
  correction approvals, and can message their team.
- Users without `patients.manage` see **masked phone numbers**.
- Payroll **approval** needs `payroll.approve`, which only owner/admin have.
- **Role scope** (owner decision 2026-12-09): owner and admin are organization-wide only; a payroll
  manager is branch-only. Other roles may be either. `scopeAllowed` in `permissions.js` checks it on
  assignment, and `activeAssignments` drops a stored row with the wrong scope.
- HMS P2 (roadmap §7): `ipd.*` only for owner/admin, clinic_manager, doctor, nurse and receptionist; HR, payroll, finance, department/team roles and employees get none. Encounters reuse `appointments.read/manage`. `ipd.notes` (clinical text) is not in the roadmap matrix; it was added so the front desk never reads admission notes or discharge summaries.
- HMS P3: `billing.read/manage/pay` for owner/admin, clinic_manager and receptionist; doctors `billing.read` only; nurses, HR, payroll, finance, department/team roles and employees none. `tax_rules.manage` (draft, approve, end GST rules) is owner/admin only; everyone with `billing.read` can read the rules.
- HMS P4: `pharmacy.read/manage/dispense` for owner/admin, clinic_manager and pharmacist; doctors and nurses `pharmacy.read`; receptionist, HR, payroll, finance, lab technician, department/team roles and employees none. Dispensing adds a bill line without `billing.*` (owner decision 2026-12-06: a dispense is always billed).
- HMS P5: `lab.read` (catalogue, orders and status), `lab.results` (values, flags, findings), `lab.order` (order and cancel), `lab.process` (collect, start, enter results), `lab.release`, `lab.manage` (catalogue). Owner/admin and clinic_manager all; doctor read/order/results; receptionist read/order (status only, owner decision 2026-12-06: walk-ins); nurse read/results; lab_technician read/results/process/release. Ordering adds a bill line without `billing.*` (owner decision 2026-12-06). `lab.results` and `lab.manage` are not in the roadmap matrix: added so the front desk never sees result values and only managers price tests.
- HMS P6: `nursing.read` (ward patients, readings, flags, notes, ranges), `nursing.record` (record and correct readings), `nursing.manage` (alert ranges). Owner/admin and clinic_manager all; nurse read/record; doctor read; receptionist, pharmacist, lab_technician, HR, payroll, finance, department/team roles and employees none (readings and nursing notes are clinical). Not in the roadmap matrix as `nursing.read/manage`: recording is separate from setting the ranges.
- HMS P7: `clinical.read` (signed notes, addenda, own drafts), `clinical.write` (start a consultation, edit own drafts, add addenda to own notes), `clinical.sign` (sign own notes), `prescriptions.read` (signed prescriptions, no note text). Doctors all four; owner/admin and clinic_manager `clinical.read` + `prescriptions.read` only (`CLINICIAN_ONLY` in permissions.js keeps write/sign from owners and admins); nurses `clinical.read` + `prescriptions.read`; pharmacists `prescriptions.read`; receptionist, lab_technician, HR, payroll, finance, department/team roles and employees none. Object ownership (the author) is checked in the service: another doctor's draft is 404, another doctor's signed note is `403 NOT_AUTHOR` for changes. Not the roadmap's `clinical.read/manage` with `R / M` for owners.
- HMS P8: `intelligence.read` (the hospital intelligence dashboard, aggregates only) for owner/admin and clinic_manager; nobody else. Each section of it also needs that module's read permission (`ipd.read`, `lab.read`, `billing.read`, `pharmacy.read`, `nursing.read`, `clinical.read`), checked on the server. Chosen over reusing `owner.dashboard` (owner only) or `appointments.read` (front desk and every clinical role) so clinic managers get it and the front desk does not; the roadmap's "`appointments.read` (or `owner.dashboard` / `clinic_manager`)" is replaced by this.

## 8. Key business rules by area

**Onboarding (platform console, `/platform`):**

- The operator signs in, clicks "Onboard a hospital" (name, code, owner name/email, first branch),
  and gets a **one-time owner link** (7 days, only the hash is stored). The owner sets a password at
  `/invite` and is signed in.
- "New sign-in link" revokes older links and doubles as "forgot password" for owners.
- Suspend signs everyone out and blocks login; reactivate restores. Counts only, never records.
- `npm run platform:admin` creates console accounts. `org:create` still exists for scripts and local
  setups.

**Patients:**

- A phone number is a **contact, not an identity**. One contact links to many patients via
  `contact_patient_links` (relationship + `pending/authorized/revoked`).
- Reception registrations are authorized at once. On the website and WhatsApp, the first "self"
  profile is authorized and **family members are pending** until staff authorize them. Pending
  patients can't be booked or managed online.
- **Duplicate check**:
  - names are normalised (case, spaces, punctuation, titles, word order) and compared by bigram
    similarity with a configurable threshold (default 0.85);
  - a match needs the date of birth by default (configurable);
  - a shared phone alone is never a match;
  - reception sees possible matches; a confirmed registration creates a review item;
  - only a person can merge (kept record + `merged` record, nothing deleted).
  - merging moves the duplicate's open bookings and queue tokens to the kept record; one that
    clashes with a kept booking (same doctor, same day) is cancelled (`clinic/patient-visits.js`).
- **Inactive patients** (profile → **Mark inactive**; records are never deleted): their open bookings
  and queue tokens are cancelled, they can't be booked, and they leave the patient site. Refused while
  the patient is in consultation. **Reactivate** restores the record (not the cancelled bookings).
- **Queue board**: done, cancelled and no-show entries are listed in a separate collapsed section,
  not among the people waiting.
- **Consent**: append-only records per purpose (`privacy_notice`, `whatsapp_service`,
  `sms_service`, `marketing`) with channel, source, acting contact and notice version. The newest
  record wins. `communicationAllowed()` gates messages. A published privacy notice is required
  before registration, and published notices are locked.
- **Data principal requests** (access/correction/erasure/grievance/nomination) are tracked to an
  outcome.

**Appointments and queue:**

- Doctors have weekly sessions (slot length, patients per slot), days off and a booking window.
- Booking runs in a transaction that **locks the doctor row**; there is one active booking per
  patient/doctor/day; `Idempotency-Key` makes retries safe.
- The **token is issued at booking** from a per-doctor/day counter. Walk-ins get the next token
  (priority 0–2 with a reason).
- Queue flow: booked → waiting (arrived, same day only) → called → in consultation → done; also
  no-show, cancel and requeue. "Call next" picks by priority, then token. "Close day" marks the rest
  as no-show. Doctors can act only on their own queue.
- **Tracking link** (`/track/<code>`): token, now serving, people ahead, and an approximate wait (the
  average of today's consultations, after 3; otherwise the doctor's configured minutes). No names.
- Waiting-room display: tokens only.
- Live screens poll every 5 s (dashboard every 15 s).

**WhatsApp:**

- The hospital number is mapped by Meta **phone number ID** (`whatsapp_channels`).
- The webhook verifies the signature, dedupes by message ID, acknowledges quickly, and processes in
  the background, with a sweep that retries every minute. Text is cleared after handling.
- Menu: 1 book (asks which family member; authorized only), 2 my appointments (+links), 3 cancel,
  4 **my family members** (names + patient numbers only), 5 **register a family member**.
- Unknown numbers can **register in chat**: privacy notice → YES → self/family → name (tidied, e.g.
  "ravi KUMAR" → "Ravi Kumar") → DOB (15-08-1990, 15/8/1990, 1990-08-15) → gender → WhatsApp and
  marketing choices → confirm.
- STOP withdraws WhatsApp consent. No medical details in any message.

**Demo sign-in codes** (`core/staging-codes.js`):

- Only when `SMS_DEMO_CODES=true` **and** `DEMO_HOSPITAL_CODE` is set (demo deployment only).
- For the demo hospital's fictional numbers `+91 90000 00xxx`, employee sign-in, attendance and
  patient sign-in codes are returned as `demoCode` and shown on screen, not sent by SMS.
- Real numbers and other hospitals always use real SMS.
- Demo-number patient accounts can join only the demo hospital.

**Notifications:**

- After a reception or website booking: WhatsApp template if consented and configured, else SMS if
  consented and configured, else nothing.
- Every attempt is logged in `notification_log`, without message content.

**Employees:**

- Fields: auto IDs `EMP-0001`, mobile (unique per hospital), branch, department, designation, shift,
  week-offs, reporting manager (cycle-checked), employment type and status.
- Exited or suspended employees lose their OTP login.
- **Bulk upload** (`/employees/import`):
  - accepts .xlsx or .csv, up to 1000 rows; headers are matched loosely;
  - every row is checked; the import is all-or-nothing in one transaction;
  - managers can be referenced by employee ID or mobile, including rows in the same file;
  - it can create missing departments and designations.

**Attendance:**

- Geofence: distance ≤ radius **and** GPS accuracy ≤ radius, then an SMS OTP.
- The work date follows the branch timezone; overnight shifts are handled.
- Day status comes from check-in → check-out time versus full-day/half-day minutes, with late grace,
  free lates per month, and late penalty modes (none, fixed_amount, half_day_per_n,
  full_day_per_n). Overtime counts after a threshold.
- Regularization (correction) requests; manual edits need a reason.
- Approved leave is overlaid on attendance. Approved payroll periods lock attendance and leave.

**Leave:**

- Types have a quota, accrual (yearly upfront prorated, or monthly), carry forward, half days,
  notice period, maximum consecutive days, and an **approver** per type: reporting manager, manager
  then HR, HR only, or owner (migration 30).
- An approver can **ask for more information**; the employee answers in My leave and the request stays
  pending until decided.
- Overlap and balance checks run under a row lock.

**Payroll:**

- The engine works in BigInt paise.
- Components are fixed or a % of another component.
- Day rate is chosen per hospital (calendar, working or fixed days).
- Deductions: LOP from attendance, late penalty, pay policies (fixed, percent, per unit;
  monthly/one-time/instalments), adjustments, statutory lines.
- A calculation snapshot is stored per item and can be re-verified.
- **Approved runs are immutable** (database triggers); corrections go to the next run.
- Separate permissions for prepare (manage), approve and pay.
- Payslip PDF, ZIP and CSV (with a formula-injection guard).
- Approval auto-messages employees "Your payslip for <month> is ready".

**Statutory:**

- EPF, ESI, professional tax, LWF and gratuity are org-entered, approved and effective-dated rules;
  approved rules are immutable.
- Calculated on earned wages after LOP; employer shares are shown but not deducted.
- TDS is a monthly amount set per employee; gratuity is an estimate report.

**Messages:**

- HR: any type, any audience. Payroll: payroll messages only. Managers: their own team only, no
  payroll.
- Priority `normal` / `important` (important first and highlighted); audiences: everyone, a branch, a
  department, a team, or chosen people.
- Inbox with unread badge; senders see read counts and **who has and hasn't read** each message.
- Optional SMS alert says only that a message is waiting, never the content.

**Analytics:**

- Workforce (`employees.read` + `attendance.read`): headcount, joiners/exits, attendance totals,
  lateness, overtime, by department, leave by type.
- Clinic (`appointments.read`): bookings, seen, no-show rate, waits, consultations, per day, per
  doctor, by channel, arrivals by hour, new patients.

**Tasks, financial requests, shift and profile changes, devices** (SRS §3.2, §4, §7.2, §8, §9):

- **Tasks**: a task can be seen by its assignee, the assignee's reporting manager, its creator, or
  `tasks.read` (within the caller's branches); anyone else gets `404`. Changing, reassigning or
  archiving needs `tasks.manage`, being the assignee's manager, or being the creator. Without
  `tasks.manage`, work can only be assigned to one's own direct reports. Employees change status and
  comment through `/me/tasks` only on their own tasks; a cancelled task is frozen.
- **Task review and reminders** (P7d): a task can require review; "done" then moves it to `in_review`
  and the assigner approves or sends it back. An hourly job sends in-app reminders the day before the
  deadline (assignee) and once overdue (assignee and manager), each once per deadline.
- **Financial requests**: amounts are integer paise. Only `claims.manage` (HR; owner/admin have every
  permission) decides and records repayments. Decisions and repayments lock the row; repayments are
  only for approved loans and salary advances and never exceed the outstanding amount. Submissions
  take an idempotency key. The analytics show who approved what.
- **Shift requests**: temporary, permanent or swap. The requested shift and swap colleague are checked
  to belong to the organization (colleague: same branch). Approval by `shift_requests.manage` or the
  employee's reporting manager updates the shift for **permanent** changes and **swaps**; approved
  **temporary** changes apply to attendance for their dates only (`effectiveShift()`, P7e), and
  approval recalculates days already marked.
- **Profile requests**: only `fullName`, `email`, `emergencyContactName`, `emergencyContactPhone`
  (normalized to +91…) are applied on HR approval; `other` is free text HR applies by hand (e.g. a new
  mobile number, which is also the sign-in). Stored values are re-checked before applying.
- **Device**: the web app sends a random per-browser ID at employee sign-in
  (`apps/web/src/lib/device.js`). The registered device is **information only** (owner decision
  2026-11-22): a different device may sign in, becomes the registered device (the previous one is
  kept as history) and the change is audited (`device.changed`). Abuse is limited by the two-session
  rule instead. The fingerprint is never returned by the API; a sign-in without an ID is accepted.
- **Products, subscriptions, agreements** (P3, owner decisions 2026-11-22): platform admins assign
  products per organization (no backfill; demo clients register again) and publish agreements;
  an organization owner must accept the current agreement, and again for each new version. A product
  without an active/trial subscription or with a pending agreement is **read-only** for signed-in
  users (`PRODUCT_READ_ONLY` on writes); a product never subscribed is hidden from menus.
  A product missing from the catalog is refused with `503 PRODUCT_NOT_CONFIGURED` and an error
  log (M1b, G1). `ENTITLEMENT_MODE=log|off` is the rollback switch. The patient website and WhatsApp bot are
  read-only too (P3d). Owners get an in-app notice and, with a DLT template configured, an SMS 3 days
  before a subscription expires.
- **Owner dashboard** (`GET /analytics/owner`, `organization.manage`): employees, month attendance,
  tasks, leave, financial requests, payroll totals of **approved** runs starting that month, loan and
  advance figures, **monthly trends** (6 months) and **payroll by department** (P7f).
- **Claim evidence files** (P7a): bills/PDFs for financial requests go to private object storage
  (S3-compatible adapter), never the database; photos are compressed in the browser; files are deleted
  automatically 90 days after the decision (insurance/other) or 60 days after full repayment (loans,
  advances) by the retention job.
- **Pharmacy** (HMS P4): items are per branch; stock is in batches with an expiry date and a whole
  quantity that never goes below zero (check constraint). Every quantity change writes one row in the
  append-only `inventory_movements` ledger (receive, dispense, adjust with a reason, expire), so the
  ledger always adds up to what is on hand. A batch is **expired on its expiry date and after it**
  (branch-local date) and is never dispensed; expired stock is written off with "expire". Receiving
  an already expired batch is refused. **Dispense**: one transaction; the item row and its batches
  are locked (every stock change of an item takes the item lock first, so no deadlocks); batches are
  taken first-expiry-first-out; short in-date stock → `409 INSUFFICIENT_STOCK` and nothing changes;
  `Idempotency-Key` required (same key returns the first dispense); a `pharmacy` line (sale price ×
  quantity, GST from the approved pharmacy tax rule) goes on the patient's open bill at the item's
  branch via `addLineToOpenBill` (owner decision 2026-12-06), so a missing tax rule rolls the whole
  dispense back (`422 TAX_RULE_MISSING`). If billing staff later remove that line from the draft
  bill, the stock stays dispensed (the ledger keeps the line id as a reference). Low stock = in-date
  quantity below the item's reorder level; the expiry warning window defaults to 60 days.
- **Lab and radiology** (HMS P5): an order is one test for one patient at one branch (an order
  request may hold up to 20 tests, one row and one bill line each; the `Idempotency-Key` is unique
  per test, and requests with one key are serialized by an advisory lock so parallel retries return
  the first orders). Status machine in `lab.rules.js`: lab `ordered → sample_collected → in_progress
→ resulted → released`, radiology without the sample step; results may be corrected until
  released; cancel only while `ordered`. Every step locks the order row, so two people cannot both
  collect a sample. Numeric values are flagged `low`/`high`/`normal` against the parameter's range
  (bounds count as normal, exact decimal comparison); text values are `abnormal` only when marked.
  Entered values keep a snapshot of the parameter's name, unit and range, so catalogue edits never
  change old results. **Released results are immutable** (service `409` and database triggers on
  orders, results and values); the simplest correction is a new order (no amend/version chain).
  Ordering bills a `diagnostic` line through `addLineToOpenBill`; cancelling removes it through
  `removeLineBySource` when the bill is still a draft, and leaves it on a finalized/paid bill (the
  answer says so; settle through billing). Result values never go to the audit log. Results are not
  shown in the patient app (owner decision 2026-12-06).
- **Nursing station** (HMS P6; off per hospital until switched on after a legal/DPDP review, decision D1): readings belong to an
  admission and are accepted only while it is `admitted` (service with a share lock on the admission,
  so a discharge committing at the same moment is seen, and a database trigger). A stay is one
  encounter: after a bed transfer the chart continues (the trend reads every admission row of the
  encounter) and a correction goes on the current admission. `recorded_at` (when taken; may be
  earlier in the stay for late charting, never in the future or before admission) is separate from
  `created_at` (when entered; the chart shows "entered …" when more than an hour later). Readings are
  never changed or deleted: a correction is a new full reading with `corrects_id` and a reason, and a
  reading is replaced at most once (partial unique index). Flags are computed when read, against the
  organization's current `vital_alert_ranges` (bounds count as in range; exact tenths comparison);
  no range means no flag. No early-warning score. The audit log records which readings were taken,
  never values or notes. Ranges apply to the whole organization; only organization-wide staff change
  them (`409 RANGES_ORG_WIDE`).
- **Clinical consultations** (HMS P7; off per hospital until switched on after a legal/DPDP review and clinical
  sign-off): a note belongs to one encounter and to the doctor (linked doctor profile) who wrote it.
  Starting a consultation from a queue token or appointment opens the visit's OPD encounter once
  (advisory lock per visit) and returns the doctor's open draft for it, or a new one (partial unique
  index: one draft per doctor and encounter), so repeated clicks are harmless. Drafts are visible to
  their author only; signing needs one written section, sets `signed_at`/`signed_by` and freezes the
  note and its prescription (triggers; notes are never deleted). Corrections are addenda (author
  only, Idempotency-Key, append-only). Prescription lines are free text written by the doctor,
  optionally linked to a pharmacy item of the note's branch; nothing checks doses or interactions.
  The pharmacy dispenses against a signed line through the P4 endpoint (`prescriptionItemId`, same
  patient by composite FK); a line with no dispense is "pending". The patient history endpoint
  returns each section only with its permission. Audit entries name note, addendum and prescription
  ids and the sections written, never the text.
- **Hospital intelligence** (HMS P8, no tables): `GET /analytics/intelligence` runs about a dozen
  aggregate queries in one `withTenant` transaction, each filtered by `organization_id` and the
  branch scope. "Today" and "this month" are each branch's local date (`now() AT TIME ZONE
br.timezone`); the period defaults to the last 30 days (organization time zone), at most 366 days.
  Definitions: beds of active wards; occupancy = occupied ÷ (beds − maintenance); a transfer is not
  a new admission; length of stay = admission to discharge of stays discharged in the period;
  pending lab orders = ordered, sample collected, in progress or resulted; turnaround = median
  ordered → released (`percentile_cont`); billed = finalized/part-paid/paid bills by finalization
  date (drafts and cancelled never), collected = payments by receipt date, outstanding = total −
  paid of finalized and part-paid bills; low stock as in the pharmacy alerts (60-day expiry window
  from `pharmacy.rules`); nursing counts current readings of the last 24 h with a vital outside the
  organization's `vital_alert_ranges` (counts only). A section is computed only with its module's
  read permission (`intelligence.rules.js` `SECTIONS`).
- **Role analytics** (no tables): `role-analytics` (Suntek-OPR) and `people-analytics` (Suntek-HRS)
  modules, routes → service → repository, one `withTenant` transaction per request, every query
  filtered by `organization_id` and the branch scope. Buckets come from `core/ranges.js`
  (`today` = 24 hours, `14d`, `6m` = six months ending this month) in the organization's time zone
  (`to_char(ts AT TIME ZONE tz, …)`), missing buckets filled with zero. Each view has one permission
  and each section its module's read permission. The doctor view takes no `branchId`/`doctorId`: it
  is the doctor profile linked to `req.auth.userId` (object ownership on the server), lab orders are
  those the caller placed. Clinical data are counts only; money is paise strings. Attendance rate =
  worked ÷ (worked + absent + incomplete). Web: `features/role-analytics` (dashboards, `TrendLine`,
  `KpiTile`, hidden data tables for every chart) and `features/analytics/OwnerBoard.jsx`,
  `WaitingForYou.jsx`.
- **Patient billing** (HMS P3, owner decision 2026-12-06): GST rates are `tax_rules` **data**
  (category consultation/diagnostic/bed/procedure/pharmacy/other, jurisdiction `IN`, rate,
  effective dates, source reference, draft → approved). No rate is in code. A line takes the approved
  rule in force for its category on its service date and keeps the rule id and rate (snapshot);
  no rule → `422 TAX_RULE_MISSING`. Line taxable = quantity × unit price and tax = taxable × rate,
  each rounded to the paisa (half away from zero, BigInt paise); bill totals are sums of the rounded
  lines. A single GST amount per line is shown (no CGST/SGST/IGST split yet; to confirm with the tax
  adviser). One **draft** bill per patient and branch; numbers `BILL-000001` from a per-organization
  counter. **Finalized bills are immutable** (lines change only on a draft; database trigger).
  Corrections: before finalizing, remove a line or add a negative adjustment line; after finalizing,
  cancel (only while nothing is paid) and open a new bill. Refunds are not built. Payments
  (cash/card/UPI/other) require an `Idempotency-Key`, lock the bill (`FOR UPDATE`), can never exceed
  the total (`409 OVERPAYMENT`) and are append-only.
- **Loans and advances** (P5): owner switches and HR limits, HR approval, Finance payout, fixed monthly
  payroll deductions (§3).

## 9. Web surfaces and main pages (`apps/web/src`)

**Staff/employee app** (`app/App.jsx`; pages listed in `products/routes.js` and `products/<key>/routes.jsx`; the HRS-only and OPR-only builds are the same app with one product):

| Area                 | Paths                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public pages         | `/login`, `/employee-login`, `/invite`, `/track/:code`, `/queue-display/:doctorId`, `/platform/*`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Signed in            | `/` (dashboard with role shortcuts), `owner` (owner dashboard: animated board with KPI tiles, charts and Waiting for you on top; hospital intelligence card when the hospital product is used), `insights` (My analytics: one dashboard per role held), `clinic` (with the hospital intelligence card for `intelligence.read`), `analytics`, `intelligence` (hospital intelligence: cards, beds, lab, billing, pharmacy, nursing, consultations; branch and date filters), `reception`, `patients`, `patients/new`, `patients/:id`, `admissions` (bed board, admit/transfer/discharge, ward and bed setup), `billing` (bills, `billing/bills/:id`, printable `…/print`, `billing/tax-rules`), `pharmacy` (stock, dispense, receive, alerts tabs; `pharmacy/items/:id` batches, ledger, adjust, write off; a pharmacist lands here), `lab` (worklist, new order, test catalogue; `lab/orders/:id` steps, result entry, release, cancel; a lab technician lands here), `nursing` (ward patients with latest readings and flags, alert ranges; `nursing/admissions/:id` record, correct, trend, all readings; nurses land here), `consultations` (doctor's worklist: today's queue and admitted patients with start/continue consultation; `consultations/notes/:id` draft editor with prescription, sign, signed view with addenda, order lab tests link), `patients/:id/timeline` (patient history, sections by permission), pharmacy **Prescriptions** tab (signed prescriptions to dispense), `doctors`, `privacy`, `messaging` |
| Workforce            | `tasks` (assign, monitor, workload), `requests` (shift and profile change approvals), `claims` (financial requests: HR decisions, repayments, owner audit); device card on `employees/:id`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| HR and payroll       | `attendance` (+ `register`, `settings`, `requests`, `team`, `employees/:id`), `leave`, `payroll` (+ `runs/:id`, `salaries`, `statutory`, `setup`), `employees` (+ `import`, `new`, `:id`), `holidays`, `company-setup`, `branches`, `users`, `audit`, `messages`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Employee's own pages | `my-attendance`, `my-tasks`, `my-leave`, `my-payslips`, `my-claims`, `my-requests` (shift, profile changes, device), `my-messages`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

**Patient website** (`patient/PatientApp.jsx`): `/` (sign in, then My hospitals and add by code),
`/clinic/:code` (QR landing; auto-joins; Book, My appointments, Family & privacy tabs),
`/track/:code`.

**Theme** ("Glass", owner's final choice 2026-12, replaces "Sunset Arcade"): Glacier (light) and
Provence (dark) tokens with the same roles in `styles/index.css`; follows the device scheme until the
person picks one with the header toggle (`lib/theme.js`, per browser) plus Performance mode (no
animation, no blur). Still radial glow background, glass sidebar/header/cards, pill controls, striped
tables, self-hosted Gloock + Schibsted Grotesk (OFL). Motion (rise-in, drawing charts, counting
numbers, growing bars, drawer/toast slides, check tick, shimmer, logo-trace loading screen) is off
under reduced motion. Two shades differ from the design board for WCAG AA (light ok text #2B765C,
dark muted #B8B1CB). Shared chart primitives in `components/charts.jsx` for the analytics phase.
Status colors always come with an icon or word. No gamification in clinical, payroll or money flows.

**Platform console** (`platform/PlatformApp.jsx`, served under `/platform` on the staff site):
sign-in, forced password change, client list and onboarding form, client detail (usage, owners,
new link, suspend/reactivate, history).

## 10. Configuration (every variable is in `.env.example` with comments)

| Group                              | Variables                                                                                                                                                                                                                                                 |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Core                               | `APP_ENV`, `APP_SECRET_KEY`, `PORT`/`API_PORT`, `LOG_LEVEL`                                                                                                                                                                                               |
| Database / Redis                   | `DATABASE_URL`, `DATABASE_MIGRATION_URL`, `REDIS_URL`                                                                                                                                                                                                     |
| Site addresses                     | `FRONTEND_URL`. `PATIENT_SITE_URL` is optional; when unset in a deployment it falls back to `FRONTEND_URL` and logs a warning                                                                                                                             |
| Sessions                           | `ACCESS_TOKEN_EXPIRE_MINUTES`, `REFRESH_TOKEN_EXPIRE_DAYS`, `PATIENT_SESSION_DAYS`                                                                                                                                                                        |
| SMS                                | `SMS_PROVIDER` (`console` locally, `msg91` deployed), `MSG91_AUTH_KEY`, `MSG91_OTP_TEMPLATE_ID`, `MSG91_OTP_VARIABLE`, `MSG91_APPOINTMENT_TEMPLATE_ID`, `MSG91_APPOINTMENT_VARIABLES`, `MSG91_MESSAGE_ALERT_TEMPLATE_ID`, `MSG91_MESSAGE_ALERT_VARIABLES` |
| WhatsApp                           | `WHATSAPP_PROVIDER` (`meta`/`console`/empty), `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_GRAPH_API_VERSION`, `WHATSAPP_APPOINTMENT_TEMPLATE`, `WHATSAPP_TEMPLATE_LANGUAGE`                                        |
| Sign-in codes on WhatsApp          | `WHATSAPP_OTP_PHONE_NUMBER_ID`, `WHATSAPP_OTP_TEMPLATE` (one Suntek number; SMS used when empty or as the org's fallback)                                                                                                                                 |
| Claim file storage                 | `STORAGE_PROVIDER` (`s3`/`local`/empty), `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE`, `LOCAL_STORAGE_DIR`                                                                                  |
| Oracle VM only                     | `deploy/oracle/.env.example`: `APP_DOMAIN`, `PATIENT_DOMAIN`, `ACME_EMAIL`, database passwords, `BACKUP_*`                                                                                                                                                |
| Web (public, baked into the build) | `VITE_API_BASE_URL` (`/api/v1`), `VITE_PATIENT_SITE_URL`, `VITE_APP_SURFACE` (`patient` for the patient build)                                                                                                                                            |

Production refuses to start without a real secret, TLS to the database and https site URLs, or when
connected as a superuser or BYPASSRLS database role.

## 11. How to run, test and seed

Local commands (full guide in `README.md`):

| Step                                                                                                      | Command                                                                                                                   |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Install and create `.env`                                                                                 | `make setup`                                                                                                              |
| Start PostgreSQL and Redis                                                                                | `make up`                                                                                                                 |
| Create the tables                                                                                         | `make migrate`                                                                                                            |
| Load a fictional demo hospital with **2 logins of every type** and a month of activity (prints them once) | `npm run seed:sample`; on staging add `-- --allow-deployed`; refused in production; `DEMO_PASSWORD` sets a fixed password |
| Run API :4000, staff app :5173 and patient website :5174                                                  | `make dev`                                                                                                                |

- In development, SMS and WhatsApp messages (including OTPs) are **printed in the API terminal**.
- Other commands:
  - `npm run org:create --workspace apps/api -- --name … --slug … --owner-email … --owner-name …`
  - `npm run platform:admin --workspace apps/api -- --email … --name …`
- Checks that must pass before committing:
  - `npm run lint && npm run format:check && npm test && npm run build`
  - `npm run test:integration --workspace apps/api` (needs `make up`; it recreates the
    `healthos_test` database)
- Browser journeys: `npm run e2e` (Playwright, throwaway `healthos_e2e_test` database).
- Test counts on 2026-11-22: API unit 202, web 62, API integration 367, E2E 4 (on branch `qa`
  from 2026-11-23: 35 E2E journeys with axe accessibility checks; 186 web tests with 82% line
  coverage from screen tests replaying recorded API responses; `docs/qa/README.md`). Every
  module has a cross-tenant isolation test; `route-authorization.test.js` checks every route's
  permission; `srs-access-hardening.test.js` covers object-level access
  for tasks, claims, shift/profile requests, devices and the owner dashboard.

## 12. Deployment state and the next manual steps

**Final deployment (P10, 2026-11-22): Oracle Cloud Always Free VM, database on the same server**
(owner's choice). Kit: `deploy/oracle` (`docker-compose.yml`: Caddy `web` with automatic HTTPS for
`APP_DOMAIN` + `PATIENT_DOMAIN`, `api`, one-shot `migrate` (the only migration runner, before the
API starts), PostgreSQL 17 `db` with TLS required and the certificate verified by the API
(`sslmode=verify-full`, private CA from `scripts/make-db-certs.sh`), `redis`; only `web` publishes
ports). App role created by `postgres-init/01-app-role.sh`: NOSUPERUSER NOCREATEDB NOBYPASSRLS.
Backups: `scripts/backup.sh` nightly 02:15 IST (systemd timer), local copies + an off-server copy
encrypted with an `age` public key (private key kept off the server); `scripts/restore-drill.sh`
monthly, restores into a scratch database and compares tables, row counts, RLS policies and the
latest migration. Rehearsed locally end to end and repeated in CI (`deploy-kit` job); static checks
in `apps/api/tests/oracle-deployment.test.js`. Guide: `docs/deployment/oracle-cloud.md` (VM, ports,
DNS, settings, first login, backups, updates, go-live checklist). **Owner decision still needed:**
how long database backups are kept in the backup bucket.

**Owner go-live steps** (guide §1–§10): create the VM in Mumbai or Hyderabad and reserve its IP, open
ports 80/443, point two DNS names at it, fill `deploy/oracle/.env`, start the stack, change the
bootstrap admin password, set up backups and run the first restore drill (record it, R-8), connect the
providers (MSG91 DLT templates, WhatsApp authentication template, private claim-file bucket).

No Render deployment of the product (removed 2026-11-24; `tests/deployment-blueprint.test.js`
fails if Render files return and checks that exactly one Oracle service runs migrations).

Operations guide: `docs/operations/runbook.md` (Oracle VMs only).

## 13. Not built / open items (say so plainly if asked)

**Not built:**

- Nursing and clinical notes are built (HMS P6/P7) but **off for every hospital** until Suntek switches
  them on after a legal/DPDP review and clinical sign-off (decision D1). Clinical P7 does not include: diagnosis suggestions,
  dose or interaction checks (deliberately none), an ICD-10 code list, printed prescriptions,
  e-prescriptions, notes or prescriptions in the patient app, co-signing or delegation, templates,
  attachments, notes by nurses, or ending the queue visit from the note.
- Billing: refunds, credit notes, CGST/SGST/IGST split, GSTIN/HSN/SAC on the printed bill, insurance
  or TPA claims (HMS P3 keeps one GST amount per line; confirm the invoice format with a tax adviser).
- Pharmacy: returns to stock (the `return` movement type exists, no endpoint yet), purchase orders
  and suppliers, stock transfer between branches,
  HSN codes per item.
- Lab and radiology: report files or images (DICOM/PDF; would go through `integrations/storage/`),
  results in the patient app, amending a released result (a new order instead), sample barcodes and
  accession numbers, analyser interfaces, rejecting a sample after collection, age/sex-specific
  reference ranges, a lab technician cancelling an order.
- Nursing: an early-warning score (needs a clinically approved scoring table), medication
  administration records (MAR), observation schedules and "due" reminders, care plans, fluid balance
  totals per shift, vitals for outpatients, charts in the patient app, notifying the doctor of an
  out-of-range reading.
- Cross-hospital history sharing (future, consent-based; ADR 0009).
- Overtime approval workflow.
- Employee documents (by owner decision only claim evidence is uploaded; P7a).
- Payroll retention job: detailed payroll is kept until the payroll adviser confirms a period; then an
  owner reminder + download before deletion will be built.
- WebSocket push (polling is used).
- Platform UI to create other platform admins (CLI only).
- Staff-user invite links inside a hospital (owners still create users with temporary passwords).
- Performance reviews (only messages).
- Automatic monthly accrual job (accrual is computed at read time).
- The SRS workforce gaps listed on 2026-11-21 are all **built** (P7a–f): temporary shifts in
  attendance, task reminders and review, leave approver per type + ask for information, message
  priority and read status, owner trends. Also built: WhatsApp employee sign-in codes (P4, needs a
  Meta-approved template to go live), loans and advances (P5), patient phone change (P8).

**Known limits:**

- Device registration is information only (owner decision): a second device may sign in; at most two
  employee sessions are active (a third ends the oldest).
- `team_leader` has no org-wide permissions (team rights come from "reports to").
  `department_manager` is limited to their own department plus their reports (Q-11 decided).
- Owners and admins hold every permission, but loans and salary advances are decided by the HR role
  only (owners see the analytics). Owners can also record loan payouts (they hold `claims.disburse`).

- A mid-month salary revision uses the period-end structure (a warning is shown).
- TDS is a manual monthly amount.
- Patients are visible to all branches of a hospital.
- Times are shown in IST.

**Open findings from the 2026-11-21 audit** (status as last recorded; the audit files are in git
history): S-8 job failures are only logged; S-9 the `*.code` redaction also hides PostgreSQL error
codes; S-11 GPS position and device ID are reported by the phone (documented limitation); D-2/D-3
doctors and departments wait for a decision on clinical departments; R-8 the restore drill must be
run and recorded on the real VM. Closed since: S-10 (`minimatch`, HMS P0), T-5/T-6 (E2E and coverage
floors exist), R-2 (staging kit built).

**Waiting on decisions or providers:** Q-2 (who accepts agreements; default any owner), Q-3 (final
agreement text from Suntek), how long database backups are kept (owner), the payroll retention
period (payroll adviser), a Meta-approved WhatsApp authentication template (P4 go-live), MSG91 DLT
templates, the private claim-file bucket.

**Needs professionals before real data:**

- A lawyer: DPDP Act and privacy notice text (including on WhatsApp). The final hosting is in India
  (Oracle Mumbai/Hyderabad).
- A payroll adviser: statutory rules and TDS.
- An external penetration test before scale-up.

## 14. Conventions and gotchas for anyone changing the code

- Follow `AGENTS.md` hard rules: no secrets in git; no hardcoded statutory values; `withTenant` +
  explicit `organization_id` filters; RLS enabled+forced in each new tenant table's migration; zod
  at the route boundary; `AppError(status, CODE, message)`; money as strings or BigInt; audit
  sensitive actions; never log OTPs, passwords, tokens, bank data or identity numbers (add keys to
  `REDACT_PATHS`).
- Every schema change ships with a Knex migration. Migrations on `main` must never be edited once a
  real database has run them; add a new one.
- zod is **v4** (`z.literal(x, { error })`, not `errorMap`).
- Knex row-lock skip is `.forUpdate().skipLocked()`.
- When writing files from scripts, never write a literal BOM character into JS; use `﻿` (ESLint
  `no-irregular-whitespace`).
- In the cloud build environment Docker Hub may rate-limit pulls, and `docker build` cannot reach the
  network proxy; build with a temporary Dockerfile copy that trusts the proxy CA (never commit it).
- gitleaks false positives (test fixtures, env var names) are allow-listed in `.gitleaks.toml`.
  Never allow-list a real secret.
- Commit messages end with the Co-Authored-By and Claude-Session lines used throughout the history.
  Do not put model names in commits or code.

## 15. Where to find more

| Topic                     | File                                                                  |
| ------------------------- | --------------------------------------------------------------------- |
| Original requirements     | `docs/healthos-platform-project-spec.json`                            |
| Rules for contributors    | `AGENTS.md`                                                           |
| Setup and overview        | `README.md`                                                           |
| API reference             | `docs/api.md`                                                         |
| HR rules                  | `docs/requirements/hr-attendance-leave-payroll.md`                    |
| Patients and consent      | `docs/requirements/patients-consent.md`                               |
| Queue                     | `docs/requirements/appointments-queue.md`                             |
| WhatsApp and SMS          | `docs/requirements/whatsapp-sms.md`                                   |
| Messages                  | `docs/requirements/employee-messages.md`                              |
| Architecture and security | `docs/architecture/README.md`, `docs/architecture/tenancy-model.md`   |
| Decisions                 | `docs/adr/0001`–`0012`                                                |
| Multi-product plan        | `docs/architecture/multi-product-plan.md`, `multi-product-reviews.md` |
| Roadmap                   | `docs/roadmap.md`                                                     |
| Deploy                    | `docs/deployment/oracle-cloud.md`, `docs/deployment/staging.md`       |
| Operations                | `docs/operations/runbook.md`, `docs/operations/self-hosted-runner.md` |
