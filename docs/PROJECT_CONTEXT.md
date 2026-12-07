# HealthOS: complete project context

> **You are on a demo branch.** Branch roles (owner, 2026-12-07): **`demo_for_oracle` is the client
> demo** (Oracle Cloud VM) and all new demo work lands there (feature branch → pull request into
> `demo_for_oracle`); **`demo2`** (Render) is a **frozen reference**, not updated unless the owner
> asks; **`main`** is the product, brought up to date from `demo_for_oracle` through its own process
> (feature branch → `qa` → `main` → release tag → production deploy) using `CHANGES-FOR-MAIN.md` as
> the complete list. A demo branch is `main` plus demo-only changes (free Render blueprint or the
> Oracle demo kit, codes on screen for any number, no SMS/WhatsApp keys, nightly reset to fresh
> fictional data, demo logins box). It is **never merged into `main`**, and `main` is **never merged
> into a demo branch**: a fix from `main` is cherry-picked in a pull request. Guides:
> `docs/deployment/demo-for-oracle.md` (and the frozen `docs/deployment/demo2-setup.md`), logins:
> `DEMO.md`.
>
> 2026-11-23: PR #32 (demo2 → main) was merged by mistake and reverted on `main` by PR #33; `demo2`
> records the revert with `git merge -s ours` and now includes PR #31 (brand rename). The demo seed
> no longer fails on Fridays, creates the platform logins first, and the nightly reset re-seeds a
> seed that did not finish (this was the cause of the platform-console 401).
>
> 2026-11-23 (later): the demo seed covers every implemented scenario (`scripts/demo-seed-more.js`:
> 5 hospitals in the platform console, 4 doctors, 17 patients, 16 employees, today's queue in every
> state, tasks, claims, corrections, profile/shift requests, payroll awaiting approval, privacy
> requests). It prints a per-module count and exits non-zero below the minimums; CI job
> `demo-seed` runs it for all 7 weekdays with no API keys. Logins and contents: `DEMO.md`.
>
> 2026-11-23 (evening): the demo is now ONE Render service (`healthos-demo2-api`) that serves the
> API, the staff app (`/`), the platform console (`/platform`) and the patient site (`/patient/`),
> reading its own address from `RENDER_EXTERNAL_URL` (`DEMO_SERVE_WEB=true`). Re-created services
> got a new suffix and the hardcoded `/api` forwarding broke every sign-in; this removes it.
>
> 2026-11-23 (owner request): every one of the 16 demo employees has **3+ leave requests** (approved
> in the past, pending, rejected, some cancelled; decided by their own manager/team leader, else HR)
> and **one salary advance and one loan** rotating through pending / awaiting payout / paid with an
> instalment recovered / rejected. Minimums raised (48 leave, 36 claims); `demo:check-pages` checks
> 3+ leave and 2+ claims per employee (175 checks). The seed also no longer fails in January–February
> (current-year opening balances) or on the 1st–2nd of a month (decided attendance corrections stay
> out of last month's locked payroll). The demo database moved to a new Neon project
> `healthos-demo2` (Singapore); the old Neon projects had been deleted. `DEMO.md` rewritten by role and
> scenario.
>
> 2026-11-24 (owner's test report + requests; full list and what to port: `CHANGES-FOR-MAIN.md`):
> products never bought or **cancelled are invisible** (API 404, no menus), suspended stays view
> only; **admin** has everything except new owner-only permissions (`owner.dashboard`,
> `agreements.manage`, `payroll.approve`) and cannot create admins; **clinic manager** has no HR
> data; the **owner approves loans above HR's limit**; **grouped menu** (`app/navigation.js`),
> phone menu, breadcrumbs, role-based first page, **Waiting for me** inbox, **Check in / Check out
> in the header** (location + code; demo shows the code); task start/deadline not before today
> (IST); owner dashboard numbers unified with their pages and a Clinic section; demo seed has six
> months of history; the nightly reseed runs with a heap cap (free-plan out-of-memory loop).
>
> 2026-12-03: the demo hospital code is **`sunrise`** (Sunrise Hospital, logins `@sunrise.test`) and
> no seeded name, record or on-screen text says "demo". An old `DEMO_HOSPITAL_CODE` /
> `VITE_DEMO_HOSPITAL_CODE` of `demo2` is read as `sunrise` (`config/env.js`, `web/src/lib/demo.js`),
> so the Render service reloads as `sunrise` without a manual step.
>
> 2026-12-06: audit of the branch before new features (`docs/audit/DEMO2_AUDIT_2026-12-06.md`) and
> the **HMS integration roadmap** (`docs/roadmap/hms-integration-roadmap.md`, phases P0–P8; porting
> record in `CHANGES-FOR-MAIN.md` §8). Owner decisions: clinical notes and nursing vitals are built
> on `demo2` with fictional data (P6/P7); GST rates are **data** (effective-dated, per category,
> never constants; demo sample rates consultation/diagnostic/bed/procedure 0 %, pharmacy 12 %, other
> 18 %, to be verified with a tax adviser); new staff roles `pharmacist` and `lab_technician`;
> dispensing medicine adds a pharmacy line to the patient's open bill (opening one if none). Each
> phase is a **feature branch `feature/hms-pN-...` and a pull request into `demo2`**. A future branch
> `demo_for_oracle` = `demo2` plus the Oracle deployment files; both are kept working (superseded
> 2026-12-07: new work goes into `demo_for_oracle`, `demo2` is frozen). No other branch is touched.
> P0: `main`'s Q5 race fixes, the `minimatch` advisory, **shared-login
> protection** (`src/demo/protection.js`, only with `DEMO_RESET_DAILY`: the demo hospital's logins
> and `@sunrise.test` console logins cannot change password, are never locked, keep their roles and
> status; the console cannot suspend, re-plan or reconfigure the demo hospital, answer
> `403 DEMO_PROTECTED`; visitors' own hospitals are unaffected) and CI job **Demo deploy rehearsal
> (as on Render)** (render.yaml's build, start and environment, then `scripts/demo-rehearsal-check.js` and
> `demo:check-pages`).
>
> 2026-12-06 **P2** (migrations 33–34): **encounters** (patient visits) and **inpatient care**:
> wards, beds, a bed board, admit, transfer and discharge (`/encounters`, `/ipd/*`; web page
> **Admissions & beds** at `/admissions`). Admission locks the bed (`FOR UPDATE`), checks the
> `Idempotency-Key` under the lock and relies on partial unique indexes (one active admission per bed
> and per patient). New permissions `ipd.read`, `ipd.manage` and `ipd.notes` (admission notes and
> discharge summaries: clinical staff only, never reception).
>
> 2026-12-06 **P3** (migration 35): **patient billing and payments** (`/billing/*`; web page
> **Billing & payments** at `/billing`, tax rules at `/billing/tax-rules`). GST is **data**:
> `tax_rules` (category, rate, effective dates, source reference, draft → approved; approved rules are
> immutable, only owner/admin hold `tax_rules.manage`). Each bill line looks up the approved rule in
> force for its category and service date and **snapshots** its id and rate (no rule → `422
TAX_RULE_MISSING`). One draft bill per patient and branch; a finalized bill never changes
> (database triggers); corrections are a cancellation (no payments yet) or a negative adjustment
> line while still a draft. Payments need an `Idempotency-Key`, lock the bill and can never exceed
> the total. `addLineToOpenBill` lets P4 (pharmacy dispense) add a line to the patient's open bill.
> New permissions `billing.read/manage/pay`, `tax_rules.manage`.
>
> 2026-12-06 **P4** (migration 36): **pharmacy inventory and dispensing** (`/pharmacy/*`; web page
> **Pharmacy** at `/pharmacy`, item detail at `/pharmacy/items/:id`). Items per branch with a sale
> price and reorder level; batches with expiry and quantity (never below zero); an append-only stock
> ledger (`inventory_movements`). Dispensing locks the item and its batches, takes the batch that
> expires first and **never an expired one** (expired on its expiry date), refuses short stock (`409
INSUFFICIENT_STOCK`), needs an `Idempotency-Key`, and in the same transaction adds a pharmacy line
> with its GST rule to the patient's open bill (owner decision 2026-12-06); no tax rule → the whole
> dispense rolls back (`422`). New roles **`pharmacist`** and **`lab_technician`** (the latter has
> patient look-up only until P5). New permissions `pharmacy.read/manage/dispense`.
>
> 2026-12-06 **P5** (migration 37): **lab and radiology** (`/lab/*`; web page **Lab & radiology** at
> `/lab`, order detail at `/lab/orders/:id`). A test catalogue (lab tests with result fields and
> reference ranges; radiology studies with a modality; org-wide or per branch, price). Doctors and
> receptionists order tests (walk-ins; owner decision 2026-12-06) with an `Idempotency-Key`; each
> test is a `diagnostic` line (0 % in the demo rules) on the patient's open bill in the same
> transaction (no tax rule → `422`, nothing ordered). Lab technicians collect samples, enter
> results (abnormal flag computed from the range) or a typed radiology report (findings and
> impression; no files) and release them. Status machine enforced in the service; **released results
> are immutable** (a correction is a new order; database triggers). Cancelling only before sample
> collection; the charge leaves a draft bill, on a finalized bill it stays. Result values are
> clinical: `lab.results` (not the front desk, like `ipd.notes`); results are staff-only, not in
> the patient app. New permissions `lab.read/order/process/release/results/manage`.
>
> 2026-12-06 **P6** (migration 38): **nursing station** (`/nursing/*`; web page **Nursing station**
> at `/nursing`, a stay's chart at `/nursing/admissions/:id`). Built on `demo2` with fictional data
> by owner decision; **port to main only after a legal/DPDP review** (it reverses the pilot decision
> "no clinical records"). Nurses record vital signs (temperature, pulse, respiratory rate, BP, SpO2,
> pain 0–10, optional blood sugar, intake/output) and a nursing note for **admitted** patients, with
> an `Idempotency-Key`. Readings are **append-only** (database trigger); a correction is a new row
> naming the reading it replaces, with a reason. **No clinical threshold is in the code and no
> early-warning score is computed:** each organization keeps its own `vital_alert_ranges` (set by
> owner/admin/clinic manager) and readings outside them are flagged low/high in colour and word. The
> demo seed's ranges are marked "Sample ranges for training; set by your clinical team". Input
> limits (pulse 0–300, SpO2 0–100 …) only reject typing errors. New permissions
> `nursing.read/record/manage` (doctors read; reception, pharmacy, lab and HR none).
>
> 2026-12-06 **P7** (migration 39): **clinical consultations** (`/clinical/*`; web pages
> **Consultations** at `/consultations` (a doctor's worklist), a note at `/consultations/notes/:id`,
> and **Patient history** at `/patients/:id/timeline`). Built on `demo2` with fictional data by owner
> decision; **port to main only after a legal/DPDP review and clinical sign-off** (it reverses the
> pilot decision "no clinical records"). A doctor starts a consultation from a queue token,
> appointment or admitted patient (an OPD encounter is opened once per visit) and writes a note
> (chief complaint, history, examination, assessment with an optional free-text ICD-10 code, plan,
> follow-up date) with a prescription (structured free-text lines, optionally linked to a pharmacy
> item). A draft is seen only by its author; the author signs it and the note and prescription
> become **immutable** (database triggers); corrections are append-only addenda. **No clinical rules
> in code** (no diagnosis suggestions, no dose or interaction checks). Pharmacists see signed
> prescriptions only (never the note) and dispense against a line through `POST /pharmacy/dispenses`
> (`prescriptionItemId`). The patient history shows each section only with its permission (checked on
> the server). New permissions `clinical.read/write/sign` and `prescriptions.read`; **clinical
> authorship belongs to doctors**: owners, admins and clinic managers read but never write or sign
> (decided 2026-12-06), nurses read, reception and lab none.
>
> 2026-12-06 **P8** (no migration): **hospital intelligence** (`GET /analytics/intelligence`, web
> page **Hospital intelligence** at `/intelligence` plus a summary card on the owner dashboard and
> on "Clinic today"). Read-only aggregates of P2–P7 data for the caller's branches: beds and
> occupancy, admissions/discharges and average length of stay, lab orders by status, pending and
> median turnaround, billed/collected (today, month to date, period; paise strings) and outstanding,
> low stock and expiry, out-of-range nursing readings (counts only), signed notes and drafts. New
> permission `intelligence.read` (owner, admin, clinic manager); each section also needs that
> module's read permission. Optional `branchId` (own branches only) and `from`/`to` (default last
> 30 days, at most 366). Suntek-OPR only: an HR-only organization's owner dashboard is unchanged.
>
> 2026-12-07 (owner: "analytics and animations are a crucial part of the company") **role
> analytics dashboards** (no migration). One animated dashboard per role at **My analytics**
> (`/insights`, a tab per role the person holds; plain employees open it from My attendance so their
> short menu stays unfolded): clinic manager, doctor (own numbers only), front desk, ward (nurse,
> counts only), pharmacy, lab, HR and the employee's own figures. Endpoints
> `GET /analytics/role/<clinic|doctor|nursing|pharmacy|lab|reception>?range=today|14d|6m` (Suntek-OPR)
> and `GET /analytics/role/hr`, `GET /me/analytics` (Suntek-HRS). The **owner dashboard** gains a
> board on top (KPI tiles, patients seen by range, staff in today ring, six months of payroll,
> collections, and **Waiting for you**), the month sections stay below. Waiting for you approves
> leave and attendance corrections inline (tick and toast) or from a details drawer (reject needs a
> comment); loans/claims (amount and months to decide) and payroll (approval is final) open their
> page. **No Undo** (decided 2026-12-07): no approve endpoint can be reversed (cancelling approved
> leave is a different action), so the toast says where to reverse it instead of faking an undo.

> 2026-12-07 (owner): **`demo_for_oracle` becomes THE client demo**; `demo2` becomes a frozen
> reference (Render), no longer updated unless the owner asks. New demo work goes into
> `demo_for_oracle` directly (this replaces the 2026-12-06 rule "pull requests into `demo2`, then
> `demo2` → `demo_for_oracle`"). `main`, not updated since 2026-11-24, will be brought up to date
> from `demo_for_oracle` through `main`'s release process, and the owner does not want to miss any
> change: `CHANGES-FOR-MAIN.md` is now the complete, ordered porting plan (master table, conflicts
> to expect on `main`, migration numbering, and appendix A classifying every commit not on `main`).
> Every pull request into `demo_for_oracle` adds its row there in the same pull request.

**Read this first.** It is the single source of truth for what HealthOS is, what has been built, the
decisions taken and why, and where everything lives. It was written from the code and Git history
(not from memory), on 2026-11-13, at commit `38efeda`.

If this file and the code ever disagree, **the code wins**: fix this file in the same change. Update it
whenever a feature, decision, setting or deployment fact changes.

**Last updated 2026-12-07** on `demo_for_oracle` (branch roles and porting plan; see the banner
above). Before that, 2026-11-22 after PRs #2–#27 were merged into `main` (commit `0ee3bc6`): every
section was re-checked against the code. All planned build phases are merged; what remains is the
owner's go-live work (§12, §16).

### Existing application status (verified current state vs history)

- This is an **existing HealthOS application**, not a new project. Verified features and evidence:
  `docs/audit/FEATURE_INVENTORY.md`.
- **Branches (owner, 2026-12-07):** `main` = the product (feature branch → PR into `qa` → PR `qa` →
  `main` → release tag → manual production deploy, `docs/operations/release-process.md`); `qa` =
  staging; **`demo_for_oracle`** = the client demo (one Oracle Cloud VM, fictional data, nightly reset,
  codes on screen; its guide and `CHANGES-FOR-MAIN.md` live on that branch only); **`demo2`** = frozen
  reference of the old Render demo; `demo` was deleted. A demo branch is never merged into `main` and
  `main` is never merged into a demo branch.
- **Release from the demo (owner, 2026-12-07).** Everything built on the demo branches (HMS P1–P8,
  migrations 33–39, round-1 fixes, glass theme, role analytics) came to `main` in one release through
  `release/from-demo`: `demo_for_oracle` with its demo-only parts removed (nightly wipe, shared-login
  protection, every code on screen, single-service hosting, demo login panel, Render files), then
  `main` merged in once. `apps/api/tests/no-demo-runtime.test.js` fails if demo-only code returns.
  Plan and owner decisions D1–D5: `docs/operations/release-from-demo-plan.md` on branch
  `docs/release-from-demo-plan`. D1: nursing (P6) and clinical notes (P7) are per-hospital modules,
  **off by default** (migration 40, `subscriptions/modules.js`, platform console "Modules" card).
  The fictional sample hospital (`scripts/seed-demo.js`, with six weeks of hospital data) runs in
  development, on staging with `--allow-deployed`, and **never in production** (`scripts/seed-guard.js`).
- **Branch `qa` (owner request 2026-11-23):** the QA testing area. Created from `main` (`60e924b`); the
  automated testing pipeline is built there phase by phase (Q0–Q9, `docs/qa/README.md`) and merged
  into `main` by pull request when the owner decides (Q0–Q2 merged 2026-11-23: tests, CI and docs
  only, no application code). **`main-before-qa`** keeps `main` exactly as it was before that merge
  (`60e924b`), to restore if ever needed. `demo2` is never touched by QA work.
- **Staging server (owner, 2026-11-23; replaces "no staging environment"):** a permanent staging VM
  separate from production (`docs/deployment/staging.md`). `qa` deploys there automatically after CI;
  production is deployed by hand from a release tag on `main` (`docs/operations/release-process.md`).
  Alerts: GitHub email (Monitor workflow issues) and Telegram. Staging shows a STAGING banner, holds
  fictional data only and can never send SMS/WhatsApp (`deploy/oracle/scripts/lib.sh` checks).
  Kit built and rehearsed in CI (`staging-kit`, green since 2026-11-23 run 123); the VMs, DNS and
  GitHub secrets are owner actions.
- **QA Q3 static security (owner, 2026-11-24):** Dependabot weekly into `qa` (npm, Actions, Docker,
  Compose; security updates to `main`); Trivy from a digest-pinned image (never `trivy-action`,
  hijacked March 2026) blocks on HIGH/CRITICAL dependency and configuration findings and on fixable
  HIGH/CRITICAL findings in the images built here (PostgreSQL/Redis and unfixed findings are
  reported); ten more project Semgrep rules instead of CodeQL; SonarQube Cloud free plan (tests and
  fixtures excluded, about 40k lines) with a temporary in-CI SonarQube until `SONAR_TOKEN` is set
  (`docs/qa/sonarqube-cloud.md`), report only. The scans made the web images non-root (Caddy uid
  10001, 2.8 → 2.11), removed npm from the API image and bound the dev database/Redis to
  127.0.0.1. Owner reviews the reported findings two weeks after the merge (`docs/qa/README.md`).
- **QA Q4 database tests (2026-11-24):** pgTAP (`apps/api/tests/db`, `npm run qa:db-tests`, `qa.yml`)
  checks the migrated schema against the hard rules (RLS forced on every tenant table with two named
  platform-level exceptions, keys, types, timestamptz, statutory-rule columns) and the nine
  immutability/append-only guards on fictional rows; `tests/integration/migrations.test.js` applies,
  rolls back and re-applies all migrations and requires an identical schema.
- **QA Q5 transactions and concurrency (2026-11-24):** `tests/integration/concurrency.test.js` fires
  parallel requests at the real API and database (bookings, walk-in tokens, leave quota, claims, loan
  repayments, payroll approval) and checks that a payroll approval refused half-way leaves no
  repayment, audit entry or message. It found and fixed two idempotency bugs: a booking retried while
  the first request was still running got an error instead of the booking (the key is now checked
  again under the doctor lock), and a parallel claim retry got a 500 (now `ON CONFLICT DO NOTHING`
  and the stored claim). A claim key used by another employee now returns `409
IDEMPOTENCY_KEY_REUSED` instead of that employee's claim. A durability test keeps PostgreSQL's
  `fsync`/`synchronous_commit`/`full_page_writes` on in the Oracle stack.
- **QA Q6 API contract (2026-11-24):** `docs/openapi/healthos.yaml` (OpenAPI 3.1, 24 critical
  operations). `tests/integration/contract.test.js` validates every response of the critical flows
  against it (ajv) and fails if a documented path disappears; Redocly lints it and Newman runs
  `qa/newman` (112 assertions: auth, 401/403/404, idempotency, money as strings) against the
  E2E-seeded API in `qa.yml`, both from images pinned by digest.
- **QA Q7 performance: postponed** (owner, 2026-11-24) until the Oracle staging VM exists.
- **QA Q8 runtime security (2026-11-24):** OWASP ZAP 2.17 in `qa.yml`, only against throwaway stacks:
  a signed-in active scan of every OpenAPI operation (`qa/zap/api-scan.yaml`; first run about 12,000
  attack requests, no 5xx, no High/Medium/Low alert) and a passive scan of the production-like
  `deploy/oracle` stack (`qa/zap/baseline.yaml`). High-risk alerts block unless accepted with a reason
  in `qa/zap/accepted.json`; the rest are reported.
- **QA Q9 gate (2026-11-24):** `ci.yml` calls `qa.yml` on every pull request and ends with one
  `QA gate` job (`scripts/qa/gate.js`): one summary table per run; fails if any job failed or was
  cancelled. The push after a merge into `qa` repeats nothing unless staging is set up (saves Actions
  minutes on the free private allowance); pushes to `main` run the full CI. Owner: require `QA gate`
  in branch protection for `qa` and `main`.
- **Oracle Cloud only (owner, 2026-11-24; replaces the 2026-11-21 note).** The project deploys only to
  Oracle Cloud (`deploy/oracle`): staging from `qa`, production from release tags on `main`, local
  development with `docker-compose.yml`. All Render and Neon configuration was removed from the
  repository (`render.yaml`, `render.decoupled.yaml`, `docs/deployment/render-neon.md`, `DEMO.md`,
  `docs/deployment/demo-setup.md`); a test fails if they return. The **only** live deployment today is
  the `demo2` client demo on Render, from its own branch (API
  `https://healthos-demo2-api-6m1j.onrender.com`); it is shut down at go-live. All other Render services
  and the GitHub **Settings → Environments** entries (`<branch> - <service>`, written by Render's
  GitHub integration, not by our workflows) are old and unused: the owner deletes them. **Treat `demo`
  as if it did not exist.**
- **Final deployment (owner, 2026-11-22): one Oracle Cloud Always Free VM with PostgreSQL on the same
  server**, a **new, empty database**, using `deploy/oracle` (§12). No data from Render or Neon is
  carried over.
- Suntek work is merged into `main` through reviewed pull requests (PRs #2–#27): P0, P1 (S-6), P2,
  P3a–P3d, P4, P5 (a+b), P6, P7 (a–f), P8 and the P10 deployment kit are **TESTED** (see §16).
- **No staging environment exists.** Nothing on the Suntek branches has been staged or
  production-validated.
- Latest measured tests (2026-11-22, `main` at `0ee3bc6`; CI uses PostgreSQL 17 + Redis 7):
  lint/format clean; API unit 202/202; web 62/62; builds pass; API integration 367/367; browser E2E
  4/4; npm audit and Semgrep clean; the `deploy-kit` CI job starts the production stack and runs a
  backup and restore drill.
- Open findings and their status: `docs/audit/REMEDIATION_LOG.md`. Plan: `docs/IMPLEMENTATION_PLAN.md`.
- Business rules that must not change without owner approval: §3 and `docs/audit/OWNER_DECISIONS_RECONCILIATION.md`.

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

| Item                     | Value                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repository               | `github.com/anish-2025dev/health-opr`. **Branch `main`** = the product (feature branch → PR into `qa` → `qa` → `main` → release tag; owner merges). **`demo_for_oracle`** = the client demo; **`demo2`** = frozen reference. The original spec mentioned `Negi270804/Hlt-OPR`, which was inaccessible                                                                                              |
| Product owner            | The user in the build conversations (account owner of the repo)                                                                                                                                                                                                                                                                                                                                    |
| Teammate seen in history | **Nikhil Negi**: edited `render.yaml` directly on GitHub (free plan, migrations in build, API URL `healthos-api-gjr1`)                                                                                                                                                                                                                                                                             |
| Hosting (final)          | **Oracle Cloud Always Free VM** (Mumbai or Hyderabad), Docker Compose from `deploy/oracle`: Caddy (HTTPS, both websites, `/api` proxy), API, PostgreSQL 17, Redis. Not created yet (owner action)                                                                                                                                                                                                  |
| Hosting (temporary)      | None for the product. Only the `demo2` client demo runs on Render (its own branch); shut down at go-live                                                                                                                                                                                                                                                                                           |
| Live API URL             | Demo only: `https://healthos-demo2-api-6m1j.onrender.com` (`demo2`). The product is not deployed until the Oracle VMs exist                                                                                                                                                                                                                                                                        |
| Live web URLs            | Product: none yet (Oracle VMs pending). Demo: Render dashboard                                                                                                                                                                                                                                                                                                                                     |
| CI                       | GitHub Actions `.github/workflows/ci.yml`: lint, format, unit tests per product, all surface builds; services job (migrations, integration tests, readiness smoke); Playwright E2E; npm audit + Trivy + Semgrep (rules proven by examples); **gitleaks** secret scan; `deploy-kit` (production stack, backup, restore drill, Trivy image scan); `staging-kit`. `qa.yml`: test inventory, SonarQube |

## 3. Product decisions made by the owner (do not silently reverse)

| Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Where recorded                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Stack: "MERN-style" but **PostgreSQL** chosen over MongoDB (relational, RLS, money, transactions) → effectively PERN                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | ADR 0002, 0003                                                           |
| Deploy on **one Oracle Cloud Always Free VM, database on the same server** (owner, 2026-11-22; replaces the earlier Render + Neon plan, which stays only until go-live)                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `deploy/oracle`, `docs/deployment/oracle-cloud.md`                       |
| **Attendance**: no QR. Employee opens app → taps Check in → server verifies phone location inside branch radius (**default 10 m**, per branch) → SMS OTP to the employee's own mobile → saved only if **both** pass. First mark = in, second = out                                                                                                                                                                                                                                                                                                                                                                                                   | `docs/requirements/hr-attendance-leave-payroll.md` §2.3                  |
| Logins: staff = **email + password**; employees = **company code + mobile + OTP** (account auto-created on first OTP sign-in); patients = **phone + OTP** on the patient website                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | ADR 0008, 0009                                                           |
| HR and clinic built **in parallel**; **day rate basis chosen by admin** (calendar / working / fixed days); **leave approval levels configurable per leave type** (1 or 2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | HR requirements doc                                                      |
| Employees see their own OT, leave, late entries, holidays, half days; admins configure deductions/policies; payslips from attendance (late + half-day deductions)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | HR requirements doc                                                      |
| **No statutory rates hardcoded**; the org's adviser enters and approves effective-dated rules                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | ADR 0007                                                                 |
| Medical history / clinical notes: **out of scope for the pilot** (built as HMS P6/P7 with fictional data, owner decision 2026-12-06). **2026-12-07 decision D1:** the code ships to `main` with the release from the demo, but nursing and clinical notes are **off for every hospital** until Suntek switches them on per hospital (platform console, migration 40) after a legal/DPDP review, and for clinical notes also clinical sign-off                                                                                                                                                                                                        | This file                                                                |
| **Patient website on its own address**; one patient account can join many hospitals with each hospital's code (once); each hospital keeps its own records. **Cross-hospital history sharing is a future, consent-based feature, not built**                                                                                                                                                                                                                                                                                                                                                                                                          | ADR 0009                                                                 |
| **WhatsApp may register patients** (owner reversed the original "never creates profiles" rule on 2026-11-13), with privacy notice first and family members pending staff check                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | ADR 0010                                                                 |
| **Platform console** for onboarding hospitals with one-time owner invite links                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | ADR 0011                                                                 |
| **Bulk employee upload** from Excel/CSV                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `docs/api.md`                                                            |
| Git policy: work on a feature branch; product changes go by PR into `qa`, then `qa` → `main` (**the owner reviews and merges**); demo work goes by PR into `demo_for_oracle` (2026-12-07). Never merge `main` into a demo branch or a demo branch into `main`; never update `demo` or `demo2` (frozen) unless the owner asks                                                                                                                                                                                                                                                                                                                         | `AGENTS.md`, conversations 2026-11-21 and 2026-12-07                     |
| **2026-11-22 uploads:** only **claim/loan evidence** is uploaded (tasks and leave stay text); files go to the **cheapest object storage, never PostgreSQL** (S3-compatible adapter: Oracle Object Storage, Cloudflare R2, AWS S3); photos compressed in the browser to about 1 MB, PDFs up to 5 MB, 3 per request; insurance/other evidence deleted **90 days after the decision**, loan/advance evidence **60 days after full repayment**; detailed payroll is **kept** until the payroll adviser confirms a period (then an owner reminder + download before deletion)                                                                             | `modules/hr-claims/attachments.js`, `integrations/storage`, migration 28 |
| **2026-11-21 loans and advances:** the owner switches loans and salary advances on or off **separately** (off by default) and sets the **most HR may approve** for each; owners do **not** approve, they see the loan analytics; HR approves up to the limit (a lower amount is allowed) and sets the number of months; the money is paid out **in one go** and a **Finance** user records the expected date, then the paid date and reference; repayment is a **fixed monthly payroll deduction** starting the month after payout (last month takes the remainder); terms are fixed at approval, so later setting changes never alter earlier loans | `modules/hr-claims/loans.js`, migration 26                               |
| **2026-11-21 sign-in codes:** employee sign-in and attendance codes go on **WhatsApp from one Suntek number**; if WhatsApp fails, SMS is used only when the organization's **SMS fallback** is on (owner or Suntek can switch it; on by default); employee numbers are entered by HR and need no extra verification (patient number changes do, P8)                                                                                                                                                                                                                                                                                                  | `modules/otp`, `docs/audit/OWNER_DECISIONS_RECONCILIATION.md`            |
| **2026-11-22 brand:** the products are named **Suntek-HRS** (HR, code `SUNTEK_MGT`) and **Suntek-OPR** (hospital operations, code `SUNTEK_OPS`); "HealthOS" is shown as **Suntek** in the app. New hexagon "S" logo in the Sunset colors (`apps/web/public/logo.svg`, also the favicon). Internal identifiers (product codes, `PRODUCT_MODE`, folders, cookie and package names) keep their old names on purpose                                                                                                                                                                                                                                     | migration 32, `apps/web/public/logo.svg`                                 |
| **2026-11-22 P7 decisions:** department managers see only their own department plus their own reports (Q-11); a team is the people under the same manager or team leader (Q-12); task and leave details stay text in the database, only claim/loan evidence is uploaded                                                                                                                                                                                                                                                                                                                                                                              | `auth.departmentScope`, `docs/audit/OWNER_DECISIONS_RECONCILIATION.md`   |
| **2026-11-21 deployment decision:** `demo` is obsolete and will be deleted after `main` is complete (treat it as non-existent; never merge into it); the current Render deployment of `main` is temporary; the final deployment is Azure or Oracle Cloud (cheaper one) on a **new database**, with no data carried over                                                                                                                                                                                                                                                                                                                              | Owner, conversation 2026-11-21                                           |
| **2026-11-22 decisions:** no Render: the product will run locally, then deploy to **Oracle Cloud** (chosen later the same day: Always Free VM, database on the same server; no paid service without approval); no staging environment for now; demo clients will **register again** on the real product (no subscription backfill); a new agreement version must be **re-accepted** before the product can be used; a second device is allowed (device registration is information only); max two active employee sessions                                                                                                                           | `docs/audit/OWNER_DECISIONS_RECONCILIATION.md`                           |
| **2026-11-23 staging and releases:** permanent staging VM (Oracle Always Free, separate from production) deployed automatically from `qa`; production only by a manual "Deploy to production" run with a release tag on `main` that passed CI, by people in `PRODUCTION_DEPLOYERS`; alerts by GitHub email and Telegram; STAGING banner (build setting `VITE_ENV_LABEL`); Oracle account to be on Pay As You Go with a budget alert                                                                                                                                                                                                                  | `docs/deployment/staging.md`, `docs/operations/release-process.md`       |
| **2026-11-23 QA pipeline:** repository stays **private**; only free tools (no Snyk; Semgrep instead of CodeQL, which needs paid Code Security on private repos; SonarQube Cloud free plan or a temporary in-CI SonarQube); ACID/concurrency tests in **Vitest on real PostgreSQL** (not pytest); Knex stays the only migration tool (no Flyway/Liquibase, ADR 0005); heavy jobs (k6, ZAP, image scans) kept off the fast per-push path                                                                                                                                                                                                               | `docs/qa/README.md`                                                      |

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
  used for platform-level tables (patient accounts, platform console aggregates) and the WhatsApp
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
| 9   | patient_accounts               | patient_accounts, patient_account_otps, patient_account_sessions, patient_account_clinics (platform-level, no tenant RLS)                                                                                                                                                                                                                                                                                                                                                                                                    |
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

**Deployment status of migrations:** 1–32 are on `main`; 33–40 (HMS P2–P7 and the module switches) come to `main` with the release from the demo (`release/from-demo`, 2026-12-07). Nursing (38) and clinical notes (39) ship **switched off for every hospital**: Suntek turns them on per hospital (migration 40) only after the legal/DPDP review, and for clinical notes also after clinical sign-off. The old `demo` branch has 1–13 only and is
not updated. On the Oracle VM the one-shot `migrate` service applies them before the API starts. The final deployment starts from a **new, empty database** and runs every migration once,
so the state of the current Render/Neon databases does not matter (the old Neon check, Q-16, is closed).

IDs are UUIDs; money is `numeric` and handled as strings or BigInt paise; timestamps are `timestamptz`;
`date` columns come back as `'YYYY-MM-DD'` strings (pg type parser).

## 6. API map (`/api/v1`; full list in `docs/api.md`)

| Mount                                                                                                                            | Module (`apps/api/src/modules/…`)            | Purpose                                                                                                                                                                                                         |
| -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/health`                                                                                                                        | `api/v1/health.routes.js`                    | liveness `/health`, readiness `/health/ready`                                                                                                                                                                   |
| `/auth`                                                                                                                          | authentication                               | staff login/refresh/logout/me/change-password; employee OTP login; **invite** `/invite/:token`, `/invite/accept`                                                                                                |
| `/organizations`, `/branches`, `/users`, `/audit-logs`                                                                           | organizations, branches, staff-access, audit | org settings, branches + geofence, users & roles, audit                                                                                                                                                         |
| `/departments` `/designations` `/shifts` `/holidays`                                                                             | org-structure                                | company structure                                                                                                                                                                                               |
| `/shift-requests`, `/me/shift-requests`                                                                                          | org-structure/shift-requests                 | shift change requests (temporary, permanent, swap)                                                                                                                                                              |
| `/hr/employees` (+ `/import`, `/:id/device`)                                                                                     | hr-employees, device                         | employees; bulk upload; device registration & reset                                                                                                                                                             |
| `/me/profile`                                                                                                                    | hr-employees/self-profile                    | employee's own profile (read-only; no pay, bank or statutory data)                                                                                                                                              |
| `/hr/profile-requests`, `/me/profile-requests`                                                                                   | hr-employees/profile-requests                | profile update requests & HR approval queue                                                                                                                                                                     |
| `/tasks`, `/me/tasks`                                                                                                            | tasks                                        | task allocation, monitoring, employee task dashboard, deadlines & comments                                                                                                                                      |
| `/hr/claims`, `/me/claims`                                                                                                       | hr-claims                                    | financial requests: insurance, salary advance, loans & repayment                                                                                                                                                |
| `/attendance`, `/me`                                                                                                             | hr-attendance                                | admin attendance; self attendance (start → OTP → confirm)                                                                                                                                                       |
| `/leave`, `/me/leave`                                                                                                            | hr-leave                                     | leave admin; own leave                                                                                                                                                                                          |
| `/payroll`, `/payroll/statutory`, `/me/payslips`                                                                                 | hr-payroll, hr-statutory                     | payroll runs, payslips PDF/ZIP/CSV, statutory rules                                                                                                                                                             |
| `/messages`, `/me/messages`                                                                                                      | messages                                     | messages to employees; inbox                                                                                                                                                                                    |
| `/patients`, `/privacy`                                                                                                          | patients                                     | patients, contacts/family links, consent; notices, duplicates, data requests, matching settings                                                                                                                 |
| `/doctors`, `/appointments`, `/queue`                                                                                            | clinic                                       | schedules, slots, booking, walk-ins, queue actions, summary, visits                                                                                                                                             |
| `/encounters`                                                                                                                    | encounters                                   | patient visits (OPD/IPD/emergency); open, edit, close                                                                                                                                                           |
| `/ipd/wards`, `/ipd/beds`, `/ipd/admissions`                                                                                     | ipd                                          | wards, beds, bed board, admit, transfer, discharge (row locks, idempotency keys)                                                                                                                                |
| `/billing/bills`, `/billing/tax-rules`                                                                                           | billing                                      | patient bills, lines with GST from tax rules (rate snapshot), finalize, cancel, payments (row lock, idempotency key)                                                                                            |
| `/pharmacy/items`, `/pharmacy/batches`, `/pharmacy/dispenses`, `/pharmacy/alerts`                                                | pharmacy                                     | medicines per branch, batches by expiry, receive/adjust/write off, stock ledger, FEFO dispensing billed to the patient's open bill (idempotency key), low-stock and expiry alerts                               |
| `/lab/tests`, `/lab/orders`                                                                                                      | lab                                          | test catalogue; order tests billed to the patient's open bill (idempotency key); collect, start, result, release, cancel; worklist with counts                                                                  |
| `/nursing/patients`, `/nursing/admissions/:id/observations`, `/nursing/observations/:id/correct`, `/nursing/ranges`              | nursing                                      | ward patients with latest readings and flags; record readings (idempotency key, admitted only); a stay's chart; append-only corrections; per-organization alert ranges                                          |
| `/clinical/worklist`, `/clinical/consultations`, `/clinical/notes`, `/clinical/prescriptions`, `/clinical/patients/:id/timeline` | clinical                                     | doctor's worklist; start/continue a consultation (opens the OPD encounter); draft notes (author only), sign (immutable), addenda; signed prescriptions for the pharmacy; patient history filtered by permission |
| `/analytics`                                                                                                                     | analytics, intelligence                      | `/workforce`, `/clinic`, `/owner` (full organization statistics), `/intelligence` (HMS P8 hospital figures, Suntek-OPR only)                                                                                    |
| `/integrations`                                                                                                                  | whatsapp                                     | hospital WhatsApp number, notification log                                                                                                                                                                      |
| `/webhooks/whatsapp`                                                                                                             | whatsapp                                     | Meta webhook (signature-verified)                                                                                                                                                                               |
| `/platform`                                                                                                                      | platform                                     | operator console (separate login)                                                                                                                                                                               |
| `/patient-auth`, `/patient`                                                                                                      | patient-accounts                             | patient sign-in; my hospitals / join by code                                                                                                                                                                    |
| `/public/clinics/:code/…`                                                                                                        | patients/portal.routes.js                    | patient website per hospital: profiles, consent, privacy requests, doctors, slots, booking, cancel                                                                                                              |
| `/public/track/:code`                                                                                                            | clinic                                       | live tracking link                                                                                                                                                                                              |

Other building blocks:

- `integrations/sms`: adapters `msg91` (Flow API), `console` (dev: prints OTPs to the API
  terminal) and `memory` (tests).
- `integrations/whatsapp`: adapters `meta` (Cloud API), `console` and `memory`.
- `modules/otp`: employee OTPs, HMAC-hashed.
- `modules/notifications`: consent-aware appointment confirmations (WhatsApp template → SMS →
  none), logged.

## 7. Roles and permissions (`modules/staff-access/permissions.js`)

| Role                                   | Permissions                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| organization_owner, organization_admin | everything in their own organization (owner decision 2026-11-22: owners keep full permissions; platform-wide controls stay with Suntek super admins) **except `clinical.write`/`clinical.sign`**: clinical authorship belongs to doctors (HMS P7)                                                                                                                                                                                                  |
| clinic_manager                         | branches.read, users.read, holidays.read, employees.read, attendance.read, leave.read, patients.read/manage, privacy.manage, doctors.manage, appointments.read/manage, queue.manage, tasks.read/manage, shift_requests.read/manage, ipd.read/manage, ipd.notes, billing.read/manage/pay, pharmacy.read/manage/dispense, lab.* (all six), nursing.read/record/manage, clinical.read, prescriptions.read (reads signed notes; never writes or signs) |
| hr_manager                             | branches.read, users.read, holidays.read, org_structure.manage, employees.read/manage, attendance.read/manage, leave.read/manage, tasks.read/manage, claims.read/manage, shift_requests.read/manage, profile_requests.read/manage (**no patients**)                                                                                                                                                                                                |
| payroll_manager                        | branches.read, holidays.read, employees.read, attendance.read, leave.read, payroll.read/manage/pay (**no approve, no patients**)                                                                                                                                                                                                                                                                                                                   |
| department_manager                     | branches.read, holidays.read **only**; sees and manages tasks and shift requests of **their own department** (`auth.departmentScope`, from their employee record) plus team rights from "reports to" (Q-11 decided 2026-11-22)                                                                                                                                                                                                                     |
| team_leader                            | branches.read, holidays.read **only**; team rights come from "reports to" (owner decision: team leaders see only their own team). Assignable from migration 19                                                                                                                                                                                                                                                                                     |
| finance_manager                        | claims.disburse **only**: sees approved loans/advances with minimum fields and records the payout (expected date, paid date, reference). Cannot decide, cannot see other requests, payroll or patients. Assignable from migration 26                                                                                                                                                                                                               |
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

**Demo sign-in codes** (`core/demo.js`):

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
  `ENTITLEMENT_MODE=log|off` is the rollback switch. The patient website and WhatsApp bot are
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
- **Nursing station** (HMS P6; demo2 only, port after a legal/DPDP review): readings belong to an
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
- **Clinical consultations** (HMS P7; demo2 only, port after a legal/DPDP review and clinical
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

**Staff/employee app** (`app/App.jsx`):

| Area                 | Paths                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public pages         | `/login`, `/employee-login`, `/invite`, `/track/:code`, `/queue-display/:doctorId`, `/platform/*`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Signed in            | `/` (dashboard with role shortcuts), `owner` (owner dashboard: animated board with KPI tiles, charts and Waiting for you on top; hospital intelligence card when the hospital product is used), `insights` (My analytics: one dashboard per role held), `clinic` (with the hospital intelligence card for `intelligence.read`), `analytics`, `intelligence` (hospital intelligence: cards, beds, lab, billing, pharmacy, nursing, consultations; branch and date filters), `reception`, `patients`, `patients/new`, `patients/:id`, `admissions` (bed board, admit/transfer/discharge, ward and bed setup), `billing` (bills, `billing/bills/:id`, printable `…/print`, `billing/tax-rules`), `pharmacy` (stock, dispense, receive, alerts tabs; `pharmacy/items/:id` batches, ledger, adjust, write off; a pharmacist lands here), `lab` (worklist, new order, test catalogue; `lab/orders/:id` steps, result entry, release, cancel; a lab technician lands here), `nursing` (ward patients with latest readings and flags, alert ranges; `nursing/admissions/:id` record, correct, trend, all readings; nurses keep their queue as first page), `consultations` (doctor's worklist: today's queue and admitted patients with start/continue consultation; `consultations/notes/:id` draft editor with prescription, sign, signed view with addenda, order lab tests link), `patients/:id/timeline` (patient history, sections by permission), pharmacy **Prescriptions** tab (signed prescriptions to dispense), `doctors`, `privacy`, `messaging` |
| Workforce            | `tasks` (assign, monitor, workload), `requests` (shift and profile change approvals), `claims` (financial requests: HR decisions, repayments, owner audit); device card on `employees/:id`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| HR and payroll       | `attendance` (+ `register`, `settings`, `requests`, `team`, `employees/:id`), `leave`, `payroll` (+ `runs/:id`, `salaries`, `statutory`, `setup`), `employees` (+ `import`, `new`, `:id`), `holidays`, `company-setup`, `branches`, `users`, `audit`, `messages`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Employee's own pages | `my-attendance`, `my-tasks`, `my-leave`, `my-payslips`, `my-claims`, `my-requests` (shift, profile changes, device), `my-messages`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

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
sign-in, forced password change, hospital list and onboarding form, hospital detail (usage, owners,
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

| Step                                                                                                      | Command                                                                                                                 |
| --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Install and create `.env`                                                                                 | `make setup`                                                                                                            |
| Start PostgreSQL and Redis                                                                                | `make up`                                                                                                               |
| Create the tables                                                                                         | `make migrate`                                                                                                          |
| Load a fictional demo hospital with **2 logins of every type** and a month of activity (prints them once) | `npm run seed:demo`; on staging add `-- --allow-deployed`; refused in production; `DEMO_PASSWORD` sets a fixed password |
| Run API :4000, staff app :5173 and patient website :5174                                                  | `make dev`                                                                                                              |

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
providers (MSG91 DLT templates, WhatsApp authentication template, private claim-file bucket), then
shut down Render + Neon and delete `demo`.

No Render deployment of the product (removed 2026-11-24; `tests/deployment-blueprint.test.js`
fails if Render files return and checks that exactly one Oracle service runs migrations).

Operations guide: `docs/operations/runbook.md` (Oracle VMs only).

## 13. Not built / open items (say so plainly if asked)

**Not built:**

- Clinical notes on `main` (pilot decision; built on `demo2` only as HMS P6/P7, port after a
  legal/DPDP review and clinical sign-off). Clinical P7 does not include: diagnosis suggestions,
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
- The temporary Render free plan sleeps when idle (not an issue on the Oracle VM).

**Needs professionals before real data:**

- A lawyer: DPDP Act and privacy notice text (including on WhatsApp). The final hosting is in India
  (Oracle Mumbai/Hyderabad); the temporary Render/Neon setup is in Singapore.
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

| Topic                     | File                                                            |
| ------------------------- | --------------------------------------------------------------- |
| Original requirements     | `docs/healthos-platform-project-spec.json`                      |
| Rules for contributors    | `AGENTS.md`                                                     |
| Setup and overview        | `README.md`                                                     |
| API reference             | `docs/api.md`                                                   |
| HR rules                  | `docs/requirements/hr-attendance-leave-payroll.md`              |
| Patients and consent      | `docs/requirements/patients-consent.md`                         |
| Queue                     | `docs/requirements/appointments-queue.md`                       |
| WhatsApp and SMS          | `docs/requirements/whatsapp-sms.md`                             |
| Messages                  | `docs/requirements/employee-messages.md`                        |
| Architecture and security | `docs/architecture/*.md` (including `security-review.md`)       |
| Decisions                 | `docs/adr/0001`–`0011`                                          |
| Roadmap                   | `docs/roadmap.md`                                               |
| Deploy                    | `docs/deployment/oracle-cloud.md`, `docs/deployment/staging.md` |
| Operations                | `docs/operations/runbook.md`                                    |
| Suntek Ecosystem Arch     | `docs/architecture/suntek-*-architecture.md`                    |
| Integration Contracts     | `docs/architecture/integration-contracts.md`                    |
| Migration Plan & Risks    | `docs/architecture/migration-plan-and-risk-analysis.md`         |

## 16. Suntek Ecosystem Restructuring Status (corrected 2026-11-22)

The earlier version of this section reported phases 0–9 as "Completed", including "Production &
Staging Verification". **That was not accurate**: no staging environment exists, and none of the
Suntek work has been deployed anywhere. Statuses below use the levels required by the owner:
**IMPLEMENTED** (code exists) → **TESTED** (automated tests pass locally) → **VERIFIED** (reviewed
end to end against requirements, including negative/security cases) → **STAGED** (running in a
staging environment) → **PRODUCTION-VALIDATED**.

| Work                                                                                  | IMPLEMENTED | TESTED                                                           | VERIFIED                                                                                             | STAGED | PRODUCTION-VALIDATED |
| ------------------------------------------------------------------------------------- | ----------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------ | -------------------- |
| Product router factories, `PRODUCT_MODE` (`mgt`/`ops`/`platform`/`all`)               | yes         | yes (`decoupling-routers`, `deployment-blueprint`)               | partial: analytics boundary fixed 2026-11-22; Ops still imports HR date helpers (DEPENDENCY_MAP D-1) | no     | no                   |
| Separate web shells and builds (`build:mgt/ops/patient/platform`)                     | yes         | builds pass; CI builds them plus the staff app (from 2026-11-22) | no                                                                                                   | no     | no                   |
| Migration 17 (doctor department FK)                                                   | yes         | yes                                                              | **defect found** (nulls `organization_id`); fixed by 18                                              | no     | no                   |
| Error tagging, correlation IDs, logging                                               | yes         | yes (`error-handling.test.js`)                                   | partly (S-8, S-9 open)                                                                               | no     | no                   |
| Domain CI matrix                                                                      | yes         | runs                                                             | gaps found and fixed 2026-11-22 (all tests + staff build now in CI)                                  | —      | —                    |
| RLS across migrations                                                                 | yes         | yes (55/57 tenant tables forced; 2 platform-level by design)     | composite FKs added by 18                                                                            | no     | no                   |
| Tasks, claims, device, shift/profile requests, owner dashboard (API + screens)        | yes         | yes                                                              | object-level access reviewed; 5 defects fixed                                                        | no     | no                   |
| Phase 0 audit (`docs/audit/*`)                                                        | yes         | —                                                                | owner review pending                                                                                 | —      | —                    |
| P2: two-session limit, second device allowed                                          | yes         | yes                                                              | partly                                                                                               | no     | no                   |
| P3: products, subscriptions, agreements, read-only enforcement, 3-day expiry warnings | yes         | yes                                                              | partly                                                                                               | no     | no                   |
| P4: WhatsApp employee sign-in codes (one Suntek number, SMS fallback switch)          | yes         | yes                                                              | needs Meta template to go live                                                                       | no     | no                   |
| P5: loans/advances (owner switches, HR limits, Finance payout, payroll deductions)    | yes         | yes (API + screens)                                              | partly                                                                                               | no     | no                   |
| P6: E2E journeys, coverage floors, npm audit + Semgrep, job-failure alerts            | yes         | yes (in CI)                                                      | —                                                                                                    | —      | —                    |
| P8: patient phone change verified by a code                                           | yes         | yes (17 security cases)                                          | partly                                                                                               | no     | no                   |
| P1 S-6: every route's permission checked by an automated matrix                       | yes         | yes (`route-authorization`, `handler-checks`)                    | yes                                                                                                  | —      | —                    |
| P7 a–f: claim files, department scope, messages, leave approvers, task review, shifts | yes         | yes (API + screens)                                              | partly                                                                                               | no     | no                   |
| P10: Oracle VM kit (Compose, Caddy, TLS database, backups, restore drill)             | yes         | yes (local rehearsal + CI `deploy-kit`)                          | rehearsed end to end locally                                                                         | no     | no                   |

Details: `docs/audit/EXISTING_SYSTEM_AUDIT.md`, `docs/audit/REMEDIATION_LOG.md`,
`docs/IMPLEMENTATION_PLAN.md`.

### Remaining work (2026-11-22)

| Phase                  | What is left                                                                                                                                                                                                                                                                         | Waiting on                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- |
| P1 release readiness   | S-6 route review TESTED (PR #20); restore drill on the new database                                                                                                                                                                                                                  | new database (drill)                         |
| P7 HRMS gaps           | **done** (PRs #19, #21, #22, #24, #25): claim uploads, department scope, message priority/read status, leave approver per type + ask for information, task review + reminders, temporary shifts in attendance, owner trends                                                          | —                                            |
| P10 production release | kit **done** (`deploy/oracle`, guide `docs/deployment/oracle-cloud.md`, CI `deploy-kit`): local production-like run, backup + restore drill rehearsed. Left: owner creates the VM and DNS, runs the guide, first drill on the real server, then shuts down Render and deletes `demo` | owner (VM, DNS, providers, backup retention) |

Also open: Q-2 (who accepts agreements; default any owner), Q-3 (final agreement text from Suntek),
how long database backups are kept (owner), payroll retention period (payroll adviser), a
Meta-approved WhatsApp authentication template (P4 go-live), MSG91 DLT templates, the private
claim-file bucket.
