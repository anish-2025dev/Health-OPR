> **Status (2026-12-06):** received from the owner; implementation runs phase by phase on `demo2`
> (plan and porting record: `CHANGES-FOR-MAIN.md`, section "HMS integration"). The prototype it
> maps from is kept in `docs/reference/healthos-integrated-v2.1.html` (browser-only mock-up, no
> backend). Checked against the code on 2026-12-06:
>
> - §3.2 is already mostly in place: `analyticsRouter` takes `sections`, and `ops.routes.js` mounts
>   only `clinic` while `mgt.routes.js` mounts `workforce` and `owner`. Only the new hospital
>   intelligence section is left.
> - Clinical consultations, clinical notes and nursing vitals reverse the owner decision "medical
>   history / clinical notes: out of scope for the pilot" (`docs/PROJECT_CONTEXT.md` §3). They are
>   built only after the owner signs off (`AGENTS.md`: ask before anything affecting patient
>   safety or privacy).
>   (Owner decision 2026-12-06: built on `demo2` with fictional data as P6/P7.)
> - **P3 billing (done 2026-12-06, migration 35):** GST is no longer "left out until rates are
>   given". The owner chose on 2026-12-06 that tax rates are **data**: effective-dated `tax_rules`
>   per bill category with a source reference and approval (no rate in code). The demo seed uses the
>   owner's sample rates (consultation, diagnostic, bed, procedure 0 %, pharmacy 12 %, other 18 %;
>   source "Demo sample (owner 2026-12-06); verify with a tax adviser"). The bill model differs from
>   §5/§6 below: a bill is a `draft` that collects lines (each with a tax-rate snapshot), is then
>   `finalized` (immutable) and paid (`partially_paid`/`paid`) or `cancelled` (instead of `void`);
>   see `docs/api.md` "Patient billing and payments".
> - **P4 pharmacy (done 2026-12-06, migration 36, not 36 "billing_and_pharmacy" of §5):**
>   `inventory_items` (per branch, `reorder_level`, `sale_price`), `inventory_batches` (`batch_no`,
>   `expiry_date`, `qty_on_hand` ≥ 0), a `pharmacy_dispenses` header (Idempotency-Key, bill and bill
>   line) and append-only `inventory_movements` (`receive`/`dispense`/`adjust`/`expire`/`return`,
>   signed `qty_change`, `qty_after`). Instead of the generic `POST /pharmacy/batches/:id/move` of §6
>   there are `receive`, `adjust` (reason), `expire` and `POST /pharmacy/dispenses` (FEFO across
>   batches, never expired, billed to the patient's open bill in the same transaction: owner
>   decision 2026-12-06). §7 changes: nurses read only (no `pharmacy.manage`); new
>   `pharmacy.dispense`; new roles `pharmacist` (all pharmacy permissions + `patients.read`) and
>   `lab_technician` (patient look-up only until P5). See `docs/api.md` "Pharmacy inventory and
>   dispensing".
> - **P5 lab and radiology (done 2026-12-06, migration 37, not 35 "clinical_and_diagnostics" of
>   §5):** module `lab` (`/lab/*`, web `/lab`) instead of `diagnostics`; the product module row
>   `diagnostics` is set active. A `diagnostic_tests` catalogue with result parameters and
>   reference ranges replaces the free-text `modality`/`test_name`; `diagnostic_orders` (one test
>   each) run `ordered → sample_collected → in_progress → resulted → released` (radiology skips the
>   sample) or `cancelled` before collection, instead of `ordered → sample_collected → completed`;
>   results live in `diagnostic_results`/`diagnostic_result_values` (flag computed from the range)
>   instead of `result_summary`. Released results are immutable. §7 changes: permissions
>   `lab.read/order/process/release` plus `lab.results` (values; never reception) and `lab.manage`
>   (catalogue) instead of `diagnostics.read/order/manage`; receptionists order (owner decision
>   2026-12-06); lab technicians process and release but do not order. Ordering bills a
>   `diagnostic` line to the open bill. See `docs/api.md` "Lab and radiology".
> - **P6 nursing station (done 2026-12-06 on `demo2` with fictional data, migration 38; port to
>   main only after a legal/DPDP review):** module `nursing` (`/nursing/*`, web `/nursing`).
>   `nursing_observations` belongs to an admission (composite FK with patient and branch; no
>   `encounter_id` column: the encounter comes from the admission) and adds respiratory rate, pain
>   score, blood sugar and intake/output to §5; readings only while `admitted`, append-only with
>   corrections (`corrects_id` + reason) instead of editable rows. Instead of fixed CHECK ranges as
>   "physiological ranges", the CHECKs are typing-error bounds only, and when a reading is low or high
>   is per-organization data (`vital_alert_ranges`, owner decision: no thresholds in code, no
>   early-warning score). §6 changes: `GET /nursing/patients`, `GET|POST
/nursing/admissions/:id/observations`, `POST /nursing/observations/:id/correct`, `GET|PUT
/nursing/ranges` instead of `GET|POST /nursing/observations`. §7 changes: `nursing.read/record/manage`
>   instead of `nursing.read/manage`; doctors read only; nurses read and record; managers set ranges.
>   Outpatient (OPD) vitals are not built. See `docs/api.md` "Nursing station".
> - **P7 clinical consultations (done 2026-12-06 on `demo2` with fictional data, migration 39, not 35
>   "consultations"; port to main only after a legal/DPDP review and clinical sign-off):** module
>   `clinical` (`/clinical/*`, web `/consultations`, `/patients/:id/timeline`). Instead of one
>   `consultations` row with `diagnosis`/`prescription_text`/`clinical_notes` text: `clinical_notes`
>   (encounter + patient + branch composite FK; sections chief complaint, history, examination,
>   assessment, plan; free-text ICD-10; follow-up date; `draft` → `signed`, signed immutable by
>   trigger, one draft per doctor and encounter), append-only `clinical_note_addenda`, and
>   `prescriptions`/`prescription_items` (structured free text, optional pharmacy item, immutable once
>   signed); `pharmacy_dispenses.prescription_item_id` links a dispense to the line it filled. §6
>   changes: worklist, start/continue, notes, save, sign, addenda, prescriptions and patient timeline
>   instead of `GET|POST /clinical/consultations`. §7 changes: `clinical.read/write/sign` plus
>   `prescriptions.read` instead of `clinical.read/manage`; only doctors write and sign, and only
>   their own notes; owners, admins and clinic managers read only (not `R / M`); nurses read;
>   pharmacists see prescriptions only; reception and lab none. No diagnosis or dose rules in code.
>   See `docs/api.md` "Clinical consultations".
>
> - **P8 hospital intelligence (done 2026-12-06, no migration):** module `intelligence` mounted as
>   `GET /analytics/intelligence` in the Suntek-OPR router only (§3.2 done without a separate
>   `analytics/ops.routes.js`: the module has its own router; an HR-only organization gets 404).
>   §6 "Ops Analytics" changes: permission **`intelligence.read`** (owner, admin, clinic manager)
>   instead of `appointments.read`/`owner.dashboard`, and each section also needs its module's read
>   permission (`ipd.read`, `lab.read`, `billing.read`, `pharmacy.read`, `nursing.read`,
>   `clinical.read`); figures as in `docs/api.md` "Hospital intelligence" (beds and occupancy,
>   admissions and length of stay, lab orders by status with median turnaround, billed/collected/
>   outstanding paise, low stock and expiry, out-of-range readings as counts, signed notes). §8.1
>   cards on `OwnerDashboardPage` (only when `SUNTEK_OPS` is visible) and "Clinic today", plus a
>   page `/intelligence` with a branch filter; no chart library (inline bars).
>
> **Build status (2026-12-06):** P0–P8 are built on `demo2`. P0–P7 are pull requests #68–#75; the
> P8 pull request (`feature/hms-p8-intelligence`) is to be opened. Porting to `main`: see
> `CHANGES-FOR-MAIN.md` §8.

# Health-OPR (`demo2`) — Detailed Architecture & Feature Integration Roadmap

> **Baseline:** `anish-2025dev/Health-OPR`, branch `demo2`, commit `4bc7dd6` (`docs/audit/DEMO2_AUDIT_2026-12-06.md`).  
> **Scope:** Smoothly integrate the **HealthOS Integrated Demo v2.1** HMS modules (**Clinical Management, Lab & Radiology, Admission & Bed Management, Nursing Station, Billing & Payments, Pharmacy & Inventory, Hospital Intelligence**) plus an **Employee Self-Profile View & Inline Profile Change** workflow (`SUNTEK_MGT`) into `demo2` without breaking tenant isolation, product gating, RBAC firewalls, CI guardrails, or the Render/Neon demo deployment.

---

## 1. Branch State & Git Workflow Rules

Per `docs/audit/DEMO2_AUDIT_2026-12-06.md` and `CHANGES-FOR-MAIN.md`:

- **Branch drift:**
  - `main` has **65 commits** not on `demo2` (QA programme Q0–Q9, two concurrency bug fixes in `54ea7f3`, Render/Neon files removed for Oracle Cloud).
  - `demo2` has **33 commits** not on `main` (2026-11-24 product/UI updates in `CHANGES-FOR-MAIN.md` + demo-only runtime files: `render.yaml`, `apps/api/src/demo/daily-reset.js`, `apps/api/src/demo/websites.js`, `apps/api/scripts/demo-seed-more.js`, `DEMO.md`).
  - `apps/*/src` differs across **134 files**.

> **2026-12-07 (owner):** P0–P8 are built. New work now branches from and opens pull requests into
> **`demo_for_oracle`** (the client demo); `demo2` is a frozen reference. Read "`demo2`" in the
> rules below as "`demo_for_oracle`". Porting to `main`: `CHANGES-FOR-MAIN.md`.

- **Critical Git Rule (`b0b04e0` & `CHANGES-FOR-MAIN.md`):**
  - **NEVER** run `git merge main` into `demo2` (it will delete `demo2`'s Render/demo files).
  - **NEVER** run `git merge demo2` into `main` (it will pollute `main` with demo-only bypasses like `DEMO_ALL_CODES=true`).
  - **How to work:**
    1. Branch each phase from `demo2`: `git checkout -b feature/hms-phase-X demo2`.
    2. Open PRs into `demo2` (Render auto-deploys `demo2` only after all CI checks pass: `autoDeployTrigger: checksPass` in `render.yaml`).
    3. Keep product commits separate from `demo-seed-more.js` / `DEMO.md` commits so product commits can be cleanly `git cherry-pick`ed onto `main` later.

---

## 2. How the Existing `demo2` Architecture Works

### 2.1 Request & Middleware Pipeline (`apps/api/src/app.js` & `apps/api/src/api/v1/index.js`)

```mermaid
flowchart LR
  Req["HTTP Request"] --> App["app.js: requestId, pinoHttp, helmet, cors, json(1mb), cookieParser"]
  App --> Cache["Cache-Control: no-store on /api/v1"]
  Cache --> Mount{"api/v1/index.js"}
  Mount --> Shared["Shared: /health, /auth, /organizations, /branches, /users, /audit-logs, /subscriptions, /agreements"]
  Mount --> MGT["/mgt/* & /* -> createMgtRouter (withProductGate SUNTEK_MGT)"]
  Mount --> OPS["/ops/* & /* -> createOpsRouter (withProductGate SUNTEK_OPS)"]
  Mount --> PLT["/platform/* -> createPlatformDomainRouter"]
  App --> DemoWeb["if DEMO_SERVE_WEB: serveDemoWebsites (/, /platform, /patient/)"]
```

- **Shared Foundation vs Product Routers:**
  - `createOpsRouter` (`apps/api/src/modules/ops.routes.js`) mounts all hospital routes behind `withProductGate(authenticate, { db, config, logger, productCode: 'SUNTEK_OPS' })`.
  - `createMgtRouter` (`apps/api/src/modules/mgt.routes.js`) mounts all HRMS routes behind `withProductGate(..., { productCode: 'SUNTEK_MGT' })`.
  - Both routers are mounted under `/ops/*` (`/mgt/*`) **and** at `/api/v1/*` root for backward compatibility.
- **Product Gate Behaviour (`apps/api/src/modules/subscriptions/access.js` & `gate.js`):**
  - `status` in `INVISIBLE_STATUSES` (`['none', 'cancelled']`) → `gate.js` calls `next('router')`, causing Express to fall through to **404** (even on `GET`).
  - `status` in `['suspended', 'expired', 'grace_period', 'scheduled']` or unaccepted published agreement → `GET/HEAD/OPTIONS` succeed; `POST/PUT/PATCH/DELETE` fail with **`403 PRODUCT_READ_ONLY`**.
  - `trial` / `active` inside dates with accepted agreement → full read/write.

### 2.2 Multi-Tenant PostgreSQL & Forced RLS (`apps/api/src/core/db.js`)

Every tenant-owned table **must** satisfy all four layers:

1. Column `organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT` (and `branch_id` where branch-scoped).
2. Composite uniqueness `UNIQUE (organization_id, id)` on parent tables + **composite foreign keys** `FOREIGN KEY (organization_id, parent_id) REFERENCES parent(organization_id, id)` so cross-tenant references are impossible at the schema level.
3. **Forced RLS** enabled in the migration using the canonical policy from migration `20261122000020_canonical_tenant_policies.js`:
   ```sql
   ALTER TABLE <table_name> ENABLE ROW LEVEL SECURITY;
   ALTER TABLE <table_name> FORCE ROW LEVEL SECURITY;
   CREATE POLICY tenant_isolation ON <table_name>
     USING (
       coalesce(current_setting('app.rls_bypass', true), '') = 'on'
       OR organization_id = nullif(current_setting('app.current_organization_id', true), '')::uuid
     )
     WITH CHECK (
       coalesce(current_setting('app.rls_bypass', true), '') = 'on'
       OR organization_id = nullif(current_setting('app.current_organization_id', true), '')::uuid
     );
   ```
   _(Never omit `nullif(..., '')` or `WITH CHECK`, otherwise pooled connections running `withSystem()` fail on `""` cast to `uuid`.)_
4. Application queries always run inside `withTenant(db, req.auth.organizationId, (trx) => ...)` **and** include `.where({ organization_id: orgId })`. `withSystem()` is forbidden in authenticated tenant handlers.

### 2.3 Auth Audiences, Error Handling, Money, & Audit

- **Four Separate Auth Audiences:** Staff/Employees (`healthos`, cookie `hos_refresh`), Patients (`healthos-patient`, cookie `hos_patient_refresh`), Platform Admins (`healthos-platform`, cookie `hos_platform_refresh`), and Public Queue Tracking (`/public/track/:code`). Tokens are never interchangeable (`route-authorization.test.js` verifies this).
- **Errors (`apps/api/src/core/errors.js`):** Throw `AppError(status, CODE, message)` or helpers (`notFound`, `forbidden`, `unauthorized`, `conflict`). Never `throw new Error(...)` inside modules.
- **Money (`apps/api/src/core/money.js` & `core/db.js`):** PostgreSQL stores `numeric(12,2)` (returned by `pg` as strings); JS arithmetic converts via `toPaise(str)` / `fromPaise(bigint)`. **Never use JS `Number` / floats for money.**
- **Audit (`apps/api/src/modules/audit/index.js`):** Call `await recordAudit(trx, { ...auditContext(req), action, entityType, entityId, metadata })` **inside the same `withTenant` transaction** so mutations and audit logs commit or roll back atomically.
- **Redaction (`apps/api/src/core/logger.js`):** Never log sensitive patient/clinical/payment fields; add any sensitive request/response keys to `REDACT_PATHS`.

### 2.4 Frontend Architecture (`apps/web/src`)

- **Surfaces:** `Root.jsx` lazy-loads `App.jsx` (staff/employee/platform), `OpsApp.jsx`, `MgtApp.jsx`, or `PatientApp.jsx`.
- **Navigation (`apps/web/src/app/navigation.js`):** Single source of truth `NAV_GROUPS` (`overview`, `clinic`, `my`, `team`, `money`, `settings`). Every item specifies `product` (`'SUNTEK_OPS'`, `'SUNTEK_MGT'`, or `null`) and `show(auth)`.
- **Path Guard (`apps/web/src/app/access.js`):** `OPS_PATHS` and `MGT_PATHS` determine `productOfPath(path)` and `pathVisible(auth, path)`. `RequirePermission` in `App.jsx` redirects away (`/`) if a product is invisible.
- **Resilient API Client (`apps/web/src/lib/api-client.js`):** Stores access token in memory only, sends `X-Requested-With: healthos-web` CSRF header on cookie calls, retries `502`/`503`/`504` with backoff (so Render wakeups and `503 DEMO_REFRESHING` never log users out).

### 2.5 Demo Runtime & Nightly Reset (`render.yaml`, `daily-reset.js`, `demo-seed-more.js`)

- `render.yaml` deploys one service (`healthos-demo2-api`) in Singapore with `NODE_VERSION=22`, `WHATSAPP_PROVIDER=''`, `SMS_PROVIDER=console`, `DEMO_ALL_CODES=true`, `STORAGE_PROVIDER=local` (`/tmp/healthos-demo-uploads`).
- `apps/api/src/demo/daily-reset.js` wipes & reseeds at `03:00 IST` (or on startup if `DEMO_SEED_VERSION` changed or `seed.completed` is missing). It spawns `scripts/seed-demo.js` with `--max-old-space-size=200` to stay inside Render's 512 MB limit.
- `apps/api/scripts/demo-seed-more.js` populates data **through real API endpoints** and verifies counts against `DEMO_MINIMUMS`.

---

## 3. Pre-Integration Architectural Improvements (Do Before New Modules)

Address these architectural items identified in `DEMO2_AUDIT_2026-12-06.md` and `docs/audit/DEPENDENCY_MAP.md` so the new modules sit on a clean foundation:

### 3.1 Cherry-Pick Q5 Concurrency Fixes from `main` (`54ea7f3`)

- **Why:** On `demo2`, parallel booking/walk-in retries can fail with `SLOT_FULL` / `ALREADY_BOOKED` (`apps/api/src/modules/clinic/service.js`), and parallel claim retries can throw a 500 from the unique index (`apps/api/src/modules/hr-claims/service.js`).
- **How:** Cherry-pick only the `clinic/service.js` and `hr-claims/service.js` hunks from `54ea7f3` (plus `concurrency.test.js` if applicable) into a PR on `demo2`.

### 3.2 Split `modules/analytics/index.js` by Product (`D-4` Fix)

- **Why:** Currently `analyticsRouter` mounts `/workforce`, `/owner`, and `/clinic` from one file into both `mgt.routes.js` and `ops.routes.js`. Adding IPD, Diagnostics, Billing, and Pharmacy analytics to the shared file would worsen cross-product coupling.
- **How:**
  1. Extract `apps/api/src/modules/analytics/ops.routes.js` (mounts `/clinic` + `/hospital-intelligence`) and mount it only in `ops.routes.js`.
  2. Extract `apps/api/src/modules/analytics/mgt.routes.js` (mounts `/workforce` + `/owner`) and mount it only in `mgt.routes.js`.
  3. On `OwnerDashboardPage.jsx`, fetch `/analytics/owner` (if `SUNTEK_MGT` visible) and `/analytics/clinic` (if `SUNTEK_OPS` visible) independently—already partially done for Clinic; extend cleanly for Hospital Intelligence.

### 3.3 Resolve `D-1`..`D-3` Coupling cleanly

- `D-1` (time helpers) is largely fixed via `core/time.js` re-exports; ensure all new `SUNTEK_OPS` modules import date/timezone helpers from `../../core/time.js`, **never** from `../hr-attendance/calc.js`.
- `D-2`/`D-3`: Keep `department_id` nullable on `doctors` and `encounters` (no hard requirement on `SUNTEK_MGT`'s `departments` table) so standalone `PRODUCT_MODE=ops` works without HRMS setup.

### 3.4 Enforce Strict Module Layering (`modules/README.md`)

- Legacy files (`clinic/routes.js`, `hr-payroll/routes.js`, `PayrollPages.jsx`) grew >900–1,300 lines by putting SQL directly inside route handlers.
- Every new module (`ipd`, `nursing`, `clinical`, `diagnostics`, `billing`, `pharmacy`) **must** use:
  ```text
  apps/api/src/modules/<module>/
    index.js              # Exports router + cross-module service surface (only entry point allowed)
    <module>.routes.js    # Express Router + requirePermission + validate() + response shaping
    <module>.schemas.js   # Zod request/query schemas
    <module>.service.js   # Business rules, state machines, transactions, idempotency, recordAudit
    <module>.repository.js# Pure Knex SQL queries (always accepting trx + organizationId)
  ```

### 3.5 Optional: Protect Shared Demo Logins (`DEMO_RESET_DAILY`)

- In `demo2`, any visitor can currently break the shared demo until `03:00 IST` by calling `/auth/change-password`, triggering 5 failed-password lockouts on `owner@sunrise.test`, or suspending Sunrise Hospital in `/platform`.
- Add a guard in `auth.routes.js` / `auth.service.js` when `config.DEMO_RESET_DAILY` is `true` for seeded `@sunrise.test` accounts (or allow a `DEMO_PROTECT_SEEDED=true` flag so `route-authorization` / `auth` integration tests remain unaffected).

---

## 4. Prototype-to-`demo2` Mapping & Policy Decisions

| Prototype Feature                                                                                 | `demo2` Integration Strategy                                                                                                          | Policy / Compliance Note                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Patients & Registration** (`UHID`, `visit`: OPD/IPD/Emergency, `department`)                    | Keep `patients` (`patient_number` UHID), `contacts`, `contact_patient_links`, `consents`. Link visits through new `encounters` table. | Preserve DPDP consent capture & duplicate flagging (`confirmNotDuplicate`); never merge patients by phone alone.                                                                                                                                                              |
| **Clinical Management** (`consultation`, `doctor`, `diagnosis`, `medicine`, `notes`)              | New `clinical` module (`consultations` table) linked to `patient_id`, `doctor_id`, `encounter_id`.                                    | **Owner sign-off required:** `docs/PROJECT_CONTEXT.md` §3 (`FUT-006`) explicitly excluded clinical notes/medical history for the pilot. Restrict strictly to `doctor` & `nurse` (`clinic_manager` metadata/audit only if needed); never expose to `receptionist` or HR roles. |
| **Lab & Radiology** (`diagnostic orders`: Blood, Urine, X-Ray, CT, MRI, Ultrasound, ECG)          | New `diagnostics` module (`diagnostic_orders` table) with workflow `ordered → sample_collected → completed / cancelled`.              | Never store raw DICOM/PDF binaries in PostgreSQL (`AGENTS.md`); if report files are added later, use `integrations/storage/` like `hr-claims/attachments.js`.                                                                                                                 |
| **Admission & Bed Management** (`12 beds`, wards: General/ICU/Private/Emergency, admit/discharge) | New `ipd` module (`wards`, `beds`, `ipd_admissions`) scoped by `branch_id`.                                                           | Use `SELECT ... FOR UPDATE` on `beds` + partial unique index so two staff cannot double-admit to the same bed.                                                                                                                                                                |
| **Nursing Station** (`BP`, `Pulse`, `Temp °C`, `SpO2 %`, observation/MAR note)                    | New `nursing` module (`nursing_observations`) linked to `patient_id` & optional `admission_id`/`encounter_id`.                        | Validate physiological ranges with Zod (e.g., SpO2 `0–100`, temp `25–45 °C`) without blocking emergency edge cases.                                                                                                                                                           |
| **Billing & Payments** (`charge`, `amount ₹`, `UPI/Cash/Card/Bank Transfer`, `Paid/Pending`)      | New `billing` module (`patient_bills`, `bill_line_items`, append-only `bill_payments`).                                               | Store money as `numeric(12,2)`; compute totals & balances in `BigInt` paise (`core/money.js`). Never invent GST/tax rates (`AGENTS.md`): rates are effective-dated `tax_rules` data (owner decision 2026-12-06).                                                              |
| **Pharmacy & Inventory** (`medicine`, `batch`, `qty`, `expiry`, `<10 low stock`, `+10 restock`)   | New `pharmacy` module (`inventory_items`, `inventory_batches`, append-only `inventory_movements`).                                    | Never overwrite `quantity_on_hand` directly without an audit ledger row in `inventory_movements`.                                                                                                                                                                             |
| **Staff & HRMS Flow** (`roster`, `attendance`, `OT hours`)                                        | Already built in `SUNTEK_MGT`. Only add **overtime approval** (`SRS-HR-012`) separately if required.                                  | Keep `SUNTEK_MGT` completely decoupled from `SUNTEK_OPS` (`product-boundaries.test.js`).                                                                                                                                                                                      |
| **Hospital Dashboard & Intelligence**                                                             | Extend `SUNTEK_OPS` analytics (`ops.routes.js`) + `ClinicDashboardPage` / `OwnerDashboardPage`.                                       | Only show/query `SUNTEK_OPS` metrics when `SUNTEK_OPS` is `visible` (`productVisible(auth, 'SUNTEK_OPS')`).                                                                                                                                                                   |

---

## 5. Detailed Database Migration Plan (`000033`–`000036`)

All migrations go in `apps/api/src/db/migrations/` (forward-only, reversible `down()`, `gen_random_uuid()` PKs, `timestamptz` timestamps, composite `(organization_id, id)` FKs, canonical forced RLS).

### Migration 33: `20261206000033_hospital_operations_foundation.js`

1. Seed `product_modules` under `SUNTEK_OPS` (`product_id` looked up by `code = 'SUNTEK_OPS'`):
   - `clinical` — `Clinical consultations & prescriptions`
   - `diagnostics` — `Lab & radiology orders`
   - `ipd` — `Inpatient admissions & bed management`
   - `nursing` — `Nursing observations & vitals`
   - `billing` — `Patient billing & payments`
   - `pharmacy` — `Pharmacy & batch inventory`
2. Create `encounters`:
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT`
   - `branch_id uuid NOT NULL` → `FOREIGN KEY (organization_id, branch_id) REFERENCES branches(organization_id, id)`
   - `patient_id uuid NOT NULL` → `FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id)`
   - `doctor_id uuid` → `FOREIGN KEY (organization_id, doctor_id) REFERENCES doctors(organization_id, id)`
   - `appointment_id uuid` → `FOREIGN KEY (organization_id, appointment_id) REFERENCES appointments(organization_id, id)`
   - `queue_entry_id uuid` → `FOREIGN KEY (organization_id, queue_entry_id) REFERENCES queue_entries(organization_id, id)`
   - `visit_type text NOT NULL CHECK (visit_type IN ('opd', 'ipd', 'emergency'))`
   - `department_name text` _(denormalized/clinical label so Ops stays decoupled from Mgt `departments`)_
   - `status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'admitted', 'discharged', 'closed'))`
   - `started_at timestamptz NOT NULL DEFAULT now()`, `ended_at timestamptz`, `created_by_user_id uuid`
   - `UNIQUE (organization_id, id)` + forced RLS.

### Migration 34: `20261206000034_ipd_and_nursing.js`

1. `wards`:
   - `id`, `organization_id`, `branch_id`, `name text NOT NULL`, `ward_type text NOT NULL CHECK (ward_type IN ('general', 'icu', 'private', 'emergency'))`, `status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive'))`, `created_at`, `UNIQUE (organization_id, id)`, `UNIQUE (organization_id, branch_id, name)`, forced RLS.
2. `beds`:
   - `id`, `organization_id`, `branch_id`, `ward_id`, `bed_code text NOT NULL`, `status text NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'occupied', 'maintenance'))`, `UNIQUE (organization_id, id)`, `UNIQUE (organization_id, branch_id, bed_code)`, composite FKs to `branches` and `wards`, forced RLS.
3. `ipd_admissions`:
   - `id`, `organization_id`, `branch_id`, `patient_id`, `encounter_id`, `bed_id`, `attending_doctor_id`, `status text NOT NULL DEFAULT 'admitted' CHECK (status IN ('admitted', 'discharged', 'transferred'))`, `idempotency_key text`, `admission_notes text`, `discharge_summary text`, `admitted_at timestamptz NOT NULL DEFAULT now()`, `discharged_at timestamptz`, `admitted_by_user_id uuid`, `discharged_by_user_id uuid`
   - `UNIQUE (organization_id, id)`, `UNIQUE (organization_id, idempotency_key)`
   - **Partial Unique Index (Race Prevention):** `CREATE UNIQUE INDEX ipd_one_active_per_bed ON ipd_admissions (organization_id, bed_id) WHERE status = 'admitted';`
   - **Partial Unique Index (Patient Guard):** `CREATE UNIQUE INDEX ipd_one_active_per_patient ON ipd_admissions (organization_id, patient_id) WHERE status = 'admitted';`
   - Forced RLS.
4. `nursing_observations`:
   - `id`, `organization_id`, `branch_id`, `patient_id`, `encounter_id`, `admission_id` (nullable FK to `ipd_admissions`), `recorded_by_user_id uuid NOT NULL`, `bp_systolic smallint CHECK (bp_systolic BETWEEN 30 AND 300)`, `bp_diastolic smallint CHECK (bp_diastolic BETWEEN 20 AND 200)`, `pulse_bpm smallint CHECK (pulse_bpm BETWEEN 20 AND 300)`, `temperature_c numeric(4,1) CHECK (temperature_c BETWEEN 25.0 AND 45.0)`, `spo2_pct smallint CHECK (spo2_pct BETWEEN 0 AND 100)`, `note text CHECK (note IS NULL OR length(note) <= 2000)`, `recorded_at timestamptz NOT NULL DEFAULT now()`, forced RLS.

### Migration 35: `20261206000035_clinical_and_diagnostics.js`

1. `consultations`:
   - `id`, `organization_id`, `branch_id`, `patient_id`, `encounter_id`, `doctor_id` (FK `doctors`), `diagnosis text NOT NULL CHECK (length(diagnosis) BETWEEN 2 AND 500)`, `prescription_text text CHECK (prescription_text IS NULL OR length(prescription_text) <= 4000)`, `clinical_notes text CHECK (clinical_notes IS NULL OR length(clinical_notes) <= 8000)`, `recorded_at timestamptz NOT NULL DEFAULT now()`, `created_by_user_id uuid NOT NULL`, `UNIQUE (organization_id, id)`, forced RLS.
   - Index `(organization_id, patient_id, recorded_at DESC)`.
2. `diagnostic_orders`:
   - `id`, `organization_id`, `branch_id`, `patient_id`, `encounter_id`, `ordered_by_doctor_id` (nullable FK `doctors`), `modality text NOT NULL CHECK (modality IN ('blood', 'urine', 'xray', 'ct', 'mri', 'ultrasound', 'ecg', 'other'))`, `test_name text NOT NULL CHECK (length(test_name) BETWEEN 2 AND 200)`, `status text NOT NULL DEFAULT 'ordered' CHECK (status IN ('ordered', 'sample_collected', 'completed', 'cancelled'))`, `result_summary text CHECK (result_summary IS NULL OR length(result_summary) <= 4000)`, `ordered_by_user_id uuid NOT NULL`, `completed_by_user_id uuid`, `ordered_at timestamptz NOT NULL DEFAULT now()`, `completed_at timestamptz`, `UNIQUE (organization_id, id)`, forced RLS.
   - Index `(organization_id, branch_id, status, ordered_at DESC)`.

### Migration 36: `20261206000036_billing_and_pharmacy.js`

1. `ALTER TABLE organizations ADD COLUMN next_bill_seq integer NOT NULL DEFAULT 1 CHECK (next_bill_seq > 0);`
2. `patient_bills`:
   - `id`, `organization_id`, `branch_id`, `patient_id`, `encounter_id`, `bill_number text NOT NULL CHECK (bill_number ~ '^[A-Z0-9-]{1,30}$')`, `description text NOT NULL`, `total_amount numeric(12,2) NOT NULL CHECK (total_amount > 0)`, `paid_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0 AND paid_amount <= total_amount)`, `status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'partially_paid', 'paid', 'void'))`, `idempotency_key text`, `created_by_user_id uuid NOT NULL`, `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`
   - `UNIQUE (organization_id, id)`, `UNIQUE (organization_id, bill_number)`, `UNIQUE (organization_id, idempotency_key)`, forced RLS.
3. `bill_line_items`:
   - `id`, `organization_id`, `bill_id` (FK `patient_bills` ON DELETE CASCADE), `category text NOT NULL CHECK (category IN ('consultation', 'diagnostic', 'bed', 'pharmacy', 'procedure', 'other'))`, `description text NOT NULL`, `quantity numeric(10,2) NOT NULL DEFAULT 1 CHECK (quantity > 0)`, `unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0)`, `line_total numeric(12,2) NOT NULL CHECK (line_total >= 0)`, forced RLS.
4. `bill_payments` _(append-only)_:
   - `id`, `organization_id`, `branch_id`, `bill_id` (FK `patient_bills`), `amount numeric(12,2) NOT NULL CHECK (amount > 0)`, `mode text NOT NULL CHECK (mode IN ('upi', 'cash', 'card', 'bank_transfer'))`, `reference_no text`, `idempotency_key text`, `recorded_by_user_id uuid NOT NULL`, `paid_at timestamptz NOT NULL DEFAULT now()`
   - `UNIQUE (organization_id, idempotency_key)`, forced RLS.
5. `inventory_items`:
   - `id`, `organization_id`, `branch_id`, `name text NOT NULL`, `sku text`, `unit text NOT NULL DEFAULT 'unit'`, `low_stock_threshold integer NOT NULL DEFAULT 10 CHECK (low_stock_threshold >= 0)`, `status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive'))`, `UNIQUE (organization_id, id)`, `UNIQUE (organization_id, branch_id, lower_name)` (via unique index on `(organization_id, branch_id, lower(name))`), forced RLS.
6. `inventory_batches`:
   - `id`, `organization_id`, `branch_id`, `item_id` (FK `inventory_items`), `batch_number text NOT NULL`, `expiry_date date`, `quantity_on_hand integer NOT NULL DEFAULT 0 CHECK (quantity_on_hand >= 0)`, `UNIQUE (organization_id, id)`, `UNIQUE (organization_id, item_id, batch_number)`, forced RLS.
7. `inventory_movements` _(append-only)_:
   - `id`, `organization_id`, `branch_id`, `item_id`, `batch_id`, `movement_type text NOT NULL CHECK (movement_type IN ('restock', 'dispense', 'adjustment', 'expired'))`, `delta_qty integer NOT NULL CHECK (delta_qty <> 0)`, `reason text`, `patient_id` (optional FK `patients`), `performed_by_user_id uuid NOT NULL`, `created_at timestamptz NOT NULL DEFAULT now()`, forced RLS.

---

## 6. Detailed API Contracts & Service Rules (`ops.routes.js`)

All endpoints below are mounted inside `createOpsRouter` (`apps/api/src/modules/ops.routes.js`) so they automatically inherit `withProductGate(..., 'SUNTEK_OPS')` and appear at both `/api/v1/...` and `/api/v1/ops/...`. Every route **must** carry `requirePermission(...)` (or `requireAnyPermission(...)`) and enforce `req.auth.branchIds` scope (`inBranchScope`).

| Module            | Endpoints                                                                                                                                                                              | Required Permission                                             | Transactional / Service Rules                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Encounters**    | `GET /encounters`, `POST /encounters`, `PATCH /encounters/:id`                                                                                                                         | `appointments.read` / `appointments.manage`                     | Links patient + branch + optional `doctorId`/`queueEntryId`; validates branch scope.                                                                                                                                                                                                                                                                                                                                                                                                           |
| **IPD & Beds**    | `GET /ipd/wards`, `POST /ipd/wards`<br>`GET /ipd/beds`, `POST /ipd/beds`, `PATCH /ipd/beds/:id`<br>`GET /ipd/admissions`, `POST /ipd/admissions`, `POST /ipd/admissions/:id/discharge` | `ipd.read`<br>`ipd.manage`                                      | **Admit:** `db.transaction` + `FOR UPDATE` on `beds` row → verify `status === 'available'` → check `Idempotency-Key` under lock → insert `ipd_admissions` → set `beds.status = 'occupied'` → `recordAudit(..., 'ipd.admitted')`.<br>**Discharge:** `FOR UPDATE` on admission & bed → set `discharged_at` → set `beds.status = 'available'` → `recordAudit(..., 'ipd.discharged')`.                                                                                                             |
| **Nursing**       | `GET /nursing/observations`, `POST /nursing/observations`                                                                                                                              | `nursing.read` / `nursing.manage`                               | Validates patient belongs to org & branch scope; requires at least one vital or note; `recordAudit(..., 'nursing.observation_recorded')`.                                                                                                                                                                                                                                                                                                                                                      |
| **Clinical**      | `GET /clinical/consultations`, `POST /clinical/consultations`                                                                                                                          | `clinical.read` / `clinical.manage`                             | Doctor/Nurse clinical-only access. If caller has `doctor` role (without `clinic_manager`/`admin`), optionally verify or default `doctorId` to caller's linked doctor profile; `recordAudit(..., 'clinical.consultation_created')`.                                                                                                                                                                                                                                                             |
| **Diagnostics**   | `GET /diagnostics/orders`, `POST /diagnostics/orders`, `POST /diagnostics/orders/:id/status`                                                                                           | `diagnostics.read` / `diagnostics.order` / `diagnostics.manage` | Enforces valid state transitions: `ordered → sample_collected → completed`, or `ordered/sample_collected → cancelled`; `completed` is terminal.                                                                                                                                                                                                                                                                                                                                                |
| **Billing**       | `GET /billing/bills`, `GET /billing/bills/:id`, `POST /billing/bills`, `POST /billing/bills/:id/payments`, `POST /billing/bills/:id/void`                                              | `billing.read` / `billing.manage` / `billing.pay`               | **Create Bill:** atomically increments `organizations.next_bill_seq` (`BILL-000001`), computes `total_amount` from `lineItems` using `toPaise()`/`fromPaise()`, checks `Idempotency-Key`.<br>**Record Payment:** `FOR UPDATE` on `patient_bills` → checks `Idempotency-Key` on `bill_payments` → verifies `paidPaise + payPaise <= totalPaise` (returns `409 OVERPAYMENT` otherwise) → inserts `bill_payments` → updates `paid_amount` & `status` (`partially_paid` / `paid`) → `recordAudit`. |
| **Pharmacy**      | `GET /pharmacy/items`, `POST /pharmacy/items`, `POST /pharmacy/items/:id/batches`, `POST /pharmacy/batches/:id/move`                                                                   | `pharmacy.read` / `pharmacy.manage`                             | **Stock Move:** `FOR UPDATE` on `inventory_batches` → computes `newQty = currentQty + deltaQty` → rejects `newQty < 0` with `409 INSUFFICIENT_STOCK` → updates batch + inserts `inventory_movements` + `recordAudit`.                                                                                                                                                                                                                                                                          |
| **Ops Analytics** | `GET /analytics/clinic`, `GET /analytics/intelligence`                                                                                                                                 | `appointments.read` (or `owner.dashboard` / `clinic_manager`)   | Returns bed counts (`total`, `occupied`, `available`, `discharged`), diagnostic counts by status, billing `paidPaise`/`pendingPaise` (strings), and `lowStockCount` + `expiringSoonCount`.                                                                                                                                                                                                                                                                                                     |

---

## 7. RBAC Permission Matrix (`staff-access/permissions.js`)

Preserves the core security invariant: **HR/Payroll roles never see clinical/patient data; Reception never sees clinical notes/vitals; Clinical roles never see HR/payroll data.**

| Role                                              | IPD (`read`/`manage`) | Nursing (`read`/`manage`) | Clinical (`read`/`manage`) | Diagnostics (`read`/`order`/`manage`) | Billing (`read`/`manage`/`pay`) | Pharmacy (`read`/`manage`) |
| ------------------------------------------------- | :-------------------: | :-----------------------: | :------------------------: | :-----------------------------------: | :-----------------------------: | :------------------------: |
| `organization_owner`                              |         R / M         |           R / M           |           R / M            |               R / O / M               |            R / M / P            |           R / M            |
| `organization_admin`                              |         R / M         |           R / M           |           R / M            |               R / O / M               |            R / M / P            |           R / M            |
| `clinic_manager`                                  |         R / M         |           R / M           |           R / —            |               R / O / M               |            R / M / P            |           R / M            |
| `doctor`                                          |         R / M         |           R / —           |           R / M            |               R / O / —               |                —                |           R / —            |
| `nurse`                                           |         R / —         |           R / M           |           R / —            |               R / — / M               |                —                |           R / M            |
| `receptionist`                                    |         R / M         |             —             |             —              |                 R / —                 |            R / M / P            |             —              |
| `hr_manager`                                      |           —           |             —             |             —              |                   —                   |                —                |             —              |
| `payroll_manager`                                 |           —           |             —             |             —              |                   —                   |                —                |             —              |
| `finance_manager`                                 |           —           |             —             |             —              |                   —                   |       R / — _(optional)_        |             —              |
| `department_manager` / `team_leader` / `employee` |           —           |             —             |             —              |                   —                   |                —                |             —              |

_(Note: If you want dedicated **Lab Technician** or **Pharmacist** staff logins in the future, add `lab_technician` and `pharmacist` to `ROLES` in `permissions.js` + `user_role_assignments` check constraint migration.)_

---

## 8. Frontend Integration (`apps/web/src`)

### 8.1 Feature Modules & Shared Components

Create isolated feature folders under `apps/web/src/features/`:

- `features/ipd/`: `AdmissionsPage.jsx`, `BedBoard.jsx`, `ipd-api.js`
- `features/nursing/`: `NursingStationPage.jsx`, `nursing-api.js`
- `features/clinical/`: `ClinicalPage.jsx`, `clinical-api.js`
- `features/diagnostics/`: `DiagnosticsPage.jsx`, `diagnostics-api.js`
- `features/billing/`: `BillingPage.jsx`, `billing-api.js` (format rupees using `apps/web/src/lib/money.js` — whole rupees when `.00`, matching CI E2E & B19)
- `features/pharmacy/`: `PharmacyPage.jsx`, `pharmacy-api.js`
- `features/patients/PatientsPages.jsx`: extend `PatientDetailPage` with permission-guarded summary sections/links (`if (auth.can('clinical.read')) ...`).
- `features/analytics/ClinicDashboardPage.jsx` & `OwnerDashboardPage.jsx`: add Hospital Intelligence cards (`Occupied beds`, `Pending diagnostics`, `Recorded revenue`, `Outstanding bills`, `Low stock alerts`).

### 8.2 Routing, Navigation & Product Visibility

1. **`apps/web/src/app/access.js`:**
   ```js
   const OPS_PATHS = [
     '/clinic',
     '/reception',
     '/patients',
     '/doctors',
     '/privacy',
     '/messaging',
     '/clinical',
     '/diagnostics',
     '/admissions',
     '/nursing',
     '/billing',
     '/pharmacy',
   ];
   ```
2. **`apps/web/src/app/navigation.js`:**
   - Extend `Clinic` group (with `product: 'SUNTEK_OPS'`) for `Clinical` (`/clinical`), `Lab & radiology` (`/diagnostics`), `Admissions & beds` (`/admissions`), `Nursing station` (`/nursing`), `Pharmacy` (`/pharmacy`), and `Billing & payments` (`/billing`, or under a `Hospital money` sub-item).
   - Every item sets `show: has('<permission>')` so each role sees only its own workflow.
3. **`apps/web/src/app/App.jsx` & `apps/web/src/ops/OpsApp.jsx`:**
   - Mount identical `<Route>` entries wrapped in `<RequirePermission permission="...">` in **both** `App.jsx` and `OpsApp.jsx` so `npm run build:ops` stays in sync.
4. **Mobile & Read-Only UX:**
   - Wrap all data tables in `Card` / `<div className="overflow-x-auto">` so every page passes 390 px mobile layout checks (`CHANGES-FOR-MAIN.md` §4).
   - Disable mutation buttons cleanly when `productInfo(auth, 'SUNTEK_OPS')?.readOnly` is true (displaying the existing `ProductNotices` banner).

---

## 8b. `SUNTEK_MGT` Improvement: Employee Self-Profile View & Inline Profile Change

### Current Gap Observed in `demo2`

- `loadAuthContext` (`apps/api/src/modules/authentication/auth.service.js`) puts only `id`, `employee_number`, `full_name`, `branch_id`, `department_id`, and `employment_status` on `req.auth.employee`.
- `GET /hr/employees` and `GET /hr/employees/:id` (`apps/api/src/modules/hr-employees/index.js`) require `employees.read`, which regular employees, doctors, and nurses do not hold.
- `selfProfileRequestsRouter` (`apps/api/src/modules/hr-employees/profile-requests.js`) exposes only `GET /me/profile-requests` and `POST /me/profile-requests`—there is **no `GET /me/profile` endpoint**.
- Consequently, `MyRequestsPage` (`apps/web/src/features/requests/RequestsPages.jsx` at `/my-requests`) renders an empty `ProfileRequestForm` (`useState({})`), giving employees no way to verify their stored details before requesting corrections.

### Backend Design (`SUNTEK_MGT`, No DB Migration Needed)

1. **New Endpoint (`GET /me/profile`):**
   - Add a `selfProfileRouter` in `apps/api/src/modules/hr-employees/` (or extend `profile-requests.js`) and mount it at `/me/profile` inside `apps/api/src/modules/mgt.routes.js` behind `withProductGate(..., 'SUNTEK_MGT')`.
   - Enforce `requireEmployee(req)` (uses `req.auth.employee.id` strictly—never accepts a route/query `employeeId` param, preventing IDOR) inside `withTenant(db, orgId, ...)`.
   - Query `employees as e` joined with `branches`, `departments`, `designations`, `shifts`, and `employees as m` (reporting manager), returning **non-sensitive profile fields only**:
     - **Personal & Contact:** `id`, `employeeNumber`, `fullName`, `mobile` (unmasked for own profile only), `email`, `emergencyContactName`, `emergencyContactPhone`
     - **Work & Employment (read-only):** `branch`, `department`, `designation`, `shift`, `reportingManager`, `weeklyOffDays`, `employmentType`, `employmentStatus`, `joiningDate`, `exitDate`
   - **Explicit Exclusions:** Never return salary structures, bank details, or statutory IDs (PAN/Aadhaar/UAN) from this endpoint.
2. **Keep HR-Approved Audit Trail (`POST /me/profile-requests`):**
   - Retain `profile_update_requests` as the write path so HR still reviews/approves changes (especially `other` / mobile sign-in number changes) with full `recordAudit(...)` history.
3. **Guardrail Test Update:**
   - Add `'GET /api/v1/me/profile'` to `HANDLER_CHECKED` in `apps/api/tests/integration/route-authorization.test.js` (`check: 'own linked employee record only'`, `open: []`, `employee: true`), and add integration tests verifying: (a) employee sees only their own profile (unmasked mobile), (b) a login without a linked employee receives `404`, and (c) `patient`/`platform` tokens are rejected with `401`.

### Frontend Design (`apps/web/src`)

1. **Replace the Blank Profile-Change View (`RequestsPages.jsx` + `navigation.js`):**
   - Replace the standalone blank "Profile change" card in `MyRequestsPage` (`/my-requests`, also optionally aliased at `/my-profile` in `App.jsx`) with a unified **"My Profile"** view fetched via `useQuery({ queryKey: ['me', 'profile'], queryFn: () => apiFetch('/me/profile') })`.
   - Update the `My work` menu item in `apps/web/src/app/navigation.js` from `'Shift & profile changes'` to `'My profile & shifts'` (keeping `product: 'SUNTEK_MGT'`, `show: isEmployee`, and keeping `/my-requests` so existing links and `demo-check-pages.js` remain valid).
2. **Unified View + Inline Edit / Request Change UX:**
   - **Personal & Contact Card:** Displays current Full name, Email, Mobile number, Emergency contact name, and Emergency contact phone, with an inline **"Request change"** button.
   - **Work & Employment Card:** Displays read-only Employee ID, Branch, Department, Designation, Reporting manager, Shift & weekly off days, Employment type/status, and Joining date (with a helper note that HR manages work assignments).
   - **Inline Change Mode:** Clicking **"Request change"** pre-fills `fullName`, `email`, `emergencyContactName`, and `emergencyContactPhone` with the employee's **current** values from `GET /me/profile`. On submit, diff against the original values so `POST /me/profile-requests` sends **only changed fields** (plus optional `other` text for mobile number/address) and `reason`.
   - **Inline Pending / History Status:** Render pending and past `profile-requests` directly below the profile card (highlighting pending changes next to current values) and invalidate `['me', 'profile']` + `['me', 'profile-requests']` on approval/submission.

---

## 9. Demo Seed, Nightly Reset & Documentation Sync

1. **`apps/api/scripts/demo-seed-more.js`:**
   - Seed Sunrise Hospital (`sunrise`) through the real API endpoints using role tokens (`clinic@`, `doctor@`, `nurse@`, `reception@`):
     - 3 wards (`General Ward`, `ICU`, `Private Room`) + 12 beds (`B01`–`B12`), with 3–4 active IPD admissions and 2 discharged admissions.
     - 6+ consultations across the 4 demo doctors (`Dr. Kavya`, `Dr. Arjun`, `Dr. Meera`, `Dr. Rahul`).
     - 6+ diagnostic orders spanning `ordered`, `sample_collected`, and `completed`.
     - 8+ nursing observations (vitals) on admitted & OPD patients.
     - 6+ patient bills (`Paid`, `Partially paid`, `Pending`) across `UPI`, `Cash`, and `Card`.
     - 8+ pharmacy inventory items/batches including 2 low-stock items (`< 10`) and 1 near-expiry batch.
   - Add corresponding keys to `DEMO_MINIMUMS` so CI's `demo-seed` job (all 7 weekdays) enforces non-empty data.
2. **`apps/api/src/demo/daily-reset.js`:**
   - Bump `DEMO_SEED_VERSION` (e.g., `'2026-12-06'`) so the live Render demo wipes and reloads on deploy instead of waiting for `03:00 IST`.
3. **Documentation:**
   - Update `docs/PROJECT_CONTEXT.md` (remove clinical notes exclusion if approved, document migrations 33–36 and new API mounts), `docs/api.md`, and `DEMO.md`.

---

## 10. Verification & CI Gate Checklist

Every phase must pass all local & CI checks from `AGENTS.md` and `.github/workflows/ci.yml`:

1. **Automated Guardrail Tests (Must Update & Pass):**
   - `apps/api/tests/product-boundaries.test.js`: add `'ipd'`, `'nursing'`, `'clinical'`, `'diagnostics'`, `'billing'`, `'pharmacy'` to `OPS`.
   - `apps/api/tests/integration/route-authorization.test.js`: automatically verifies every new route refuses unauthenticated callers (`401`), wrong tokens (`patient`/`platform`), and unauthorized roles (`403`); add `'GET /api/v1/me/profile'` (`employee: true`) to `HANDLER_CHECKED`.
   - `apps/api/tests/integration/tenant-isolation.test.js` + per-module integration tests: verify Org A cannot read/mutate Org B records; verify `GET /me/profile` returns only the caller's linked employee (and `404` when unlinked); verify `withProductGate` returns `404` when `SUNTEK_OPS` is `cancelled` and `403 PRODUCT_READ_ONLY` when `suspended`.
   - Concurrency tests: `Promise.all` double-admit to the same bed (only 1 succeeds, 1 gets conflict) and `Promise.all` duplicate bill payment with same `Idempotency-Key` (returns same payment, never double-charges).
2. **Domain & Bundle Matrix (`.github/workflows/ci.yml`):**
   - Add new unit/component test files to `test:ops` scripts in `apps/api/package.json` and `apps/web/package.json` so `test-domains` (`mgt`, `ops`, `platform`) executes them.
   - Verify all 5 frontend builds succeed: `staff`, `mgt`, `ops`, `patient`, `platform` (`npm run build:all`).
3. **Commands to Run Before Every PR:**
   ```bash
   npm run lint && npm run format:check && npm test && npm run build:all
   npm run test:mgt && npm run test:ops && npm run test:platform
   npm run test:integration --workspace apps/api
   npm run seed:demo --workspace apps/api
   ```
