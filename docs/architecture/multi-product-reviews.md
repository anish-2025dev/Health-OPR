# Multi-product plan: reviews, findings and why earlier versions failed

- Status: record of the review process for the approved plan
  ([`multi-product-plan.md`](multi-product-plan.md), version 6, approved by the owner on 2026-12-09).
- Every review was read against `main` at `a9d2b46`, and every point was checked against the code
  before it was adopted or rejected. Nothing in this file is implemented by itself; the plan's phases
  implement it.
- The reviewer was GPT, given the plan, the earlier review and the repository. Its findings are kept
  word for word (tables turned into lists); my verdict on each is in the "checked" parts.

## 1. Timeline

| Step      | Date       | What happened                                                        |
| --------- | ---------- | -------------------------------------------------------------------- |
| Version 1 | 2026-12-08 | First draft: products mapped, couplings found. Replaced by version 2 |
| Version 2 | 2026-12-08 | Phases M0–M8, ownership map, five test rules, first decisions        |
| Review 1  | 2026-12-08 | GPT reviewed version 2: 88 findings, verdict "rework"                |
| Version 3 | 2026-12-08 | Review 1 checked and folded in                                       |
| Version 4 | 2026-12-08 | Owner's additions: scaling one product alone, the separation ladder  |
| Review 2  | 2026-12-09 | GPT reviewed version 4: 91 findings, verdict "rework"                |
| Version 5 | 2026-12-09 | Review 2 checked and folded in, plus my own `withSystem` finding     |
| Review 3  | 2026-12-09 | GPT reviewed version 5: 44 findings, verdict "rework; approve M0–M1" |
| Version 6 | 2026-12-09 | Review 3 checked and folded in. Approved by the owner                |

## 2. Why each earlier version failed

**Version 1 (draft).** It found the problems but had no safe order of work. It was a list of findings
with a target folder layout, not a plan anyone could approve: no phases, no tests that prove a move
changed nothing, no decisions.

**Version 2.** The first full plan. Review 1 showed it was not safe enough to implement:

- **It missed a real security leak.** It hid other products' roles in the role list, but left their
  permissions active. An HR-only client could give someone the Clinic manager role and, through it,
  read the shared staff list (`users.read` on the shared `/users` route).
- **It accepted a fail-open check.** The product gate allows a request when the product row is missing
  from the catalog.
- **Its tests could not prove what they claimed.** The boundary test checked only top-level files with
  one pattern; SQL table access, jobs, patient and WhatsApp entry points and web page permissions were
  not covered.
- **Some phases were too big** (M2, M3, M6), and the M3 migrations had no safe path for existing data.
- **Some facts were wrong:** `/mgt` and `/ops` were called accidental when they are deliberate aliases;
  employee sign-in was called unused.

**Version 3.** Fixed all of that, and nothing failed in it as a restructuring plan. It did not yet
answer the owner's questions on scaling one product alone and separating products later, so version 4
added them.

**Version 4.** The restructuring phases held, but the new section 14 **promised too much**:

- It called separate processes per product "Ready", while the deployment has one API, one Caddy route
  and no jobs worker.
- It called a schema split "a list of `ALTER TABLE … SET SCHEMA`", ignoring database logins, grants,
  RLS, triggers and the shared tables.
- It called the doctor→department link "the last shared-table link"; every product also references the
  shared users, organizations and branches.
- It called a repository split "mechanical".
- **And it had a rule that could not pass:** "products may not use `withSystem`", while seven modules
  that become product code already use it (my own finding, not the reviewer's).

**Version 5.** Fixed those, but review 3 found gaps in the details:

- **Contradiction:** employee mobile-code sign-in was HRS-only, yet "sign-in" was shared on every copy.
  Where `/auth/employee/*` goes, and whether `/auth/me` gives the same answer on every copy, was not
  stated.
- **The leak fix (R1) came after the registry change (M2a)**, so a release could carry one without the
  other.
- **The app-settable RLS bypass** was left for "later" instead of being a condition before real data.
- **The shared tables were not listed by name**, the platform console had no place in the multi-copy
  picture, and there was no database connection budget.
- **The audit "envelope" was presented as if it were an event contract.** It is not: audit is written
  in the business transaction today.
- **Wording overstated again:** step 1 "Done" (nothing is implemented), "100 companies is small"
  (not measured).
- **Two of my summaries of review 2 were wrong**, and two points of review 1 were missing from the
  crosswalk.

**Version 6** fixed all of these and was approved. The reviewer's verdict on version 5 was still
"rework", but its bottom line, "approve M0–M1 as groundwork", is what version 6 does. Every remaining
caveat (shared database, shared sign-in, no physical patient-data separation) is stated in the plan's
section 14, not hidden.

## 3. My own finding

During the check of review 2 I found that seven modules that become product code call `withSystem`
directly: `clinic/routes.js:956`, `patients/portal.routes.js:67`, `whatsapp/routes.js:112,158,239`,
`reminders/task-deadlines.js:17,24`, `retention/claim-files.js:22`,
`authentication/employee-login.js:28` and 12 calls in `patient-accounts/index.js`. Version 4's rule
would have failed in M4. Version 5 replaced the rule with named system lookups in `shared/`.

## 4. Review 1: GPT's review of version 2 (2026-12-08)

**Verdict: rework before approval.** Its three highest risks: role ownership not enforced on shared
routes; the M3 catalog migration underspecified; boundary tests that don't prove SQL ownership, job
ownership, patient and webhook gating or web page permissions. It confirmed G1, R1, W1 and J1 in the
code, and found the R1 leak through `users.read`.

### Checked

Folded into version 3:

- **Adopted:** the role leak (effective permissions switched off), fail-closed gate, `/auth/me`
  filtering, registry-applied gate, derived table ownership, stronger import test, route and audit
  snapshots, entry-point tests, M2, M3 and M6 split, employee sign-in as a behaviour change, safe
  `down`.
- **Partly adopted:** H-01 (no full SQL parser), H-04 (later widened to 12 high-risk routes), H-07
  (later reversed: seeds are scanned), H-10, B-13 (later an OpenAPI ratchet), D-12.
- **Not correct:**
  - P5 "372 lines": it is 371.
  - D-04 "nursing and clinical rows missing": migration
    `20261206000033_hospital_operations_foundation.js:15,18` inserts them.
  - W1 "mgt/ops have page tests": `Surfaces.test.jsx` checks menus only.
  - The claim that only C1 crosses HRS and OPR was checked by my scan of every `REFERENCES` clause.
    It is author-reported; the reviewer did not reproduce it.

### Findings (88)

- **GPT-A-01** (A, Medium; plan 4a P1): Product-literal count alone is not a useful measure of future coupling: many occurrences belong to the feature itself and should remain local. The plan already acknowledges this, but it does not define which eight occurrences are shared or an acceptance threshold.
  - Evidence: `apps/web/src/app/navigation.js`; `apps/web/src/app/access.js`; `apps/api/src/modules/subscriptions/gate.js:26-60`
  - Suggested fix: Publish an exact occurrence inventory with ownership classification and only fail tests on shared-layer product knowledge.
- **GPT-A-02** (A, Medium; plan 4a P3): The router is intentionally mounted twice for backward compatibility. Calling this duplicate mounting as a defect risks removing live root endpoints or misidentifying aliases as route collisions.
  - Evidence: `apps/api/src/api/v1/index.js:132-169`
  - Suggested fix: Treat `/mgt` and `/ops` as explicit legacy aliases in route metadata and allow only those declared alias pairs.
- **GPT-A-03** (A, Medium; plan 4b C1): A single FK is not the only coupling: OPR's doctor query joins `departments`, and doctor validation queries it. Analytics also joins departments from payroll and attendance; these are table-level couplings, not just the FK.
  - Evidence: `apps/api/src/modules/clinic/routes.js:90-113`; `apps/api/src/modules/analytics/index.js:73-80,154-157`
  - Suggested fix: Define the department ownership exception's full SQL/API contract, not only the FK.
- **GPT-A-04** (A, Low; plan 4b C2): The two employee reads are real, but “every signed-in request” is too broad if interpreted as each authenticated route/request without conditions: auth context is loaded for requests that run `authenticate`; the second query is conditional on an employee profile.
  - Evidence: `apps/api/src/modules/authentication/auth.service.js:354-449`
  - Suggested fix: Reword as “every staff-authenticated request loads the employee row; manager count query runs only when a row exists.”
- **GPT-A-05** (A, Medium; plan 4b C3): Analytics sections are conditionally mounted per product, but `summarizeTasks` is imported into the same shared module and owner analytics combine payroll/HR data. Moving whole analytics router without preserving the URL and per-section auth could expose a route or alter role behaviour.
  - Evidence: `apps/api/src/modules/analytics/index.js:1-10,98-115,236-245`; `apps/api/src/modules/mgt.routes.js:55-60`; `apps/api/src/modules/ops.routes.js:68-72`
  - Suggested fix: Split section factories behind a stable composer and explicitly test route methods, query params, status codes and permission checks per section.
- **GPT-A-06** (A, Medium; plan 4c G1): Confirmed fail-open: if product catalog lookup returns null, both staff gate and patient/WhatsApp write gate allow.
  - Evidence: `apps/api/src/modules/subscriptions/access.js:75-77`; `apps/api/src/modules/subscriptions/gate.js:35-43,84-86`
  - Suggested fix: Fail closed for unknown product code and missing product row with a 404/503 policy; distinguish catalog outage from unpurchased subscription.
- **GPT-A-07** (A, Medium; plan 4c R1): Confirmed. Roles and permissions are returned in `/users/roles` without product filtering; assignment schema accepts the union of all static role keys and `canAssignRole` does not check entitlement.
  - Evidence: `apps/api/src/modules/staff-access/users.routes.js:17-20,49-63,80-93`; `apps/api/src/modules/staff-access/permissions.js:333-347`
  - Suggested fix: Filter catalog and enforce allowed product roles in both listing and write validation; apply the same rule to create, replace, remove and legacy assignments.
- **GPT-A-08** (A, Medium; plan 4c W1): Confirmed real drift: combined `/payroll/setup` uses `payroll.read`, HRS-only uses `payroll.manage`; combined `/attendance/employees/:id` has no route wrapper while HRS-only uses `attendance.read`; combined `/users` uses `users.manage` while OPR-only uses `users.read`.
  - Evidence: `apps/web/src/app/App.jsx:195,271-280,237-242`; `apps/web/src/mgt/MgtApp.jsx:142-148,184-188`; `apps/web/src/ops/OpsApp.jsx:309-315`
  - Suggested fix: Use one canonical route manifest, but first settle the intended permission per page and assert it in tests; do not simply copy the combined app's weaker checks.
- **GPT-A-09** (A, Medium; plan 4c J1): Confirmed: all four jobs are started before `PRODUCT_MODE` is checked, including HRS-only retention/reminders in an OPR-only process.
  - Evidence: `apps/api/src/api/v1/index.js:76-107,132-169`
  - Suggested fix: Registry must distinguish `processMode` eligibility from job ownership; test each mode and shared jobs.
- **GPT-A-10** (A, Medium; plan 4c D1): `42P01` catch exists, but the claim that it is always harmless is wrong: `assertDoctorRefs` runs within a Knex transaction and PostgreSQL marks that transaction failed after undefined-table SQL; catching the error does not restore transaction usability.
  - Evidence: `apps/api/src/modules/clinic/routes.js:104-115`
  - Suggested fix: Delete fallback or test it with a real PostgreSQL transaction; do not claim it permits decoupled deployments.
- **GPT-A-11** (A, Medium; plan 4c D2): Partly true: `/departments` is behind the HRS gate, but the doctor request schema and API accept `departmentId`; the UI is the missing field. “Can never be set” is too absolute because API clients can send it where HRS is present.
  - Evidence: `apps/api/src/modules/mgt.routes.js:36-44`; `apps/api/src/modules/clinic/routes.js:49-68,150-177`; `apps/web/src/features/clinic/DoctorsPage.jsx` (form has no department field)
  - Suggested fix: Either add a product-owned OPR department capability, keep this explicitly as an exception with null allowed, or remove the FK after a data plan.
- **GPT-A-12** (A, Low; plan 4c D3): The CI comment is stale, but the exact line number should be checked against the pinned commit; the current CI matrix still builds staff, mgt, ops, patient and platform surfaces and does not deploy those app variants.
  - Evidence: `.github/workflows/ci.yml:94`; `deploy/oracle/web.Dockerfile:1-27`
  - Suggested fix: Correct the comment while touching CI, and avoid tying this cosmetic change to architecture acceptance.
- **GPT-A-13** (A, Low; plan 4c D4): The wording issue is plausible and examples exist, but raw occurrence counts do not prove every instance labels a client as a hospital; OPR screens legitimately need hospital terminology.
  - Evidence: `apps/api/src/modules/platform/index.js:282-348`; `apps/web/src/platform/PlatformApp.jsx`
  - Suggested fix: Inventory user-visible platform-console strings separately from OPR domain strings; change only platform-client wording.
- **GPT-B-01** (B, High; plan 5, 6): `notifications` is listed as OPR but is instantiated in the shared API bootstrap and writes patient notification log entries. The manifest must declare adapter/dependency construction and queue lifecycle, not just the module folder.
  - Evidence: `apps/api/src/api/v1/index.js:15-23,48-62`; `apps/api/src/modules/notifications/index.js:1-4,25-35`
  - Suggested fix: Make the registry supply OPR service factories and dependencies; keep notifications OPR-owned and ensure no staff auth bootstrap eagerly imports its implementation.
- **GPT-B-02** (B, High; plan 5, 6): Patient APIs and WhatsApp have product write gates outside the staff product router. Moving the OPR gate or read-only text into OPR must not leave patient join, patient booking, patient-account and webhook operations ungated.
  - Evidence: `apps/api/src/modules/patients/portal.routes.js:84-106`; `apps/api/src/modules/patient-accounts/index.js:356-375`; `apps/api/src/modules/whatsapp/routes.js:47-65`
  - Suggested fix: Put a stable shared entitlement contract in core/shared and inject OPR's policy; add negative tests for all external entry points.
- **GPT-B-03** (B, High; plan 5, 6): Employee OTP is not just a sign-in controller: its flow creates employee-only users, assigns the `employee` role, mutates employee links, registers devices, audits and issues sessions. Moving only the controller to HRS while keeping generic OTP delivery must preserve those transactional semantics.
  - Evidence: `apps/api/src/modules/authentication/employee-login.js:26-171`; `apps/api/src/modules/otp/index.js:77-188`
  - Suggested fix: Move the entire employee-login orchestration to HRS; keep only a narrowly typed delivery adapter in integrations.
- **GPT-B-04** (B, Medium; plan 5, 6): Platform usage counts employees and patients; the registry `usage(trx, orgIds)` proposal lacks an explicit pre-tenant system-context contract, batching contract, empty result behaviour and permission/data-minimisation guarantees.
  - Evidence: `apps/api/src/modules/platform/index.js:282-348`
  - Suggested fix: Define tenant-safe aggregate-only `usage` signatures and require `withSystem` in the platform composition boundary, not inside product handlers.
- **GPT-B-05** (B, High; plan 5, 6): Patient website remains outside the web registry and builds as its own Vite surface; its routes call OPR API services. A future product's public app cannot be added with only a staff folder unless the platform explicitly limits product-owned public sites.
  - Evidence: `apps/web/src/patient/PatientApp.jsx:1-40`; `apps/web/vite.config.js:1-40`; `deploy/oracle/web.Dockerfile:1-27`
  - Suggested fix: State whether new products may have public/patient surfaces. If yes, manifests must cover surface type, build entrypoint, domain/CORS and deploy mapping; otherwise mark public apps as platform-owned.
- **GPT-B-06** (B, Medium; plan 5, 6): Audit actions encode product ownership but the plan has no catalog or policy for audit event namespaces, event schemas or retention dependencies. Splitting modules can silently change action names and filters.
  - Evidence: `apps/api/src/modules/audit/index.js:11-28`; `apps/api/src/modules/whatsapp/routes.js:263-270`; `apps/api/src/modules/authentication/employee-login.js:102-109,160-169`
  - Suggested fix: Keep audit writer shared; maintain action names as versioned contracts and test important action events during moves.
- **GPT-B-07** (B, Medium; plan 5, 6): `apiV1Router` constructs SMS, WhatsApp, storage, OTP, notifier and processor globally; module ownership in manifests alone does not move dependency creation or avoid loading an unserved product.
  - Evidence: `apps/api/src/api/v1/index.js:35-75`
  - Suggested fix: Make dependency providers lazy and manifest-scoped; shared platform jobs and services should be explicit separate entries.
- **GPT-B-08** (B, Medium; plan 5, 6): The migration manifest `tables` list cannot be the sole ownership truth while all migrations remain in one flat directory and create tables/alter existing tables by raw SQL. Registry tests need parse migrations, trigger/function references and FK edges, not trust declarations.
  - Evidence: `apps/api/src/db/migrations/20261110000002_org_structure_and_employees.js`; `apps/api/src/db/migrations/20261206000039_clinical_notes.js`
  - Suggested fix: Derive table creation, alteration, FK and trigger ownership from migration source or generated schema metadata, then compare against manifests.
- **GPT-B-09** (B, Medium; plan 5, 6): Webhook URL is a live Meta callback, not merely an OPR staff route. Product router migration can accidentally move/rename its URL or bypass signature raw-body parsing.
  - Evidence: `apps/api/src/app.js:61-68,77-80`; `apps/api/src/modules/ops.routes.js` webhook mount; `apps/api/src/modules/whatsapp/routes.js:124-182`
  - Suggested fix: Add contract tests for GET challenge, HMAC signature, raw body and deduplication at the exact existing `/api/v1/webhooks/whatsapp` URL.
- **GPT-B-10** (B, Medium; plan 5, 6): Web's common messaging settings page mixes OPR WhatsApp channel and employee OTP fallback; moving a page without splitting API endpoints/UI permissions will keep a product coupling.
  - Evidence: `apps/api/src/modules/whatsapp/routes.js:188-218`; `apps/web/src/features/integrations/MessagingPage.jsx`
  - Suggested fix: Split UI and settings contracts as planned, then move employee OTP settings to HRS and preserve shared provider status separately.
- **GPT-B-11** (B, Medium; plan 5, 6): `auth/me` entitlement and module catalog response currently includes all products and module state; role filtering alone won't hide product existence if new manifests or error payloads leak names.
  - Evidence: `apps/api/src/modules/subscriptions/access.js:34-73`; `apps/api/src/modules/authentication/auth.routes.js` `presentMe`
  - Suggested fix: Define privacy contract for `/auth/me`, public errors, menus, logs and role labels; filter product metadata consistently.
- **GPT-B-12** (B, Medium; plan 5, 6): Patient account identity is platform-wide even though the patient website and patient-account routes are classified as OPR. The plan moves the patient website under OPR but does not say who owns the global patient identity, OTP/session tables or multi-hospital membership contract. Accidentally treating those tables as tenant OPR data would contradict the current patient-account model.
  - Evidence: `docs/adr/0009-patient-accounts-and-patient-site.md`; `apps/api/tests/db/01_schema.sql` platform-table list; migration `20261110000009_patient_accounts.js`
  - Suggested fix: Keep global patient identity/session/membership explicitly platform/shared; keep patient profiles, consents and clinical records OPR tenant-owned. Make this a named ownership exception, not an implicit move.
- **GPT-B-13** (B, Medium; plan 5, 6): API contract files are not represented in the target product manifest or the five guard-rail tests. A move can preserve runtime routes while leaving `docs/api.md`, OpenAPI paths/schemas and contract fixtures stale; a third product has the same documentation burden.
  - Evidence: `docs/api.md`; `docs/openapi/healthos.yaml`; `apps/api/tests/integration/migrations.test.js`; `.github/workflows/ci.yml` OpenAPI/contract jobs
  - Suggested fix: Add API contract ownership/update checks to each product's test list and make CI fail when runtime routes or schemas drift from OpenAPI.
- **GPT-C-01** (C, High; plan 6, 9 decisions 3, 5, 12): Root aliases are live, while `/mgt` and `/ops` are compatibility aliases. The proposed rule “new product only under its prefix” is sound, but route-collision tests must not reject existing aliases or allow a new product to claim a legacy root path.
  - Evidence: `apps/api/src/api/v1/index.js:132-169`; `apps/api/src/modules/ops.routes.js`; `apps/api/src/modules/mgt.routes.js`
  - Suggested fix: Build a route ownership table with canonical path, alias path, owner, auth/gate and sunset status; permit only registry-declared aliases.
- **GPT-C-02** (C, High; plan 6, 7 M4/M5): Target `shared` list includes `organizations`, `branches`, `users`, `audit` etc. Some are actually product-facing and need product-specific policy. For example `/branches` is shared mount and reachable regardless of `PRODUCT_MODE`; new retail could inherit organization-wide branches and permissions unintentionally.
  - Evidence: `apps/api/src/api/v1/index.js:117-130`; `apps/api/src/modules/branches/index.js`; `apps/api/src/modules/staff-access/users.routes.js:17-20`
  - Suggested fix: Define shared capability versus shared route classification; test API availability by mode and tenant subscription.
- **GPT-C-03** (C, Medium; plan 4b C1, 9 decision 2): Keeping doctors.department_id FK as an exception preserves current referential integrity but retains HRS schema ownership and makes independent OPR schema impossible. Since no doctor form sets it, it creates coupling with little user value.
  - Evidence: `apps/api/src/modules/clinic/routes.js:90-113`; `apps/api/src/db/migrations/20261110000002_org_structure_and_employees.js` employees/departments; `apps/api/src/db/migrations/20261122000018_composite_tenant_foreign_keys.js` doctor FK
  - Suggested fix: Choose explicitly: use an OPR-owned clinical department table, nullable external classification, or remove the field/FK after checking persisted references. Do not claim the architecture is independent with this exception.
- **GPT-C-04** (C, Medium; plan 5): Product `roles` and `permissions` are proposed in manifests, but common user administration, invitation flows, `/auth/me`, tests and role analytics all need a unified authorization representation. The plan does not specify how product roles combine when a user has multiple product roles.
  - Evidence: `apps/api/src/modules/authentication/auth.service.js:381-449`; `apps/api/src/modules/staff-access/users.routes.js:17-20,49-63`; `apps/api/src/modules/agreements/routes.js`
  - Suggested fix: Specify role key namespace, role ownership, permission namespace, collision handling and runtime merge order before M2.
- **GPT-C-05** (C, Medium; plan 6, 7 M2): `usage` and `dashboardSections` are dynamic extension points without timeout, failure isolation or query-cost policy. A new product could stall `/platform` client list or owner dashboard.
  - Evidence: `apps/api/src/modules/platform/index.js:288-348`; `apps/api/src/modules/analytics/index.js:98-115`
  - Suggested fix: Require bounded aggregate queries, per-product timeouts and partial failure semantics; don't couple critical authentication to dashboard contributions.
- **GPT-C-06** (C, Medium; plan 6): API manifest and web manifest appear independent. Nothing defines a shared identifier/contract or build-time verification that both registries agree on product code, route key, feature key, roles and API mode.
  - Evidence: `apps/api/src/config/env.js:38`; `apps/web/vite.config.js`; `apps/web/src/app/access.js`
  - Suggested fix: Keep separate runtime registries if needed, but add a schema contract and CI test that compares normalized API/web product identities.
- **GPT-C-07** (C, Medium; plan 6): “One line in a registry” excludes adding a tenant table's RLS policy, migration, FKs, test-list/CI configuration and potentially CORS/build/deployment surfaces. The goal is only achievable if these are generated/automated or if each product's own migration/test conventions auto-discover.
  - Evidence: `apps/api/knexfile.js:18-22`; `apps/api/tests/db/01_schema.sql`; `.github/workflows/ci.yml` matrix; `apps/web/vite.config.js`
  - Suggested fix: State an exact new-product checklist and make the tests/migrations self-discovering; weaken “one line” to “one registry entry plus product-local artifacts.”
- **GPT-C-08** (C, Medium; plan 6): Registry manifests may become a service locator containing route factories, jobs, SQL callbacks, usage queries, web route trees, permissions and role data; this is over-centralized configuration and difficult to statically validate.
  - Evidence: `apps/api/src/api/v1/index.js:35-169`; `apps/web/src/app/App.jsx`
  - Suggested fix: Keep manifests declarative and small; use explicit product entrypoints for executable code and let a generic loader consume typed exports.
- **GPT-C-09** (C, Medium; plan 9 decision 3): Keeping employee OTP endpoints at `/auth/employee/*` but making them product-aware can reveal HRS subscription by timing/error differences unless both unknown product and nonexistent employee paths are normalized.
  - Evidence: `apps/api/src/modules/authentication/employee-login.js:27-63`; `apps/api/src/modules/authentication/auth.routes.js` request/verify OTP paths
  - Suggested fix: Keep stable response status/body and rate-limit behaviour across absent HRS, unknown company and unknown number; test response timing bounds and avoid subscription-specific error codes.
- **GPT-C-10** (C, Medium; plan 9 decision 5): Root API aliases create a future collision hazard because the URL is unqualified. A new product can accidentally overlap with current shared endpoints or a future legacy mount even if registry paths are unique within products.
  - Evidence: `apps/api/src/api/v1/index.js:132-169`
  - Suggested fix: Reserve current root paths and route namespaces; require new products to use `/api/v1/<key>/` only and reject path shadowing against all root mounts.
- **GPT-C-11** (C, Medium; plan 8, 9 decision 9): The security and operations work is explicitly deferred even though RLS bypass and privileged MFA are called out as concerns. The plan moves authorization and data ownership around before that security track is designed.
  - Evidence: `apps/api/src/core/db.js:25-62`; `docs/adr/0008-auth-sessions.md`
  - Suggested fix: At minimum, define a threat model and ensure M1/M2/M4 cannot widen `withSystem` or weaken role/gate enforcement. LEGAL: TO VERIFY for India-specific privacy obligations.
- **GPT-C-12** (C, Low; plan 9 decision 16): Keeping two explicit frontend origin variables is operationally simpler today, but `FRONTEND_URL` remains required and CORS allows it alongside MGT/OPS/PLATFORM; new product sites need a plan to avoid silently accepting or rejecting origins.
  - Evidence: `apps/api/src/config/env.js:39-51`; `apps/api/src/app.js:44-56`
  - Suggested fix: Keep current variables until a real third site exists; when adding one, validate origin list and exact deployment domains centrally.
- **GPT-D-01** (D, High; plan 7 M3): M3 does not define data backfill for the roles catalog. Existing `user_role_assignments` may contain role keys added by migrations 19, 26 and 36; role rows must be inserted before FK creation and the migration must prove every existing distinct role key maps exactly once.
  - Evidence: `20261110000001_tenancy_foundation.js` user_role_assignments CHECK; `20261122000019_team_leader_role_key.js`; `20261122000026_loan_finance.js`; `20261206000036_pharmacy_inventory.js`
  - Suggested fix: Add roles catalog rows for all deployed values before FK, assert anti-join count is zero, then add FK as `NOT VALID` and validate separately where supported.
- **GPT-D-02** (D, High; plan 7 M3): A direct FK from `role_key` to `roles.code` is only possible if `code` is globally unique. If uniqueness is `(product_id, code)`, `user_role_assignments` lacks the product key needed for that FK. Separately, a catalog FK proves role existence, not that the organization subscribes to its product.
  - Evidence: `apps/api/src/modules/staff-access/users.routes.js:49-63,80-93`; `apps/api/src/modules/subscriptions/access.js`
  - Suggested fix: Add product ownership and entitlement checks to assignment transaction; consider composite FK to a normalized role key table only if organization entitlement is represented relationally.
- **GPT-D-03** (D, High; plan 7 M3): `product_modules` is currently a platform catalog, seeded for MGT/OPR and not tenant data. Referencing it from `organization_module_switches` needs the product_id/module_id relationship plus a check that only OPR modules designated switchable can be switched; a direct FK does not enforce `module_code` belongs to the intended product.
  - Evidence: `20261122000021_products_subscriptions.js:77-84`; `20261207000040_organization_module_switches.js:20-35`; `apps/api/src/modules/subscriptions/modules.js:12-37`
  - Suggested fix: Use `module_id` plus `product_id` composite FK and explicit `switchable` flag; preserve no-row-means-off.
- **GPT-D-04** (D, High; plan 7 M3): Current `product_modules` does not contain `nursing` or `clinical` in migration 21; those rows are inserted by later HMS migrations and their status is updated by migrations 38–40. Migration ordering and catalog backfill must account for current production schema, not just base seed data.
  - Evidence: `20261122000021_products_subscriptions.js:37-51`; `20261207000040_organization_module_switches.js`; `20261206000038_nursing_observations.js`; `20261206000039_clinical_notes.js`
  - Suggested fix: Establish module rows first (or make a guarded `product_modules` insertion in same forward migration), then add FK; verify the existing two switches and default states. LEGAL: TO VERIFY for the reasons tied to clinical/nursing activation.
- **GPT-D-05** (D, High; plan 7 M3): The `down` migration must restore the latest effective role CHECK set, not the original migration-1 list. Current assignments include role keys added by migrations 19, 26 and 36; recreating only the original CHECK would fail or strand valid assignments.
  - Evidence: `20261122000019_team_leader_role_key.js` down; `20261122000026_loan_finance.js` down; `20261206000036_pharmacy_inventory.js` down
  - Suggested fix: Before dropping the catalog FK/table, restore a CHECK containing every currently valid role key; refuse rollback only if values outside that preserved set exist. Never silently delete or reassign users.
- **GPT-D-06** (D, High; plan 7 M3): M3's one PR includes two separate schema redesigns and should not be treated as a single simple migration. Constraint DDL and FK validation can lock `user_role_assignments` and the new switch table; production lock budget, lock_timeout and statement_timeout are unspecified.
  - Evidence: `20261110000001_tenancy_foundation.js` role table; `20261207000040_organization_module_switches.js`; `apps/api/knexfile.js:14-22`
  - Suggested fix: Split role catalog and module catalog migrations; use expand/contract and staged validation; benchmark on a production-sized copy and set explicit lock timeouts.
- **GPT-D-07** (D, Medium; plan 7 M3): The plan says “up and down tested” but doesn't define rollback against populated data. A clean CI database proves almost nothing about role assignment preservation, module switch state or FK data violations.
  - Evidence: `apps/api/tests/integration/migrations.test.js`; `apps/api/tests/db/01_schema.sql`
  - Suggested fix: Add a migration fixture with every current role and both switches enabled/disabled, then assert up/down safety and rerun.
- **GPT-D-08** (D, Medium; plan 7 M3): The pgTAP suite must explicitly classify the new `roles` catalog as platform-wide (no `organization_id`) and continue to assert that `organization_module_switches` remains RLS-enabled/forced. The exact table-discovery implementation in pgTAP was not fully re-read in this pass.
  - Evidence: `apps/api/tests/db/01_schema.sql`
  - Suggested fix: Update pgTAP expected global table list and add an explicit test that each product module and role key is catalogued.
- **GPT-D-09** (D, Low; plan 7 M3): Keeping one migration directory is sound and preserves Knex's global order. The plan should state that product-owned migrations still run in one global sequence; the product-key filename does not create isolated migration streams or dependency ordering.
  - Evidence: `apps/api/knexfile.js:18-22`; `apps/api/src/db/migrations/20261122000021_products_subscriptions.js`
  - Suggested fix: Keep old migration names immutable; use globally unique chronological names and explicit checks for required product/module catalog rows. Let Knex own `knex_migrations`; do not edit it manually.
- **GPT-D-10** (D, Medium; plan 7 M3): `roles` catalog should likely be platform-wide (no organization_id), but role descriptions/permissions are code-level and versioned. The plan does not specify whether runtime trusts catalog data or manifest code, creating two sources of truth.
  - Evidence: `apps/api/src/modules/staff-access/permissions.js:130-347`; `apps/api/src/modules/staff-access/users.routes.js:17-20`
  - Suggested fix: Store immutable role identity/product ownership in DB but keep permissions declarative in code, with a startup/CI parity check.
- **GPT-D-11** (D, Medium; plan 7 M3): `organization_module_switches` no-row-means-off currently works, but if modules point to `product_modules`, a module can be renamed/deleted or marked planned while tenant switch rows exist; lifecycle behaviour and FK on delete/update need to be decided.
  - Evidence: `apps/api/src/modules/subscriptions/modules.js:22-46`; migration 40
  - Suggested fix: Make catalog codes immutable and use `ON DELETE RESTRICT`; model module status transitions rather than relying only on hardcoded arrays.
- **GPT-D-12** (D, Low; plan 7 M3): A successful `down` for the role migration may be impossible after users receive new roles; current role-expansion migrations already guard rollback when assignments exist. That is an expected operational property, not proof the new migration is bad.
  - Evidence: migrations `20261122000019_team_leader_role_key.js`, `20261122000026_loan_finance.js`, `20261206000036_pharmacy_inventory.js`
  - Suggested fix: Mark migration as forward-only for production and provide a manual precondition check, not a fragile destructive down.
- **GPT-D-13** (D, High; plan 7 M5, 9 decision 3): M5 is not proven to be a no-real-case change. Today `/auth/employee/request-otp` and `/auth/employee/verify-otp` are mounted on the shared `/auth` router before `PRODUCT_MODE` selection and do not check HRS entitlement. Moving them behind HRS ownership changes behaviour for any existing employee record in an organization or API process that does not have HRS enabled; that includes `PRODUCT_MODE=ops` today.
  - Evidence: `apps/api/src/api/v1/index.js:96-115,132-169`; `apps/api/src/modules/authentication/auth.routes.js` employee OTP routes; `apps/api/src/modules/authentication/employee-login.js:26-63`
  - Suggested fix: Inventory existing employee-login tenants and modes before M5; retain the stable public façade and define uniform non-enumerating behaviour for HRS absent, unknown company and unknown mobile. Treat it as an explicit behaviour change, not “no real case today.”
- **GPT-D-14** (D, Medium; plan 7 M6): M6 bundles shell/manifest conversion, route-tree replacement, feature splitting, menu/first-page/dashboard generation, permission harmonization and test-list changes. Three PRs are not a meaningful review boundary if each spans both products and shared navigation. A failure could silently broaden page access or omit a route while the combined build still passes.
  - Evidence: `multi-product-plan.md:256,272-279`; `apps/web/src/app/App.jsx:130-195`; `apps/web/src/mgt/MgtApp.jsx:89-148`; `apps/web/src/ops/OpsApp.jsx:92-170`
  - Suggested fix: Split M6 into (1) exhaustive route/permission inventory with parity tests, (2) shared shell and registry for navigation only, (3) HRS/OPR route migration one product per PR, (4) CI/build/test-list discovery. Keep an explicit permission matrix as the acceptance oracle.
- **GPT-E-01** (E, High; plan 7 M3): The plan does not say how existing module-switch rows are backfilled; any non-empty rows must map to an existing `product_modules` row and retain enabled/reason/admin metadata. Subscription rows are not being redesigned by M3 and need no unrelated backfill.
  - Evidence: `20261207000040_organization_module_switches.js`; `apps/api/src/modules/subscriptions/modules.js:34-42`
  - Suggested fix: Backfill module_id from product_code + module_code and assert no unmatched rows before adding FK; use transactional DDL.
- **GPT-E-02** (E, High; plan 7 M3): DDL locking is not assessed. Adding constraints to `user_role_assignments` can take strong locks; a long-lived query may block deploy or time out. The deployment migrate service gates API startup, so a lock stall becomes downtime.
  - Evidence: `apps/api/src/db/migrations/20261110000001_tenancy_foundation.js`; `deploy/oracle/docker-compose.yml` migrate dependency
  - Suggested fix: Measure lock time on a realistic copy, set lock/statement timeouts, use `NOT VALID`/`VALIDATE CONSTRAINT` where possible.
- **GPT-E-03** (E, Medium; plan 7 M3): The `down` migration design is absent; dropping catalog tables can fail or cascade/erase role metadata if FK order is wrong. Existing role assignments must be checked before dropping `roles`; switch rows before module catalog drop.
  - Evidence: migrations `20261122000019_team_leader_role_key.js`, `20261122000026_loan_finance.js`, `20261206000036_pharmacy_inventory.js`; migration `20261207000040_organization_module_switches.js` down
  - Suggested fix: Add explicit preflight checks and dependency-ordered rollback; never use CASCADE for product catalog teardown.
- **GPT-E-04** (E, Medium; plan 7 M3): Knex migration tracking is unchanged only if M3 is a single atomic migration and no old migration files are renamed/edited. The plan's later product-local migrations remain in the same folder, so migration ordering needs a global sequence to avoid a product migration running before its product/module catalog rows.
  - Evidence: `apps/api/knexfile.js:18-22`; migration 21 seed order
  - Suggested fix: Keep globally unique chronological migrations and explicit dependency checks; add CI migration ordering tests.
- **GPT-E-05** (E, Medium; plan 7 M3): RLS handling is incomplete in wording. `roles` and `product_modules` likely remain global catalogue tables; any new product-owned role tables or switch tables with `organization_id` must have forced RLS and canonical policy.
  - Evidence: `apps/api/tests/db/01_schema.sql:1-73`; migration `20261207000040_organization_module_switches.js`
  - Suggested fix: Explicitly classify every new table as platform-wide or tenant-owned, and test forced RLS/policies.
- **GPT-E-06** (E, Medium; plan 7 M3): Catalog FK doesn't encode product subscription ownership; user role assignment is tenant-scoped but role catalog is global. A role for an unpurchased product can remain valid to the database unless API logic checks entitlement.
  - Evidence: `apps/api/src/modules/staff-access/users.routes.js:17-20,49-63`; `apps/api/src/modules/subscriptions/access.js`
  - Suggested fix: Make role assignment entitlement-aware and reject unavailable product role keys on every write.
- **GPT-F-01** (F, High; plan 6, 7 M2/M4/M5): The most serious security risk is accidental loss of `withProductGate` while routes are moved. If product router is mounted without wrapper, unpurchased/suspended tenants can write to patient/HR routes.
  - Evidence: `apps/api/src/modules/mgt.routes.js:24-45`; `apps/api/src/modules/ops.routes.js:40-70`; `apps/api/src/modules/subscriptions/gate.js:26-63`
  - Suggested fix: Put gate application in the generic product router mount and assert every product route has auth + gate metadata.
- **GPT-F-02** (F, High; plan 6, 7 M4): Root alias mounts can bypass a gate if a new path is mounted directly on root or a product router is mounted before middleware. Express order matters; a later route can still be reached through another mount.
  - Evidence: `apps/api/src/api/v1/index.js:117-169`
  - Suggested fix: Centralize mount wrapping and add a route-inventory assertion that every protected method/path has the expected product gate.
- **GPT-F-03** (F, High; plan 6, 7 M5): Moving employee login to HRS can accidentally route `/auth/employee/verify-otp` through a public shared auth path without entitlement validation, leaving employee account creation accessible when HRS is not subscribed.
  - Evidence: `apps/api/src/modules/authentication/auth.routes.js`; `apps/api/src/modules/authentication/employee-login.js:26-171`
  - Suggested fix: Use stable generic route + HRS-owned handler with fail-closed entitlement; keep non-enumerating response semantics and throttle.
- **GPT-F-04** (F, High; plan 6): Registry callbacks (`authContext`, `usage`, `jobs`) may execute under `withSystem`. A product manifest must not be able to run arbitrary tenant SQL without an explicit `withTenant` context.
  - Evidence: `apps/api/src/core/db.js:25-62`; `apps/api/src/modules/platform/index.js:282-348`
  - Suggested fix: Define separate typed contexts and do not hand raw `db` or system transaction to untrusted product code.
- **GPT-F-05** (F, High; plan 8 ADR 0022): RLS remains app-bypassable via `app.rls_bypass`; this is already recognized but deferred. Restructuring must not add a product-facing path to `withSystem`.
  - Evidence: `apps/api/src/core/db.js:25-62`; `apps/api/src/server.js:55-68`
  - Suggested fix: Add tests that all tenant routes use withTenant and system contexts are restricted to named services. LEGAL: TO VERIFY for the compliance impact.
- **GPT-F-06** (F, Medium; plan 6): `product_modules` and `roles` catalog rows are global; if platform mode or a new API mode changes which routers are mounted, shared endpoints (`/users`, `/branches`, `/auth/me`) may still expose product-specific role and module metadata.
  - Evidence: `apps/api/src/api/v1/index.js:117-130`; `apps/api/src/modules/authentication/auth.routes.js`
  - Suggested fix: Define platform/shared route access separately from product mode and ensure metadata is filtered by purchased products.
- **GPT-F-07** (F, Medium; plan 6, 7 M4): Permission checks currently differ across web shells; centralizing can weaken one surface. The combined app already has an unguarded `attendance/employees/:id` page; don't treat that as a known intended permission baseline. API route may still enforce, but this page can render content/query before refusal.
  - Evidence: `apps/web/src/app/App.jsx:195`; `apps/web/src/mgt/MgtApp.jsx:142-148`; API route `apps/api/src/modules/hr-attendance/routes.js`
  - Suggested fix: Treat combined app as defective until checked. Add backend negative tests plus page-specific direct-navigation tests for all three surfaces.
- **GPT-F-08** (F, Medium; plan 6): Product path lists in `access.js` and `navigation.js` can disagree; a page excluded from menus can still be directly opened if its route lacks product visibility check.
  - Evidence: `apps/web/src/app/access.js:14-51`; `apps/web/src/app/navigation.js:1-210`; `apps/web/src/app/App.jsx:130-195`
  - Suggested fix: Derive both from one manifest and require route wrapper on every product page; direct URL tests required.
- **GPT-F-09** (F, Medium; plan 6): The public WhatsApp webhook uses `withSystem` to map `phone_number_id` to organization before switching into tenant context. Moving this route under product registry must preserve signature verification, raw-body capture, idempotency and system lookup.
  - Evidence: `apps/api/src/modules/whatsapp/routes.js:124-182`; `apps/api/src/app.js:61-68`
  - Suggested fix: Pin exact route and middleware in deployment tests; restrict system lookup to channel resolution only.
- **GPT-F-10** (F, Low; plan 8 ADR 0022): `withSystem` currently checks no caller identity; any module importing it can bypass tenant RLS. A code move alone will not fix this and can make audit/review harder.
  - Evidence: `apps/api/src/core/db.js:25-62`
  - Suggested fix: Keep system context private to infrastructure services and add static import lint rule.
- **GPT-F-11** (F, High; plan 4c R1, 6, 9 decision 12): Product-role permissions can leak through shared endpoints even when the product router is gated. `clinic_manager` includes `users.read`; `/users` is mounted in the shared API bootstrap without the OPR product gate. An HRS-only tenant can assign that role under the current rules and the user can list its staff accounts. Existing assignments left untouched can keep this path after M2 unless effective permissions are filtered too.
  - Evidence: `apps/api/src/modules/staff-access/permissions.js:139-175`; `apps/api/src/modules/staff-access/users.routes.js:78-85`; `apps/api/src/api/v1/index.js:117-130`
  - Suggested fix: Suppress product-role permissions whenever that product is not visible/entitled, including on shared routes; test legacy assignments as well as new assignment attempts.
- **GPT-G-01** (G, High; plan 6, 7, 9): A third product still requires edits outside its folder: root migrations, global registry, database catalog seed/migration, package scripts/CI test lists unless those become auto-discovered, CORS/deploy settings, public surface if needed, and shared route inventory. Current plan partly acknowledges “one registry line” but goal's literal “no edits outside folder” conflicts.
  - Evidence: `apps/api/knexfile.js:18-22`; `.github/workflows/ci.yml` matrix; `apps/api/package.json`; `apps/web/package.json`; `apps/api/src/config/env.js`; `apps/api/src/app.js`; `deploy/oracle/web.Dockerfile`
  - Suggested fix: Define the measurable target more modestly: one registry entry plus product-owned migrations/tests; automate CI and avoid per-product environment variables until needed.
- **GPT-G-02** (G, Medium; plan 6): The manifests collect many dynamic concerns into one place, effectively a plugin framework for two products. This is premature for a small team unless there is a third product date and repeated operational demand.
  - Evidence: Plan §6 manifest fields (`multi-product-plan.md:197-213`)
  - Suggested fix: Start with a minimal manifest: key/code, router, permissions/roles, jobs; add usage/dashboard/web route contributions only when the need lands.
- **GPT-G-03** (G, Medium; plan 8): Deferring separate schemas is reasonable only if SQL boundary tests are reliable. Shared schema with forced RLS is still the right small-team fit, but AST/SQL parsing and FK ownership checks are needed before describing it as the primary isolation boundary.
  - Evidence: `apps/api/tests/db/01_schema.sql:1-73`; `apps/api/src/core/db.js:25-62`
  - Suggested fix: Keep one schema now, add enforceable ownership metadata and migration parser; do not defer all physical schema isolation until “audit requires” if a contractual boundary arrives.
- **GPT-G-04** (G, Medium; plan 8, 9): Deferring the outbox is acceptable for now, but the current jobs use in-process timers and the WhatsApp processor schedules with `setImmediate`; multiple API replicas can run sweeps and jobs in each process. Appendix recognises double execution but understates operational consequences.
  - Evidence: `apps/api/src/core/jobs.js`; `apps/api/src/modules/whatsapp/routes.js:25-120`; `apps/api/src/api/v1/index.js:76-107`
  - Suggested fix: No outbox required for modularization; require single-worker deployment until distributed leasing/queue/idempotency coordination exists.
- **GPT-G-05** (G, High; plan 8 ADR 0019): PITR is labelled “before real data” but is not gated as a launch blocker in this plan. A multi-product migration can affect every tenant simultaneously and needs tested restore recovery.
  - Evidence: `docs/operations/runbook.md`; `.github/workflows/ci.yml` deploy-kit/staging-kit (backup/restore drill)
  - Suggested fix: Make backup restore/PITR recovery a release prerequisite before real patient data. LEGAL: TO VERIFY for retention and breach-response implications.
- **GPT-G-06** (G, Medium; plan 8 ADR 0021): MFA deferral to “before go-live” is too vague because product role assignment and permission refactoring happens before MFA; privileged session assurance should have an owner/date and an enforceable release gate.
  - Evidence: `docs/adr/0008-auth-sessions.md`; `apps/api/src/modules/authentication/auth.service.js:354-449`
  - Suggested fix: Keep separate security track, but add an explicit no-real-data/no-production-go-live gate for privileged MFA. LEGAL: TO VERIFY if a legal mandate is asserted.
- **GPT-G-07** (G, Medium; plan 8 ADR 0015): Global identity deferral is fine for now, but product-specific employee sign-in and per-org role assignments make future one-person-many-org identity harder. Don't bake employee records into the global user identity model.
  - Evidence: `apps/api/src/modules/authentication/employee-login.js:26-171`; migration `20261110000001_tenancy_foundation.js`
  - Suggested fix: Preserve identity/session seams; avoid changing user PK or email uniqueness in this plan.
- **GPT-G-08** (G, Medium; plan 8 ADR 0022): The app-settable RLS bypass is the material security debt; it is not solved by import boundaries or table ownership tests. A product can avoid a cross-import and still call `withSystem` or raw Knex.
  - Evidence: `apps/api/src/core/db.js:25-62`
  - Suggested fix: Introduce a follow-on restricted database role/system capability design; immediately add static checks and code review restrictions around `withSystem`.
- **GPT-G-09** (G, Low; plan 8 ADR 0013): Outbox/event bus, separate per-product DB schemas, and global identity are not prerequisites for this folder refactor. Keeping one deployable monolith is aligned with ADR 0001; defer until a concrete use case.
  - Evidence: `docs/adr/0001-modular-monolith-monorepo.md`; `docs/adr/0005-migrations-only-schema-changes.md`
  - Suggested fix: Postpone.
- **GPT-H-01** (H, High; plan 6): Test 2 (tables) is not enough if it depends on manifests as the source of truth; a product can put an OPR table in shared's allowlist and bypass the boundary. It also misses indirect SQL through repository exports, query-builder aliases, raw SQL strings, CTEs and dynamic identifiers.
  - Evidence: `apps/api/tests/product-boundaries.test.js:1-47`; `apps/api/src/modules/analytics/index.js:30-55`
  - Suggested fix: Extract SQL table read/write dependencies using AST plus SQL parser; compare to independently derived migration ownership and require approved exception records.
- **GPT-H-02** (H, High; plan 6): Test 1 currently proposed import forms need a clear policy for re-exports/barrel files, path aliases, `createRequire`, `import()` expressions and filesystem loading. A product could import shared barrel that re-exports another product.
  - Evidence: `apps/api/tests/product-boundaries.test.js`
  - Suggested fix: Test full resolved module graph; forbid shared barrels that re-export product code and use lint/build resolver parity.
- **GPT-H-03** (H, High; plan 6): Test 4 route uniqueness can be fooled by mount aliases, wildcard routes, method-specific paths, Express order and routers mounted under both prefix and root. Path string equality alone won't detect shadowing or missing middleware.
  - Evidence: `apps/api/src/api/v1/index.js:132-169`; plan §6 (`multi-product-plan.md:223-226`)
  - Suggested fix: Compare runtime route graph including HTTP method, mounted prefix, aliases, middleware chain, product gate and handlers; assert exact expected compatibility paths.
- **GPT-H-04** (H, High; plan 6): No required test asserts tenant isolation and object ownership for every product route after folder moves. Existing pgTAP checks schema-level RLS, not application query correctness or IDOR.
  - Evidence: `apps/api/src/core/db.js:25-62`; plan §6 (`multi-product-plan.md:217-230`)
  - Suggested fix: For each product route, test cross-tenant ID, branch scope and direct-object access with two fake organizations; preserve the RLS test.
- **GPT-H-05** (H, Medium; plan 6): Registry complete test can be fooled by a manifest that points to a stub router/empty tests list or a `products` row marked planned forever. The rule doesn't verify actual mounted routes, module catalog membership, migrations or owner.
  - Evidence: `apps/api/src/db/migrations/20261122000021_products_subscriptions.js`; `apps/api/src/modules/subscriptions/access.js`
  - Suggested fix: Assert manifest routes appear at runtime, every declared table exists/RLS-valid, roles are usable, test files are non-empty and planned status has an expiry/approval.
- **GPT-H-06** (H, High; plan 6): Missing authorization test for direct routes and permission regressions in three web builds. The plan cites existing integration/route authorization, but those tests inspect API route guards, not React page route permissions.
  - Evidence: `apps/web/src/app/App.jsx:130-195`; `apps/web/src/mgt/MgtApp.jsx:89-148`; `apps/web/src/ops/OpsApp.jsx:92-170`; plan §6 (`multi-product-plan.md:215-230`)
  - Suggested fix: Add UI route permission matrix tests for every product page and surface, including direct URL access and modules turned off.
- **GPT-H-07** (H, Medium; plan 6): Table test does not explicitly cover migrations, triggers, functions, views, seeds, scripts, e2e fixture builders, test SQL, docs/OpenAPI or CI scripts; all can introduce cross-product data access.
  - Evidence: `apps/api/src/db/migrations`; `apps/api/scripts`; `e2e/seed.js`; `apps/api/tests/db`
  - Suggested fix: Expand scans to runtime source plus schema objects and data tooling; tag allowed cross-product use with reason/expiry.
- **GPT-H-08** (H, Medium; plan 6): No test covers webhook/public patient entry points and rate-limit isolation. These routes are outside staff auth and can bypass entitlement if product gate is accidentally removed.
  - Evidence: `apps/api/src/modules/whatsapp/routes.js:124-182`; `apps/api/src/modules/patients/portal.routes.js:84-106`; `apps/api/src/modules/patient-accounts/index.js:356-375`
  - Suggested fix: Add public-surface tests with purchased/unpurchased, active/suspended, invalid signature, tenant mismatch, duplicate delivery and rate-limit cases.
- **GPT-H-09** (H, Medium; plan 6): No test prevents new role names/permission strings from colliding across products or role catalogs silently changing permissions of existing users.
  - Evidence: `apps/api/src/modules/staff-access/permissions.js:130-347`; `apps/api/src/modules/authentication/auth.service.js:381-449`
  - Suggested fix: Namespace product role codes and test exact effective permission sets for all role combinations.
- **GPT-H-10** (H, Medium; plan 6): No test covers per-mode job startup, environment/CORS origin validation, patient website build, webhook registration, or a new product's migration dependency order.
  - Evidence: `apps/api/src/api/v1/index.js:76-169`; `apps/api/src/app.js:44-56`; `deploy/oracle/docker-compose.yml`; `e2e/playwright.config.js`
  - Suggested fix: Include architecture conformance tests across build, runtime and deploy modes.

## 5. Review 2: GPT's review of version 4 (2026-12-09)

**Verdict: rework.** Section 14 overstates readiness: product-only processes are not isolated at the
deployment boundary; database, Redis, jobs, storage, web and migrations stay shared; the schema step
is not a simple move. It recommended approving M0–M1 after corrections.

### Checked

#### Claims checked against the code

| Claim                                                              | Verdict                                                                                                                                                                                                                                                                                        | Evidence                                                   |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Caddy sends all `/api/*` to one `api:4000`                         | **Correct**                                                                                                                                                                                                                                                                                    | `deploy/oracle/Caddyfile` `app_common` block               |
| Compose has one `api`, one `db`, one `redis` service and no worker | **Correct**                                                                                                                                                                                                                                                                                    | `deploy/oracle/docker-compose.yml:69,104,118,144,172`      |
| Rate limiter fails open if Redis is down                           | **Correct, but deliberate.** The code comment says login is still protected by the account lockout in the database. Patient OTP also has its own limit in the database (`patient-accounts/index.js:155–165`). This is today's behaviour, not caused by the plan: it goes to the security track | `core/rate-limit.js:32–45`                                 |
| Limiter keys have no product namespace                             | **Partly.** Keys are `rl:<prefix>:<key>`, so each limiter already has its own prefix. Products have no rule for their prefixes                                                                                                                                                                 | `core/rate-limit.js:38`                                    |
| JWT is HS256 with one shared key                                   | **Correct.** GPT2-A-03's "no audience" is **wrong**: tokens carry and check issuer `healthos-api` and audience `healthos`. They have no audience per product, which is fine while all products share one sign-in                                                                               | `authentication/tokens.js:4–5,17–33`                       |
| Every request reloads the user's roles                             | **Correct.** So there is no stale-cache race for R1 (GPT2-F-02's "cached auth context" does not apply)                                                                                                                                                                                         | `authentication/middleware.js:23`                          |
| `PRODUCT_MODE` builds every service and starts every job first     | **Correct.** v4 already had this (J1, P12)                                                                                                                                                                                                                                                     | `api/v1/index.js:57–107`                                   |
| `withSystem` is a bypass the app can switch on (`app.rls_bypass`)  | **Correct.** Already listed as ADR 0022, security track                                                                                                                                                                                                                                        | `core/db.js:56–61`                                         |
| Storage has one adapter and one bucket setting                     | **Correct.** Keys are opaque and contain no personal data, but have no product prefix rule                                                                                                                                                                                                     | `integrations/storage/index.js:13–19`; compose lines 60–66 |
| Patient accounts are platform identity, not OPR tenant data        | **Correct, and v4 was imprecise.** The migration says so in its header. `patient_account_clinics` references `organizations`                                                                                                                                                                   | `20261110000009_patient_accounts.js:1–12,49–51`            |
| Role assignments store only `role_key`                             | **Correct**                                                                                                                                                                                                                                                                                    | `20261110000001_tenancy_foundation.js:70–82`               |
| Audit immutability is a database function plus trigger             | **Correct.** It must be listed before any schema move                                                                                                                                                                                                                                          | `20261110000001_tenancy_foundation.js:120–126`             |
| OpenAPI parity is "only documentation" (GPT2-B-05)                 | **Partly.** `contract.test.js:292–298` already checks that every documented path exists. It does not check the reverse (every route is documented)                                                                                                                                             | `tests/integration/contract.test.js`                       |
| v4's "C1 is the last shared-table link"                            | **GPT is right.** C1 is the last direct HRS↔OPR business link. Product tables also reference the shared tables (`organizations`, `users`, `branches`), and patient accounts do too                                                                                                             | migrations 0001 and 0009                                   |

#### What I did with each point

| Point (GPT IDs)                                                                                                                                        | My verdict                                                                                                                                                                                                                                                                          | Where it goes in v5                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Section 14 overstated: "Ready", "every table has one owner", "C1 the last link", "mechanical" (Q2-02, Q2-08, Q2-12, A-09, A-11, C-04, C-05, Q1 answer) | **Adopt**                                                                                                                                                                                                                                                                           | §14 rewritten with honest statuses. 14a gets a "what stays shared" table |
| DB, Redis, storage, web build, migrations and WhatsApp ingress missing from 14a (Q1-06, Q1-07, Q1-11, Q1-14, Q1-15, A-06, A-07, F-08, Q3-06)           | **Adopt**                                                                                                                                                                                                                                                                           | 14a table "Shared after this plan", with what would separate each later  |
| Shared routes: served by every copy or by a separate tier? (Q1-05, open question 1–2)                                                                  | **Decide.** Every product copy serves the shared routes (same code, same database). A separate shared tier only at step 4                                                                                                                                                           | Decision 25 extended                                                     |
| Caddy route map: root aliases make routing by prefix ambiguous (Q1-04, A-05, C-02)                                                                     | **Adopt (partly).** M8 generates a path-to-product map from the route snapshot and a test checks every method and path against it. The real Caddy file comes when a second copy is needed (operations track)                                                                        | M8, rule 4                                                               |
| WhatsApp ingress routing (Q1-12, A-08, F-10)                                                                                                           | **Adopt.** Decided: the exact webhook path is routed to OPR copies. Tests for invalid signature, unknown channel, duplicate message and tenant mismatch                                                                                                                             | Decision 29, M1a (K2)                                                    |
| Jobs need the worker before a second copy (Q1-13, Q4-02)                                                                                               | **Already in v4** (decision 19). v5 makes it a test: the deployment test fails if the Oracle Compose file defines more than one API copy while there is no worker service                                                                                                           | Decision 19                                                              |
| One migration coordinator, expand/contract, N-1 compatible (Q1-14, Q3-07, E-06)                                                                        | **Adopt** as a rule in ADR 0012. No new tool                                                                                                                                                                                                                                        | Decision 17 extended                                                     |
| JWT key compromise and rotation (Q1-09, F-09, A-02, A-03)                                                                                              | **Already in the security track** (ADR 0016). The "no audience" part is wrong (see table above)                                                                                                                                                                                     | §8, unchanged                                                            |
| Redis fails open on outage (Q1-08, A-01)                                                                                                               | **Partly adopt.** Today's deliberate behaviour; listed for the security track. Rule: new limiters use the prefix `<product>:`                                                                                                                                                       | §8, rule 4                                                               |
| Schema step needs a design for database roles, grants, RLS, functions, triggers and `search_path` (Q2-03, Q2-07, C-04)                                 | **Adopt.** Step 3 now needs its own ADR. M1a also produces an inventory of functions, triggers and policies, generated from the database, so it can't go stale                                                                                                                      | §14b; M1a                                                                |
| Patient accounts are platform identity (Q2-05, A-10, Q3-04, F-07)                                                                                      | **Adopt.** Their tables are now classed shared identity. The sign-in flow code stays in OPR                                                                                                                                                                                         | Decision 21 rewritten                                                    |
| Products reach `withSystem` through shared code (Q2-06, Q3-02, F-04)                                                                                   | **Adopt, with my own finding** (7 product modules call it today). Named system lookups in `shared/`                                                                                                                                                                                 | Rule 1; decision 24                                                      |
| Decide the event and audit envelope now (Q3-03, Q2-09, Q2-11)                                                                                          | **Partly adopt.** The envelope is written into ADR 0012 as a decision (event ID, product, organization, version, time). No outbox is built                                                                                                                                          | Decision 30                                                              |
| Role assignments should carry `product_id` (Q3-01, D-04, E-01, F-11)                                                                                   | **Reject.** A role's product is fixed in `roles.product_id`, and the assignment references the role by a foreign key. A copied `product_id` column could disagree with the role, and gives no extra safety. Entitlement is checked on assignment and on every request (decision 12) | Decision 15 explains why                                                 |
| `roles` seed must match code exactly (E-02)                                                                                                            | **Adopt.** The seed is generated from `permissions.js`; a test compares the catalog and code role by role                                                                                                                                                                           | M3a                                                                      |
| M3a `down` after new roles are used (E-03, D-12)                                                                                                       | **Adopt.** M3a is declared forward-only once a role outside the 15 is assigned. The `down` keeps refusing                                                                                                                                                                           | M3a                                                                      |
| M3b exact key, data checks first, `switchable` lifecycle (D-05, E-04, E-05)                                                                            | **Adopt.** `UNIQUE (product_id, code)` on `product_modules`; checks for orphan and duplicate rows abort before any change; `switchable` can't be turned off while a switch row is on                                                                                                | M3b                                                                      |
| Lock impact of `NOT VALID` / `VALIDATE` (D-06)                                                                                                         | **Partly.** Row counts and the measured validate time from the staging rehearsal go in the PR. Table sizes are small, so no index plan is needed                                                                                                                                    | M3a/M3b                                                                  |
| Fail closed: missing catalog row vs database error (F-01)                                                                                              | **Adopt.** Missing product row: 503 `PRODUCT_NOT_CONFIGURED` plus an error log. A database error is thrown as today (500). Neither allows the request. Replaces v4's "404"                                                                                                          | Decision 13                                                              |
| One gate wrapper is wrong for public and webhook routes (D-02, F-03, C-01)                                                                             | **Adopt.** Each route belongs to one of four classes: staff, patient public, signed webhook, platform. The registry applies the right check to each class, and the route snapshot records the class                                                                                 | Decision 22; M2a                                                         |
| One function computes effective permissions (F-02)                                                                                                     | **Adopt.** One function, with tests for mixed shared and product roles, branch scope, cancel and re-subscribe                                                                                                                                                                       | M2b                                                                      |
| Usage and dashboard hooks need time limits (D-03)                                                                                                      | **Adopt.** A time limit per hook (proposed: 2 seconds, adjustable); a hook that fails or times out returns `unavailable` for its section only                                                                                                                                       | M2c                                                                      |
| M4: import side effects (D-07)                                                                                                                         | **Adopt.** A boot test: importing any module starts nothing (no timers, no database calls), plus a startup smoke test per mode                                                                                                                                                      | M4                                                                       |
| M5: inventory before the behaviour change (D-08)                                                                                                       | **Adopt.** Before M5 merges: count, from audit logs, employee OTP sign-ins in the last 90 days for organizations without HRS (staging and production). If any exist, you decide first                                                                                               | M5                                                                       |
| M6a: action buttons and secondary calls (D-09)                                                                                                         | **Adopt.** The table records page view permission plus the permission of each action                                                                                                                                                                                                | M6a                                                                      |
| M6 still too large (D-10)                                                                                                                              | **Adopt.** Shell split from routes, and old route trees removed in their own PR: M6a–M6f                                                                                                                                                                                            | §7                                                                       |
| Proof product must not reach production (D-11)                                                                                                         | **Adopt.** Test-only folder, test-only migration directory, and a test that the production registry and catalog don't contain it                                                                                                                                                    | M8                                                                       |
| Tests for moved high-risk routes (F-05, H-04, B-03)                                                                                                    | **Adopt (partly).** A fixed list of 12 high-risk routes gets cross-organization and cross-branch tests in M1a, before anything moves. Not every route                                                                                                                               | M1a                                                                      |
| Seeds and e2e builders excluded from the table scan (H-07, B-04)                                                                                       | **Adopt.** They are scanned too; the few that set up several products on purpose are listed as named exceptions                                                                                                                                                                     | Rule 2                                                                   |
| Every app route must be in OpenAPI (B-05, B-13, open question 14)                                                                                      | **Partly.** A ratchet test: the list of undocumented routes can only shrink, and every new product route must be documented. Writing up the existing undocumented routes stays outside this plan                                                                                    | Rule 4                                                                   |
| Snapshots can freeze existing holes (D-01)                                                                                                             | **Adopt.** Snapshot changes need a reviewed diff; snapshots prove "unchanged", not "correct"                                                                                                                                                                                        | §7 note                                                                  |
| Go-live gates need pass criteria (F-06, open question 15)                                                                                              | **Owner decides the numbers.** RTO/RPO are your business targets; I don't invent them. v5 requires a written restore drill with timings before go-live                                                                                                                              | Decision 20; question for you                                            |
| Storage prefix and keys (Q3-05, Q2-14)                                                                                                                 | **Adopt the cheap part.** New products' objects start with `<product>/<organization id>/`. Separate buckets and keys come at step 4                                                                                                                                                 | Decision 31                                                              |
| Section 13 "adopted" means plan text, not code (B-01)                                                                                                  | **Adopt.** One sentence added                                                                                                                                                                                                                                                       | §13                                                                      |
| Crosswalk for "already in version 2" IDs (B-06)                                                                                                        | **Reject.** Those points were closed in version 3; listing them clause by clause again adds pages, not safety                                                                                                                                                                       | none                                                                     |
| Distributed worker platform, plugin framework, shared auth service (Q4)                                                                                | **Agree.** None of these is in the plan                                                                                                                                                                                                                                             | none                                                                     |
| Full Compose/Caddy topology in M8 (C-01, C-03, open question 13)                                                                                       | **Reject for now.** That topology doesn't exist yet, so testing it would test made-up configuration. M8 runs real separate processes in each mode plus the route-map test. The real topology is tested when the operations track builds it                                          | Decision 25                                                              |

### Findings (91)

- **GPT2-Q1-01** (Q1, High; plan 14a): Caddy currently proxies every `/api/*` request to one `api:4000`; no product-specific upstream exists.
  - Evidence: `deploy/oracle/Caddyfile:24-38`
  - Suggested fix: Add an explicit ingress-routing design and deployment test before claiming process scaling is ready.
- **GPT2-Q1-02** (Q1, High; plan 14a): Compose defines one API service, one Postgres and one Redis; no product-mode replicas or worker service are defined.
  - Evidence: `deploy/oracle/docker-compose.yml:68-170`
  - Suggested fix: Specify service topology, replica counts, health checks, dependencies, resource limits and rollout/rollback.
- **GPT2-Q1-03** (Q1, High; plan 14a, decision 25): `PRODUCT_MODE` currently selects product routers only after shared services and all four jobs are initialized.
  - Evidence: `apps/api/src/api/v1/index.js:57-107,108-127,129-169`
  - Suggested fix: Make service factories/jobs lazy and process-mode scoped; test no non-selected product code/service/job is constructed.
- **GPT2-Q1-04** (Q1, High; plan 14a): HRS/OPR root aliases prevent simple prefix routing. A route snapshot is not itself a deployable Caddy route map.
  - Evidence: `apps/api/src/api/v1/index.js:132-169`; `deploy/oracle/Caddyfile:24-38`
  - Suggested fix: Produce a generated, reviewed route-to-upstream map; reserve shared paths and test every method/path against the intended upstream.
- **GPT2-Q1-05** (Q1, High; plan 14a, 14b step 2): Shared routes are mounted in every process and still require common auth/DB/config. The plan does not define whether they are duplicated, centralized or proxied.
  - Evidence: `apps/api/src/api/v1/index.js:110-127`
  - Suggested fix: Define shared-route ownership and availability when one product process is down; avoid silent dependence on every product copy.
- **GPT2-Q1-06** (Q1, High; plan 14a): PostgreSQL remains one database and one API connection role; product replicas share locks, connections, I/O, vacuum, indexes and failure domain.
  - Evidence: `apps/api/src/core/db.js:14-23`; `apps/api/knexfile.js:14-22`; Compose `deploy/oracle/docker-compose.yml:68-111`
  - Suggested fix: Describe this honestly as independent API compute only; add per-product connection budgets and DB load isolation before scaling.
- **GPT2-Q1-07** (Q1, High; plan 14a): Redis-backed request counters are shared; the plan claims shared rate limits but does not define product namespaces or noisy-neighbour controls.
  - Evidence: `apps/api/src/server.js:35-45`; `apps/api/src/core/rate-limit.js:20-27`
  - Suggested fix: Namespace keys by product/tenant/route and define quotas, Redis capacity and outage policy.
- **GPT2-Q1-08** (Q1, High; plan 14a): Rate limiting fails open if Redis is unavailable. A Redis outage can remove the limiter for all copies at once.
  - Evidence: `apps/api/src/core/rate-limit.js:30-46`
  - Suggested fix: Decide whether auth/OTP/webhook limiters fail closed or use a bounded local fallback; test Redis outage behaviour.
- **GPT2-Q1-09** (Q1, High; plan 14a): JWTs use shared HS256 `APP_SECRET_KEY`; “every copy can check” assumes identical key/config, but compromise/rotation affects every product and tokens have no product audience.
  - Evidence: `apps/api/src/modules/authentication/tokens.js:8-39`
  - Suggested fix: Define shared issuer/audience/key rotation now; use `kid`/asymmetric verification or a token service before separate trust domains.
- **GPT2-Q1-10** (Q1, High; plan 14a): Auth sessions and users are in the shared database, and every authenticated request reloads user/role context.
  - Evidence: migration `20261110000001_tenancy_foundation.js`; `apps/api/src/modules/authentication/middleware.js:8-27`
  - Suggested fix: Explicitly call identity/session DB a shared dependency; define auth availability, cache invalidation and product-aware role semantics.
- **GPT2-Q1-11** (Q1, Medium; plan 14a): Storage is a shared S3 adapter/configuration; product separation, quotas, keys and lifecycle are not defined.
  - Evidence: `apps/api/src/integrations/storage/index.js:56-112,128-150`; `deploy/oracle/docker-compose.yml:1-60`
  - Suggested fix: Define product/tenant key prefixes, bucket or access-point policy, encryption-key ownership, retention and restore procedures.
- **GPT2-Q1-12** (Q1, High; plan 14a): WhatsApp ingress is a single public callback that uses a system-context lookup to find the owning organization; separate OPR routing is not designed.
  - Evidence: `apps/api/src/modules/whatsapp/routes.js:120-182`; `deploy/oracle/Caddyfile:24-38`
  - Suggested fix: Keep a stable shared ingress/adapter or route the exact callback to OPR; preserve raw-body signature, dedupe and tenant lookup tests.
- **GPT2-Q1-13** (Q1, High; plan 14a): Job worker is deferred, but M8/decision 25 and process scaling depend on jobs not running in every API replica.
  - Evidence: `apps/api/src/api/v1/index.js:76-107`; plan §9 decision 19 and §14a
  - Suggested fix: Make worker deployment a prerequisite for multiple replicas; specify leases, retries, idempotency, concurrency and per-product queues.
- **GPT2-Q1-14** (Q1, High; plan 14a): One global migration directory means all product releases still share a schema deployment and lock/failure domain.
  - Evidence: `apps/api/knexfile.js:14-22`
  - Suggested fix: Define one migration coordinator, backward-compatible expand/contract policy and release compatibility windows.
- **GPT2-Q1-15** (Q1, Medium; plan 14a): Static staff/patient assets are served by one web service; API-only scaling does not independently scale/release product frontends.
  - Evidence: `deploy/oracle/Caddyfile:24-38`; `deploy/oracle/docker-compose.yml:145-190`
  - Suggested fix: State whether web isolation is out of scope; add product-specific asset routing/versioning only when independently deployed.
- **GPT2-Q2-01** (Q2, High; plan 14b step 1): Import/table tests are not a security boundary while products share the same DB role; raw SQL parsing and code review cannot prevent a runtime bug from querying another product table.
  - Evidence: `apps/api/src/core/db.js:14-23,25-62`; plan §14b lines 527-532
  - Suggested fix: Label step 1 “code ownership isolation”, not data isolation; require DB roles/grants for contractual separation.
- **GPT2-Q2-02** (Q2, High; plan 14b step 2): “Ready: a deployment setting plus worker” omits routing, shared routes, DB pool budgets, Redis, token compatibility, storage, observability and deployment health/rollback.
  - Evidence: `deploy/oracle/Caddyfile:24-38`; `deploy/oracle/docker-compose.yml:68-190`; `apps/api/src/api/v1/index.js:110-169`
  - Suggested fix: Rename status to “requires process/deployment design”; list all prerequisites and a tested topology.
- **GPT2-Q2-03** (Q2, High; plan 14b step 3): `ALTER TABLE SET SCHEMA` does not isolate data unless schema privileges, default privileges, role ownership, search paths, RLS policies and application connections are redesigned.
  - Evidence: `apps/api/src/core/db.js:25-62`; migration `20261110000001_tenancy_foundation.js`
  - Suggested fix: Add schema-per-product ADR covering DB roles, grants, RLS, schema-qualified SQL, functions/triggers, migration ownership and connection pools.
- **GPT2-Q2-04** (Q2, High; plan 14b step 3): Shared identity tables are not product-owned and cannot simply be assigned to one product schema without deciding cross-product user membership and auth semantics.
  - Evidence: migration `20261110000001_tenancy_foundation.js`
  - Suggested fix: Explicitly define platform/shared schema and the product-to-platform FK/API contract.
- **GPT2-Q2-05** (Q2, High; plan 14b step 3): Patient-account membership references shared organizations and intentionally spans hospitals; the plan's “OPR-owned, cross-tenant” label is ambiguous for a schema move.
  - Evidence: migration `20261110000009_patient_accounts.js:1-12,49-55`; plan decision 21
  - Suggested fix: Keep patient identity/membership in a platform schema/service; keep clinical records in OPR; document cross-DB membership resolution.
- **GPT2-Q2-06** (Q2, High; plan 14b step 3): RLS depends on app-settable `app.rls_bypass`; forbidding product imports of `withSystem` does not stop shared code or compromised code using the bypass.
  - Evidence: `apps/api/src/core/db.js:25-62`; migration `20261110000001_tenancy_foundation.js`
  - Suggested fix: Treat ADR 0022 as a prerequisite for contractual product isolation; separate system DB role/capability and audit all bypass call sites.
- **GPT2-Q2-07** (Q2, High; plan 14b step 3): Trigger/function ownership and search-path dependencies are absent from the separation inventory. The tenancy migration creates an audit immutability function/trigger; other migrations may add more.
  - Evidence: migration `20261110000001_tenancy_foundation.js`
  - Suggested fix: Inventory all functions, triggers, views, policies and grants with their table dependencies before schema moves.
- **GPT2-Q2-08** (Q2, High; plan 14b step 4): “C1 is the last shared-table link” is too broad: shared users, organizations, branches, sessions, audit, subscriptions, agreements and patient membership remain by design.
  - Evidence: migration `20261110000001_tenancy_foundation.js`; migration `20261110000009_patient_accounts.js`; `apps/api/src/modules/platform/index.js:282-326`
  - Suggested fix: Reword as “last direct HRS↔OPR business-table FK”; separately enumerate all product↔platform references and their future API/event replacements.
- **GPT2-Q2-09** (Q2, High; plan 14b step 4): Cross-database split removes joins and transactions; no event/API consistency model, outbox, idempotency, retry/DLQ or reconciliation is specified.
  - Evidence: `apps/api/src/modules/platform/index.js:282-326`; plan §8 ADR 0013
  - Suggested fix: Define event envelope and outbox contract before the first DB split; add reconciliation and partial-outage behaviour.
- **GPT2-Q2-10** (Q2, Medium; plan 14b step 4): Platform `usage()` currently receives a transaction and returns counts, but cannot query another database through that transaction after separation.
  - Evidence: `apps/api/src/modules/platform/index.js:282-326`; plan §6 `usage(trx, orgIds)`
  - Suggested fix: Define remote aggregate API or asynchronously materialized metrics with freshness, timeout and partial-result semantics.
- **GPT2-Q2-11** (Q2, High; plan 14b steps 4–5): Shared audit log is not yet a portable cross-database contract; snapshotting action strings does not define actor identity, product, tenant, retention, ordering or export.
  - Evidence: migration `20261110000001_tenancy_foundation.js`; `apps/api/src/modules/platform/index.js:315-350`; plan §4d K3
  - Suggested fix: Define audit event schema and ownership, including cross-product actor IDs and retention/export policy.
- **GPT2-Q2-12** (Q2, Medium; plan 14b step 5): “Mechanical” repository extraction ignores shared-core versioning, API/event contracts, CI, migration ownership, coordinated releases and on-call boundaries.
  - Evidence: `apps/api/knexfile.js:14-22`; `deploy/oracle/docker-compose.yml:68-190`
  - Suggested fix: Replace “mechanical” with a separate architecture/operating-model project and compatibility plan.
- **GPT2-Q2-13** (Q2, Medium; plan 14b all): “One sign-in, one organization, one subscription view” is a product decision that creates a permanently shared control plane; no availability/failure boundary is stated.
  - Evidence: migration `20261110000001_tenancy_foundation.js`; `apps/api/src/modules/subscriptions/access.js:50-77`
  - Suggested fix: Explicitly accept a shared control plane and define its SLO, fail-closed policy, recovery and API contract.
- **GPT2-Q2-14** (Q2, Medium; plan 6, 14b): Shared storage credentials and one storage adapter are not included in the separation ladder.
  - Evidence: `apps/api/src/integrations/storage/index.js:56-112,128-150`
  - Suggested fix: Add storage as a separation dimension or explicitly keep it platform-shared with product-scoped IAM and encryption boundaries.
- **GPT2-Q3-01** (Q3, High; plan 7, 9.15, 14b): Role assignments remain keyed by role string and the shared roles table is only globally unique; product identity is not explicit in each assignment.
  - Evidence: migration `20261110000001_tenancy_foundation.js`; plan §7 M3a and §9 decision 15
  - Suggested fix: Decide and document whether assignments are product-scoped; prefer explicit `product_id`/scope and a composite FK if multi-product roles are not all global.
- **GPT2-Q3-02** (Q3, High; plan 8, 9.24): `withSystem` is an application-settable RLS bypass; banning product imports is only a code convention and does not establish a DB security boundary.
  - Evidence: `apps/api/src/core/db.js:25-62`; migration `20261110000001_tenancy_foundation.js`
  - Suggested fix: Design a non-app-settable or separately privileged system access path now; inventory and minimize privileged operations.
- **GPT2-Q3-03** (Q3, High; plan 14b step 4): The plan defers event contracts until a future DB split, making that split much more expensive.
  - Evidence: Plan §8 ADR 0013; §14b lines 517-519
  - Suggested fix: Define event IDs, tenant/product IDs, schema versioning, idempotency and outbox semantics now; defer broker deployment.
- **GPT2-Q3-04** (Q3, Medium; plan 9.21, 14b): Cross-tenant patient identity is retained, but no explicit future migration contract maps patient account, hospital membership and patient records across database boundaries.
  - Evidence: migration `20261110000009_patient_accounts.js:1-12,49-55`
  - Suggested fix: Define platform patient identity/membership API and OPR-local patient identifiers now. **LEGAL: TO VERIFY** for any contractual/regulatory segregation requirements.
- **GPT2-Q3-05** (Q3, Medium; plan 14a, 14b): No product-level storage namespace, encryption-key or retention model is defined.
  - Evidence: `apps/api/src/integrations/storage/index.js:56-112`
  - Suggested fix: Define stable opaque object-key scheme and per-product credentials/key policy before storing more product data.
- **GPT2-Q3-06** (Q3, Medium; plan 14a): No per-product SLO, quota, resource budget, DB connection cap or noisy-neighbour policy accompanies the scaling claim.
  - Evidence: `deploy/oracle/docker-compose.yml:68-170`; `apps/api/src/core/db.js:14-23`
  - Suggested fix: Add capacity/operability acceptance criteria; distinguish API CPU scaling from shared DB/Redis/storage capacity.
- **GPT2-Q3-07** (Q3, Medium; plan 7, 14b): Migration compatibility is global, but the plan does not specify N/N-1 API compatibility, expand-contract rules or which process may execute migrations.
  - Evidence: `apps/api/knexfile.js:14-22`; Compose migrate service `deploy/oracle/docker-compose.yml:112-145`
  - Suggested fix: Define migration coordinator, lock strategy, backward compatibility and rollback boundaries.
- **GPT2-Q4-01** (Q4, Low; plan 6, M8): The manifest already contains several function/component extension points; expanding it into a general framework would be premature.
  - Evidence: Plan §6 manifest table
  - Suggested fix: Keep fixed interfaces and declarative metadata; no dynamic plugin discovery or arbitrary runtime callbacks.
- **GPT2-Q4-02** (Q4, Medium; plan 8, 9.19, 14a): A distributed job platform is deferred, which is acceptable, but multiple API copies must remain prohibited until the worker is deployed and proven.
  - Evidence: `apps/api/src/api/v1/index.js:76-107`; plan §9 decision 19
  - Suggested fix: Keep one API copy as a hard operational guard until worker leases/idempotency and duplicate-run tests exist.
- **GPT2-Q4-03** (Q4, Low; plan 1, 6): New public website support is correctly excluded; do not add unused manifest surface abstraction now.
  - Evidence: Plan §1 and §9 decision 21
  - Suggested fix: Keep public surfaces out of scope; document the extension point only.
- **GPT2-Q4-04** (Q4, Medium; plan 7 M8): The proof product can become overbuilt if it simulates a full production deployment without proving real boundaries.
  - Evidence: Plan §7 M8
  - Suggested fix: Keep it minimal but exercise actual mode boot, route gates, services/jobs, shared routes, and process routing.
- **GPT2-A-01** (A, Medium; plan 14a): The Redis statement is only partly true: request rate-limit counters use Redis in the production server, but the limiter fails open on Redis errors and the plan does not establish isolation by product.
  - Evidence: `apps/api/src/server.js:35-45`; `apps/api/src/core/rate-limit.js:20-46`
  - Suggested fix: Change verdict to “Redis-backed shared counters; fail-open on outage; product isolation unproven.”
- **GPT2-A-02** (A, High; plan 14a): “Sessions live in the database” is confirmed for staff `auth_sessions`, but token verification depends on the same shared HS256 secret, not merely the presence of a session row.
  - Evidence: migration `20261110000001_tenancy_foundation.js`; `apps/api/src/modules/authentication/tokens.js:8-39`
  - Suggested fix: State all prerequisites: shared session DB, identical issuer/audience/secret and current user/session lookup.
- **GPT2-A-03** (A, High; plan 14a): “Tokens can be checked by every copy” is conditional; each copy must share the same `APP_SECRET_KEY`, issuer, audience, algorithm and compatible clock/configuration.
  - Evidence: `apps/api/src/modules/authentication/tokens.js:8-39`
  - Suggested fix: Add a multi-copy token compatibility test and a key-rotation plan.
- **GPT2-A-04** (A, High; plan 14a): `PRODUCT_MODE` is a fixed enum, but it does not mount only one product's services/jobs today; shared bootstrap work occurs first.
  - Evidence: `apps/api/src/api/v1/index.js:57-107,129-169`; config `apps/api/src/config/env.js:38`
  - Suggested fix: Mark current claim “partly true”; M2a must prove no non-mode service/job initialization.
- **GPT2-A-05** (A, Medium; plan 14a): Caddy can route by path, but current Caddyfile routes all `/api/*` to one upstream; HRS/OPR root aliases require a precise path inventory.
  - Evidence: `deploy/oracle/Caddyfile:24-38`; `apps/api/src/api/v1/index.js:132-169`
  - Suggested fix: Add exact Caddy matchers and route snapshot-to-config generation/test.
- **GPT2-A-06** (A, High; plan 14a): The section omits shared PostgreSQL connection pool, migrations and database resource contention; separate processes still share one DB.
  - Evidence: `apps/api/src/core/db.js:14-23`; `apps/api/knexfile.js:14-22`
  - Suggested fix: Add DB as a shared scaling bottleneck and state per-product pool/connection limits.
- **GPT2-A-07** (A, Medium; plan 14a): The section omits storage and static web delivery, both currently shared deployment dependencies.
  - Evidence: `apps/api/src/integrations/storage/index.js:56-112`; `deploy/oracle/Caddyfile:24-38`; Compose `deploy/oracle/docker-compose.yml:145-190`
  - Suggested fix: Add storage and web delivery to the scale matrix, or explicitly mark them shared/out of scope.
- **GPT2-A-08** (A, High; plan 14a): WhatsApp webhook has system-context tenant resolution and a fixed public callback URL; no product-upstream forwarding design exists.
  - Evidence: `apps/api/src/modules/whatsapp/routes.js:120-182`; `deploy/oracle/Caddyfile:24-38`
  - Suggested fix: Define a single stable ingress and product-owned processor routing.
- **GPT2-A-09** (A, High; plan 14b): “C1 is the last shared-table link” conflates HRS↔OPR business coupling with platform↔product FKs.
  - Evidence: migration `20261110000001_tenancy_foundation.js`; migration `20261110000009_patient_accounts.js`
  - Suggested fix: Distinguish business cross-product FK from shared-platform references; enumerate both.
- **GPT2-A-10** (A, High; plan 14b): Patient-account tables are OPR-owned but intentionally cross-tenant; they cannot be treated as ordinary OPR schema tables without a cross-database membership design.
  - Evidence: migration `20261110000009_patient_accounts.js:1-12,49-55`
  - Suggested fix: Keep identity/membership in shared platform boundary; OPR owns clinical records.
- **GPT2-A-11** (A, High; plan 14b): A schema move alone does not prevent access through shared DB credentials.
  - Evidence: `apps/api/src/core/db.js:14-23`; plan §14b lines 517-518
  - Suggested fix: Require distinct DB roles/grants and verify actual denied queries, not just schema placement.
- **GPT2-B-01** (B, High; plan 13): “Adopted” means included in the plan, not implemented. None of the v4 changes exist in the pinned repository commit.
  - Evidence: Plan §13 lines 437-444; repository commit `a9d2b46`
  - Suggested fix: State the distinction explicitly in the section 13 follow-up table; do not imply the code has changed.
- **GPT2-B-02** (B, Medium; plan 13): Several adopted claims are stated as complete although the design only adds a test intention, not the test oracle, fixture matrix or failure semantics.
  - Evidence: Plan §6 rules 1–6; §7 M1a/M8
  - Suggested fix: For each test, specify fixtures, expected denial, runtime setup, CI job and what a passing test proves/does not prove.
- **GPT2-B-03** (B, High; plan 13, 14b): Partly adopting H-04 by relying on existing tenant-isolation tests does not prove every moved route's cross-tenant object/branch authorization or future product schema boundary.
  - Evidence: `apps/api/src/core/db.js:25-62`; plan §13 line 442
  - Suggested fix: Add representative negative authorization tests for moved/high-risk routes; distinguish regression coverage from exhaustive assurance.
- **GPT2-B-04** (B, Medium; plan 13): Excluding seeds and e2e builders from the ownership scan leaves a route for fixtures/scripts to encode wrong ownership or grant broad access.
  - Evidence: Plan §13 line 442
  - Suggested fix: Exclude only generated sample data, not test helpers that issue SQL; scan scripts/fixtures for table access or document narrow exceptions.
- **GPT2-B-05** (B, Medium; plan 13): Deferring OpenAPI parity as “documentation” risks route/schema drift after moving APIs and changing product gates.
  - Evidence: Plan §13 line 442
  - Suggested fix: Add OpenAPI path ownership/snapshot to CI now; full prose docs may remain separate.
- **GPT2-B-06** (B, Medium; plan 13): “Already in version 2” is not a verification result for v4; those points need explicit closure status or evidence in v4.
  - Evidence: Plan §13 line 443
  - Suggested fix: List the point, the v4 clause that closes it, and whether closure is code-verified, design-only or still open.
- **GPT2-B-07** (B, Medium; plan 13): The “Not correct” C1 claim is accepted on the basis of a reported scan, but I did not independently reproduce the full migration `REFERENCES` census in this review.
  - Evidence: Plan §13 line 444
  - Suggested fix: Mark the exhaustive FK count UNVERIFIED until a reproducible script/report is committed; the doctors→departments FK itself is confirmed.
- **GPT2-C-01** (C, High; plan 14a, M8): Decision 25's stated test can prove a product router starts alone, but not that ingress, shared routes, DB, Redis, storage, jobs and public callbacks work in production.
  - Evidence: Plan §9 decision 25, §7 M8; `deploy/oracle/Caddyfile:24-38`; `deploy/oracle/docker-compose.yml:68-190`
  - Suggested fix: Define a test matrix with real process modes and a Caddy/Compose topology; test each product unavailable/available and shared auth.
- **GPT2-C-02** (C, High; plan 14a, M8): Side-by-side copies behind the same entry point can pass while a route is dispatched to the wrong product or a root alias is shadowed.
  - Evidence: Plan §7 M8; `apps/api/src/api/v1/index.js:132-169`; `deploy/oracle/Caddyfile:24-38`
  - Suggested fix: Assert route-to-upstream mapping for every HTTP method/path, including root aliases, webhooks and shared paths.
- **GPT2-C-03** (C, High; plan 14a, M8): Tests do not prove shared DB contention, Redis outage/noisy-neighbour, storage authorization, job duplication, migration compatibility or token-key rotation.
  - Evidence: `apps/api/src/core/rate-limit.js:30-46`; `apps/api/src/modules/authentication/tokens.js:8-39`; `apps/api/src/api/v1/index.js:76-107`
  - Suggested fix: Add failure/chaos and operational tests; keep one API replica until worker and resource isolation are deployed.
- **GPT2-C-04** (C, High; plan 14b step 3): “Every table has exactly one owner” is not sufficient to move schemas: ownership must include FK targets, shared identity references, triggers, policies and database roles.
  - Evidence: migration `20261110000001_tenancy_foundation.js`; migration `20261110000009_patient_accounts.js`; `apps/api/src/core/db.js:25-62`
  - Suggested fix: Build a schema-object dependency graph and explicit shared-schema design before claiming step 3 is possible.
- **GPT2-C-05** (C, High; plan 14b step 4): DB split claim that C1 becomes an API call/copied reference omits all shared platform relationships and cross-product reporting.
  - Evidence: `apps/api/src/modules/platform/index.js:282-326`; migrations `20261110000001_tenancy_foundation.js`, `20261110000009_patient_accounts.js`
  - Suggested fix: Inventory all cross-database reads/writes and define API/event contracts for each.
- **GPT2-D-01** (D, Medium; plan 7 M1a): Route/audit/role snapshots need a baseline approval and intentional-update process; snapshots alone can freeze existing vulnerabilities.
  - Evidence: Plan §7 M1a; existing route inventory `apps/api/tests/integration/route-inventory.js`
  - Suggested fix: Require human-reviewed diffs and security assertions; never treat “snapshot unchanged” as proof of authorization correctness.
- **GPT2-D-02** (D, High; plan 7 M2a): M2a centralizes route gating, but shared routes are not product-gated and product routes include public/webhook paths with different auth models.
  - Evidence: `apps/api/src/api/v1/index.js:110-169`; `apps/api/src/modules/whatsapp/routes.js:120-182`
  - Suggested fix: Define gate wrappers by route class: authenticated tenant, public patient, signed webhook, platform/system; assert each class.
- **GPT2-D-03** (D, Medium; plan 7 M2c): Per-product `usage` and dashboard hooks can create synchronous fan-out on platform/owner requests; “sections fail independently” does not set timeout or query budget.
  - Evidence: `apps/api/src/modules/platform/index.js:282-326`; plan §7 M2c
  - Suggested fix: Set per-hook timeout, row limits, query budget, partial response schema and circuit-breaker behaviour.
- **GPT2-D-04** (D, High; plan 7 M3a/M3b): The role catalog uses `product_id` nullable for shared roles, but user assignments still need a product relationship or an explicit global-role rule.
  - Evidence: Plan §7 M3a; migration `20261110000001_tenancy_foundation.js`
  - Suggested fix: Add product identity to assignments or prove global role-code uniqueness and product ownership constraints at DB level.
- **GPT2-D-05** (D, Medium; plan 7 M3b): Composite FK `(product_id,module_code)` requires a matching unique constraint on `product_modules`; the plan does not state the exact referenced key or how null/shared modules behave.
  - Evidence: Plan §7 M3b; migration `20261207000040_organization_module_switches.js`
  - Suggested fix: Specify referenced unique key, nullability, delete/update actions, switchable validation and backfill conflict checks.
- **GPT2-D-06** (D, Medium; plan 7 M3a/M3b): `NOT VALID` then `VALIDATE CONSTRAINT` reduces initial validation blocking but does not guarantee zero lock impact; timeouts and staging rehearsal do not establish production lock budget.
  - Evidence: Plan §7 M3a/M3b
  - Suggested fix: Add table size, index strategy, lock mode/duration rehearsal, monitoring and abort/rollback runbook.
- **GPT2-D-07** (D, High; plan 7 M4): “Only renames and import lines” is not enough for runtime compatibility if import side effects, initialization order or module paths change.
  - Evidence: `apps/api/src/api/v1/index.js:57-107`; plan §7 M4
  - Suggested fix: Require import/boot snapshots, startup smoke tests, route/audit snapshots and no side effects on import.
- **GPT2-D-08** (D, High; plan 7 M5): Employee OTP is a real behaviour change: staff of HRS-cancelled organizations and OPR-only processes can no longer request a code. The plan now says so, but “empty app today” is not evidence no operational workflow depends on it.
  - Evidence: Plan §9 decision 3; `apps/api/src/api/v1/index.js:108-120`; `apps/api/src/modules/whatsapp/routes.js:188-218`
  - Suggested fix: Inventory tenants, mobile clients, external integrations and support procedures; stage with telemetry and rollback.
- **GPT2-D-09** (D, High; plan 7 M6a): Permission table derived from “main API call” may miss secondary API calls, data loaders, nested routes and action buttons.
  - Evidence: Plan §7 M6a; existing web route trees identified in prior review
  - Suggested fix: Define page-level view permission plus action-level permissions; test direct URL and all privileged actions.
- **GPT2-D-10** (D, Medium; plan 7 M6b/M6c): Replacing three route trees with a shared shell is still a large cross-cutting change; 2 PRs for HRS/OPR routes do not isolate shell, menu, dashboard, redirects and error handling.
  - Evidence: Plan §7 M6b/M6c
  - Suggested fix: Split shell foundation, navigation, HRS route migration and OPR route migration; retain rollback-compatible old entry points until verified.
- **GPT2-D-11** (D, Medium; plan 7 M8): “No behaviour change” for proof product conflicts with adding a new product row/role/table/route and new process modes; test-only fixtures must not leak into production migrations or catalogs.
  - Evidence: Plan §7 M8; plan §6 rule 3
  - Suggested fix: Ensure proof product is test-only, isolated schema/DB fixture and absent from production registry/catalog.
- **GPT2-E-01** (E, High; plan 7 M3a): `roles.code` globally unique does not encode product ownership in `user_role_assignments`; shared roles with `product_id = NULL` need a clear uniqueness and effective-permission rule.
  - Evidence: Plan §7 M3a; migration `20261110000001_tenancy_foundation.js`
  - Suggested fix: Define role key, product scope, assignment scope and uniqueness constraints before migration.
- **GPT2-E-02** (E, High; plan 7 M3a): Backfilling 15 roles needs a complete mapping and proof that no runtime role keys exist outside the CHECK; section 13's count claim is not independently reproduced here.
  - Evidence: Plan §7 M3a; migration `20261110000001_tenancy_foundation.js`; migrations 19, 26, 36
  - Suggested fix: Generate catalog seed from the authoritative role registry; assert count and exact role/permission sets in CI.
- **GPT2-E-03** (E, Medium; plan 7 M3a): `down` restores a CHECK list and refuses on unknown roles, but downgrade after a new product role has been assigned will block; no operational rollback path is given.
  - Evidence: Plan §7 M3a
  - Suggested fix: Treat migration as forward-only after new roles are used, or require product role deactivation/data migration before downgrade.
- **GPT2-E-04** (E, High; plan 7 M3b): Switch row backfill needs a deterministic mapping from current module code to product_id; any duplicate/unknown module code must abort before altering rows.
  - Evidence: Plan §7 M3b; migration `20261207000040_organization_module_switches.js`
  - Suggested fix: Add preflight counts, orphan/duplicate checks and a reversible mapping table.
- **GPT2-E-05** (E, Medium; plan 7 M3b): `switchable` is a catalog flag but the plan does not define whether changing it off blocks existing enabled rows, resets them or leaves stale state.
  - Evidence: Plan §7 M3b
  - Suggested fix: Specify lifecycle semantics and test transitions from switchable→non-switchable.
- **GPT2-E-06** (E, Medium; plan 7, 14b): One global migration sequence still couples release timing across products even if filenames are product-prefixed.
  - Evidence: `apps/api/knexfile.js:14-22`
  - Suggested fix: Define migration compatibility and deployment coordinator; don't claim product migrations are independently deployable.
- **GPT2-F-01** (F, High; plan 7 M1b, decision 13): Fail-closed must distinguish missing product catalog row from database/catalog outage; a broad catch or null default could still produce incorrect status or availability.
  - Evidence: `apps/api/src/modules/subscriptions/access.js:75-77`; `apps/api/src/modules/subscriptions/gate.js:35-43,78-93`
  - Suggested fix: Use explicit configuration error/503 for missing catalog and fail closed for writes; test thrown DB errors separately.
- **GPT2-F-02** (F, High; plan 7 M2b, decision 12): Effective permissions are disabled for unused products, but plan does not define behaviour for role assignments spanning shared and product roles, cached auth context, role revocation race or product reactivation.
  - Evidence: Plan §9 decision 12; `apps/api/src/modules/authentication/middleware.js:8-27`
  - Suggested fix: Define effective-role calculation as a canonical function and test mixed roles, branch scopes, entitlement changes and reactivation.
- **GPT2-F-03** (F, High; plan 7 M2a, decision 22): Registry-wrapped gate must handle public patient routes and signed webhook routes that do not use the same `authenticate` middleware; one generic wrapper may be incorrect.
  - Evidence: `apps/api/src/modules/whatsapp/routes.js:120-182`; prior plan evidence `patients/portal.routes.js:84-106`
  - Suggested fix: Define route security classes and separate product entitlement from staff authentication; verify raw-body middleware order.
- **GPT2-F-04** (F, High; plan 7 M1a, 9.24): Preventing products from importing `withSystem` does not stop product code from calling a shared service that internally uses it.
  - Evidence: `apps/api/src/core/db.js:47-62`; WhatsApp use `apps/api/src/modules/whatsapp/routes.js:146-151`
  - Suggested fix: Enforce capability injection and review privileged service call graph; ultimately remove app-settable bypass as ADR 0022.
- **GPT2-F-05** (F, High; plan 7 M1a): Tenant isolation tests are not extended to all moved routes; relying only on existing tests risks missing IDOR/branch scope regressions introduced by changed composition.
  - Evidence: `apps/api/src/core/db.js:25-44`; plan §13 H-04
  - Suggested fix: Add representative cross-tenant and cross-branch negative tests for moved high-risk API routes.
- **GPT2-F-06** (F, Medium; plan 9.20): PITR and MFA are called go-live gates but no objective pass criteria, restore RTO/RPO, restore test cadence or MFA bypass/recovery model is specified.
  - Evidence: Plan §9 decision 20
  - Suggested fix: Define measurable RTO/RPO, restore drill evidence, privileged account coverage and recovery procedure. **LEGAL: TO VERIFY** for any legal requirement.
- **GPT2-F-07** (F, Medium; plan 9.21, 14b): Cross-tenant patient-account design is labelled OPR-owned but has no explicit data minimization/access model for membership lookup across hospital databases.
  - Evidence: migration `20261110000009_patient_accounts.js:1-12,49-55`
  - Suggested fix: Keep membership lookup platform-owned; require hospital tenant context for every clinical record access. **LEGAL: TO VERIFY**.
- **GPT2-F-08** (F, Medium; plan 14a): Shared Redis, storage and DB create cross-product noisy-neighbour and failure domains even when API compute is separate.
  - Evidence: `apps/api/src/server.js:35-45`; `apps/api/src/integrations/storage/index.js:56-112`; `apps/api/src/core/db.js:14-23`
  - Suggested fix: Define capacity quotas, alerting and failure isolation; do not imply process isolation equals product isolation.
- **GPT2-F-09** (F, Medium; plan 14a): Shared JWT signing key means compromise of one product process/config can affect tokens accepted by all product copies.
  - Evidence: `apps/api/src/modules/authentication/tokens.js:8-39`
  - Suggested fix: Define key custody, rotation and whether products share a trust domain; consider asymmetric signing/verification.
- **GPT2-F-10** (F, Medium; plan 14a): Public WhatsApp endpoint and `withSystem` lookup are privileged cross-tenant operations; moving OPR services must not expand this capability to all products.
  - Evidence: `apps/api/src/modules/whatsapp/routes.js:146-151`; `apps/api/src/core/db.js:47-62`
  - Suggested fix: Keep ingress narrowly scoped and audit channel lookup; test invalid signature, unknown channel, duplicate and tenant mismatch.
- **GPT2-F-11** (F, Medium; plan 7 M3a): Shared `roles` catalog is global and product code uniqueness alone does not prevent a future product from acquiring an existing product's permissions by assignment/config mistake.
  - Evidence: Plan §7 M3a; migration `20261110000001_tenancy_foundation.js`
  - Suggested fix: Enforce product ownership in assignment validation and DB model; snapshot effective permission sets per product.

## 6. Review 3: GPT's review of version 5 (2026-12-09)

**Verdict: rework; approve M0–M1 as groundwork after the crosswalk and security gates are corrected.**
Do not treat M8 as proof that products run independently in production or that patient data is kept
apart. Note: this review reuses the `GPT2-` ID prefix of review 2, so cite its points as
"review 3, GPT2-…".

### Checked

File: `plan-v5-review-gpt-2026-12-09.md`. I checked its claims against `main` at `a9d2b46`.

#### Confirmed and adopted

| Point                                                                                                                                                             | What changes                                                               |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Employee code sign-in is HRS-only, but shared sign-in is on every copy (Q1-07, C-01, F-03). The employee routes live in the shared `auth.routes.js:119–138` today | Decisions 32 and 33                                                        |
| No platform copy in the picture; `/platform` is mounted only in `all` or `platform` (`api/v1/index.js:162–168`) (Q1-02)                                           | Decision 34                                                                |
| Pool is `max: 10` per process (`knexfile.js:17`); no connection budget (Q1-03)                                                                                    | Step 2 needs a budget; you set the numbers when it happens                 |
| Existing limiters use non-product prefixes (Q1-04)                                                                                                                | Decision 35: keep them, record their owner                                 |
| Step 1 marked "Done" (Q2-01); "100 companies is small" unproven                                                                                                   | Wording fixed                                                              |
| Shared-table list incomplete (Q2-02)                                                                                                                              | 23 shared tables listed by name (section 5)                                |
| Object inventory needs dependencies, not just names (Q2-08, E-03)                                                                                                 | M1a inventory generated from PostgreSQL with dependencies                  |
| Named lookups still use the shared bypass; the app login can set it (Q2-03, F-01, v2 C-11, F-05)                                                                  | The bypass becomes a go-live gate (decision 20)                            |
| Audit is written in the business transaction (`audit/index.js:13–24`); the envelope is not an event contract (Q2-04, Q3-03)                                       | Decision 30 narrowed; events and audit-after-split go to the step-4 design |
| Step 5 checklist misses web, config, deployment, migrations (Q2-07)                                                                                               | Added to step 5                                                            |
| Goal "no edits to shared code" too absolute (C-02)                                                                                                                | Goal reworded                                                              |
| `/branches` visibility not stated (C-03)                                                                                                                          | Section 5: branches are organization-wide on purpose                       |
| M2a could ship before the leak fix (D-02)                                                                                                                         | The leak fix moves into M1b                                                |
| M4 PRs too broad (D-01)                                                                                                                                           | One module family per PR, about 6                                          |
| App rollback vs schema rollback after M3a (D-03)                                                                                                                  | Stated under M3a                                                           |
| Entitlement must be checked on every assignment path (Q3-02, E-01)                                                                                                | M1b tests every path                                                       |
| M3b transitions untested (E-02)                                                                                                                                   | Added to M3b                                                               |
| Full subscription-state matrix for every route class (F-02, v2 B-02/H-08)                                                                                         | Added to M1a                                                               |
| Named lookups need exact fields and tests (F-04)                                                                                                                  | Added to rule 1                                                            |
| Restore and MFA need measurable criteria (F-03)                                                                                                                   | Decision 20, plus your numbers (section 15)                                |

#### Partly adopted or not adopted

- **Rate limiting fails open on Redis outage (Q1-04, F-05).** Kept for the security track, not this
  plan. Login has a database lockout and patient codes have a database limit
  (`patient-accounts/index.js:155–165`), so a Redis outage doesn't remove all protection.
- **Storage key migration and product credentials (Q1-06, Q3-04).** A prefix for new products now; old
  keys and separate credentials at step 4. Nothing reads keys by pattern today, so there is nothing to
  migrate yet.
- **Manifest hooks may be over-built (Q4-01).** Kept: each hook replaces a coupling that exists today:
  - `authContext` replaces C2;
  - `usage` replaces C6;
  - `dashboardSections` replaces C3;
  - web `dashboardCards` and `roleViews` replace product code in the shared dashboard and role pages
    (W1).

  No hook is added without a current consumer.

- **A real Caddy/Compose test before claiming process scaling (Q1-02, C-04).** Agreed as a gate
  _before_ a second copy (step 2). It is not part of M8, which is now called an API-process conformance
  test.
- **Shared HS256 key across copies (Q1-08, Q3-05).** One trust domain is accepted for now. Separate
  keys come with ADR 0016 (security track) or with separate teams.
- **D-04, migration 33 unverified.** Now verified: `20261206000033_hospital_operations_foundation.js`
  lines 15 and 18 insert `clinical` and `nursing`.
- **GPT's verdict "rework".** I don't agree with the word: the phases stand and every change above is a
  detail or a wording fix. I agree with its bottom line: approve M0–M1 now, and don't treat M8 as proof
  that products run independently in production or that patient data is kept apart.

#### GPT's 12 questions

- Answered by decisions:
  - 1: decisions 26 and 32;
  - 2: decision 34;
  - 3: decision 32;
  - 4: decision 27;
  - 5: decisions 12 and 15;
  - 7: section 14b, triggered only by a contract;
  - 8: decision 20 (yes);
  - 10: decision 30 (audit only for now);
  - 12: decision 21 (separate approval).
- Left to you: questions 6, 9 and 11. They are in section 15.

### Findings (44)

- **GPT2-Q1-01** (Q1, High; plan 14a, decisions 25–26): Every product process also serves shared auth/user/org/subscription/audit routes. Scaling retail therefore also scales copies of the shared control plane; a shared-route outage affects every product.
  - Evidence: `multi-product-plan-v5.md:532-545,553,567,587-589`; `apps/api/src/api/v1/index.js:108-127`
  - Suggested fix: Define the shared-route service model and route pools. If all copies serve shared routes, document that as deliberate shared scaling and a shared failure domain, not product isolation.
- **GPT2-Q1-02** (Q1, High; plan 14a, M8, decision 25): The route-map test is not the Caddy routing configuration. Current Caddy sends all `/api/*` to one `api:4000`; the Caddy file is deferred to operations. The diagram also has no explicit platform-mode upstream although the platform console remains shared.
  - Evidence: `deploy/oracle/Caddyfile:24-38`; `deploy/oracle/docker-compose.yml` services; `apps/api/src/api/v1/index.js:157-169`; `multi-product-plan-v5.md:552,582,585,588`
  - Suggested fix: Define path routing for product paths, shared paths, platform-admin paths and the exact WhatsApp path. Add a real Caddy/Compose test before claiming process scaling is available.
- **GPT2-Q1-03** (Q1, High; plan 14a, step 2): A per-process pool max of 10 means six API processes could open up to 60 API connections, plus worker/migration connections. No Postgres max-connection budget, per-product cap or overload policy is stated.
  - Evidence: `apps/api/knexfile.js:14-22`; `apps/api/src/core/db.js:14-23`; `multi-product-plan-v5.md:562,582`
  - Suggested fix: Include aggregate connection math for API copies, worker, migrate and admin; configure per-process pool limits against the server's actual budget and test saturation.
- **GPT2-Q1-04** (Q1, Medium; plan 14a, decision 31): Redis prefixes isolate keys, not Redis resources or outage effects. Only new limiters get product prefixes; existing OPR patient/portal prefixes remain generic. Redis errors currently fail open.
  - Evidence: `apps/api/src/core/rate-limit.js:20-46`; `apps/api/src/modules/patient-accounts/index.js:115-135`; `apps/api/src/modules/patients/portal.routes.js:74-80`; `multi-product-plan-v5.md:563,449-450`
  - Suggested fix: Inventory and namespace existing limiters; decide whether Redis failure should fail open per route class; add per-product quotas or separate instances only where isolation requires them.
- **GPT2-Q1-05** (Q1, High; plan M2a, 14a, decision 19): M2a does not define the shared worker contract. Current bootstrap starts jobs before product mode; one API copy is required until a worker exists. The plan must distinguish shared expiry warnings from HRS/OPR jobs and define single-run coordination.
  - Evidence: `apps/api/src/api/v1/index.js:57-107`; `multi-product-plan-v5.md:350,438,555,568`
  - Suggested fix: Make the no-replica rule an enforced deployment gate; specify worker ownership, leases/idempotency, shutdown and per-product job registration before scale-out.
- **GPT2-Q1-06** (Q1, Medium; plan 14a, decision 28): A key prefix is not a storage isolation boundary. Existing object keys are left unchanged and all products still use one bucket and credential set.
  - Evidence: `apps/api/src/integrations/storage/index.js:79-115,126-140`; `deploy/oracle/docker-compose.yml` S3 environment; `multi-product-plan-v5.md:447,564`
  - Suggested fix: Specify safe key construction/validation, per-product IAM or credentials, lifecycle/quotas and a backward-compatible lookup/migration for old keys.
- **GPT2-Q1-07** (Q1, High; plan M2c, decisions 3, 25–27; 14a): Shared auth routes and product-only auth context conflict: employee OTP is HRS-only and only offered when the process serves HRS, but shared sign-in routes are said to exist on every copy. `authContext` may also return different product data depending on which copy handles `/auth/me`.
  - Evidence: `multi-product-plan-v5.md:272,422,444-446`; `apps/api/src/api/v1/index.js:108-127`; `apps/api/src/modules/authentication/auth.service.js:386-447`
  - Suggested fix: Separate ordinary staff auth from HRS employee OTP; define where the OTP paths route and make shared auth responses deterministic across every process.
- **GPT2-Q1-08** (Q1, Medium; plan 14a, decision 25): Staff and patient sessions are shared database state; staff tokens use a common HS256 secret/issuer/audience. This allows copies to validate the same sessions, but it is a common signing and database trust domain, not per-product identity isolation.
  - Evidence: `apps/api/src/modules/authentication/tokens.js:4-39`; `apps/api/src/modules/authentication/middleware.js:8-27`; migration `20261110000001_tenancy_foundation.js:86-102`; migration `20261110000009_patient_accounts.js:36-47`; `multi-product-plan-v5.md:554`
  - Suggested fix: State the accepted trust boundary; add copy-compatibility and key-rotation tests, and decide whether separate product audiences/keys are required before separate teams or compromise domains.
- **GPT2-Q1-09** (Q1, Medium; plan 14a, decision 17): Migrations remain a single global Knex sequence, so product releases and database changes are still coordinated. Product-named filenames do not create independently deployable migration streams.
  - Evidence: `apps/api/knexfile.js:14-22`; `deploy/oracle/docker-compose.yml:68-190` (`migrate`); `multi-product-plan-v5.md:436,566`
  - Suggested fix: Keep the global order now, but define compatibility windows, dependency ownership and the future per-database migration runner before splitting databases.
- **GPT2-Q1-10** (Q1, Medium; plan 14a, decision 21; step 5): API replicas do not scale or release the staff shell or patient website independently. The deployed web image builds both assets together; new products have no public-site surface in scope.
  - Evidence: `deploy/oracle/web.Dockerfile:1-22`; `deploy/oracle/Caddyfile:24-38`; `multi-product-plan-v5.md:565,440`
  - Suggested fix: State that frontend delivery remains shared. If a product team needs an independent UI/site, require a separate build/domain/CORS/deployment design.
- **GPT2-Q2-01** (Q2, Medium; plan 14b step 1): Step 1 is marked “Done” although v5 says it is a proposal and nothing is implemented.
  - Evidence: `multi-product-plan-v5.md:3-4,581`
  - Suggested fix: Change status to “target after M0–M8” or “designed”; reserve “done” for merged code and passing boundary tests.
- **GPT2-Q2-02** (Q2, High; plan 14b step 3): The shared-schema inventory is incomplete. It does not explicitly place assignments, staff sessions, platform-admin identity, global product/module catalogues and agreement acceptance/history; these objects have live FKs and shared behavior.
  - Evidence: `multi-product-plan-v5.md:583`; migration `20261110000001_tenancy_foundation.js:50-126`; migration `20261110000009_patient_accounts.js:16-55`; migration `20261122000021_products_subscriptions.js:65-131`
  - Suggested fix: Produce a table-by-table ownership matrix including every FK edge, sequence, trigger, function, policy, view and writer before the schema ADR is approved.
- **GPT2-Q2-03** (Q2, High; plan 14b step 3; decision 24; ADR 0022): Banning product imports of `withSystem` does not create a DB privilege boundary. Named helpers in `shared/` still use the shared DB pool; current bypass is an app-settable custom GUC honored by policies.
  - Evidence: `apps/api/src/core/db.js:25-62`; migration `20261110000001_tenancy_foundation.js:20-21,129-145`; `multi-product-plan-v5.md:286-292,583,593-599`
  - Suggested fix: Design restricted product DB roles and a separate privileged system service/credential. Ensure product principals cannot set the bypass GUC or invoke a broad privileged helper.
- **GPT2-Q2-04** (Q2, High; plan 14b step 4; decision 30): The audit writer currently inserts into shared `audit_logs` in the same transaction as the business change. That cannot remain atomic after product tables move to separate databases. The envelope does not replace a transactional outbox.
  - Evidence: `apps/api/src/modules/audit/index.js:13-24`; migration `20261110000001_tenancy_foundation.js:104-126`; `multi-product-plan-v5.md:449,584`
  - Suggested fix: Define product-local audit/outbox writes and a central ingestion/aggregation path, with idempotency, retry, ordering and reconciliation semantics.
- **GPT2-Q2-05** (Q2, High; plan 14b step 4): C1 may be the last direct HRS↔OPR business FK, but it is not the last product/platform dependency. Shared users, organizations, branches, sessions, roles, subscriptions, agreements, platform summaries and patient membership remain cross-database relationships.
  - Evidence: `multi-product-plan-v5.md:584,587-589`; migration `20261110000001_tenancy_foundation.js:50-102`; migration `20261110000009_patient_accounts.js:49-55`; `apps/api/src/modules/platform/index.js:282-320`
  - Suggested fix: Replace each dependency with an explicit API/event contract and define timeouts, caching, stale-data behavior, authorization, retries and reconciliation. Avoid using “C1 is the last link” without the qualifier “direct HRS↔OPR business FK.”
- **GPT2-Q2-06** (Q2, High; plan decision 21; 14b steps 3–4): Patient accounts and clinic memberships are classified as shared platform identity, but the contract-separation boundary is not defined. A customer may regard phone, OTP, session and patient-to-hospital membership data as patient data too.
  - Evidence: `multi-product-plan-v5.md:440,583-584,620-622`; migration `20261110000009_patient_accounts.js:4-12,16-55`
  - Suggested fix: Define the data classes and exact tables/fields included in a “patient data apart” contract before choosing schema/database separation. **LEGAL: TO VERIFY.**
- **GPT2-Q2-07** (Q2, Medium; plan 14b step 5; §6 target structure): Repository separation describes API/event contracts, CI and on-call but omits shared web shell, patient site, environment/configuration, Caddy/Compose, secrets, migration ownership and a compatibility policy for shared frontend/runtime packages.
  - Evidence: `multi-product-plan-v5.md:246-253,585`; `deploy/oracle/web.Dockerfile:1-22`; `deploy/oracle/docker-compose.yml:68-190`
  - Suggested fix: Add frontend, config, deployment, migration and support ownership to the step-5 extraction checklist.
- **GPT2-Q2-08** (Q2, Medium; plan 14b step 3): M1a's inventory of functions, triggers and policies is only a starting inventory, not a dependency graph. Triggers/functions can reference tables outside the product schema; schema moves also need sequences, views, extensions, default privileges and `search_path` behavior.
  - Evidence: `multi-product-plan-v5.md:348,583`; migration `20261110000001_tenancy_foundation.js:119-145`; migration `20261122000021_products_subscriptions.js:125-131`
  - Suggested fix: Add dependency extraction and owner review for all database objects, including cross-schema references and `SECURITY DEFINER` functions, before any DDL move.
- **GPT2-Q3-01** (Q3, High; plan decision 27; step 5): One staff email is globally unique and each staff user/session is organization-bound. If one person must work across client organizations, this model requires identity, membership, role and session redesign.
  - Evidence: `multi-product-plan-v5.md:446`; migration `20261110000001_tenancy_foundation.js:50-100`
  - Suggested fix: Make the one-person/one-organization decision an explicit product constraint with owner/date; otherwise design a user-to-organization membership model before more products depend on it.
- **GPT2-Q3-02** (Q3, Medium; plan decision 15; M3a): Omitting `product_id` on assignments is valid only if role codes are globally unique, the shared `roles` table is authoritative and every assignment/read checks product entitlement. A FK proves the role exists, not that the organization is entitled to that product.
  - Evidence: `multi-product-plan-v5.md:368-378,431,434`; migration `20261110000001_tenancy_foundation.js:70-84`; `apps/api/src/modules/staff-access/users.routes.js:17-20,65-80`
  - Suggested fix: Keep the no-duplicate-column design only with explicit entitlement checks on create, replace, read, reactivation and any administrative write; test direct/legacy assignments. Document the shared-table owner in steps 3–4.
- **GPT2-Q3-03** (Q3, High; plan decision 30; 14b step 4): The proposed envelope (`event ID`, product, org, actor, action, version, time) does not define a domain event contract. “Version” is ambiguous; aggregate identity/version, event type, schema version, correlation/causation, payload policy, ordering and idempotency are absent.
  - Evidence: `multi-product-plan-v5.md:449,584`
  - Suggested fix: Separate audit metadata from domain events and define a versioned event envelope plus delivery/replay/idempotency rules before any database split.
- **GPT2-Q3-04** (Q3, Medium; plan decision 28; 14b step 4): New storage keys get a product/org prefix but existing keys are explicitly unchanged. There is no migration/dual-read plan or definition of product-scoped credentials and restore.
  - Evidence: `multi-product-plan-v5.md:447,564,584`; `apps/api/src/integrations/storage/index.js:79-115`
  - Suggested fix: Add a versioned key convention, validation, dual-read migration and an object inventory/restore plan before moving buckets.
- **GPT2-Q3-05** (Q3, Medium; plan decision 25; decisions 19, 26; step 2): The shared-token/shared-route model is a deliberate single control plane, but a compromised product process or shared key is not isolated from other product copies; the platform tier remains a common outage dependency.
  - Evidence: `multi-product-plan-v5.md:438,444-445,554,587-599`; `apps/api/src/modules/authentication/tokens.js:4-39`
  - Suggested fix: Decide whether the threat model accepts this shared trust domain. If not, separate signing authority and shared-control-plane services before teams/processes are isolated.
- **GPT2-Q4-01** (Q4, Medium; plan §6 manifest; M2c): The manifest includes router/service/job factories, auth context, usage queries, dashboard sections, web nav/routes, cards and role views. For two products this can become a plugin framework and a broad runtime contract to validate.
  - Evidence: `multi-product-plan-v5.md:258-276`
  - Suggested fix: Keep only hooks needed to remove current couplings; defer generic dashboard/card/role-view extension points until a third product needs them.
- **GPT2-A-01** (A, Medium; plan §2 and §13): The prior A-02 alias finding is absent from the §13 crosswalk. The v5 plan does preserve HRS/OPR aliases and adds route-method/path snapshots, so it appears addressed in plan text but should be recorded.
  - Evidence: `plan-review-gpt-2026-12-08.md:18`; `multi-product-plan-v5.md:309-319,424,498-501`
  - Suggested fix: Add `A-02` to the crosswalk as adopted in plan, with root aliases explicitly listed and reserved.
- **GPT2-A-02** (A, Medium; plan §1, decision 21, §13): The prior B-05 patient/public-surface finding is also absent from §13. v5 deliberately excludes public websites for new products; that is a scope decision, not an implementation path for future product-owned public apps.
  - Evidence: `plan-review-gpt-2026-12-08.md:34`; `multi-product-plan-v5.md:84-89,440,498-501`
  - Suggested fix: Record B-05 as “resolved by explicit exclusion from scope,” and state that adding a public surface requires a separate web-build/domain/CORS/deployment plan.
- **GPT2-B-01** (B, Medium; plan §13 H-07): The crosswalk says seeds and e2e builders are excluded, but the current boundary rule says seeds, test helpers and e2e builders are scanned, with only named multi-product fixtures excepted. The crosswalk describes an obsolete rule.
  - Evidence: `multi-product-plan-v5.md:298-303,499`
  - Suggested fix: Update §13 H-07 to say these files are included and only named fixture exceptions are allowed; keep the test implementation in sync.
- **GPT2-B-02** (B, Medium; plan §13; §2): v5 §13 says the author checked all `REFERENCES` clauses for the single cross-product FK. The prior review had marked that exhaustive count UNVERIFIED because it had not independently reproduced the scan; the claim may be true, but the scan output/script is not supplied here.
  - Evidence: `plan-review-gpt-2026-12-08.md:121,175`; `multi-product-plan-v5.md:97-103,501`
  - Suggested fix: Preserve the distinction: author-reported scan completed; independent review verification remains UNVERIFIED until the scan output or script is available.
- **GPT2-B-03** (B, Medium; plan §15 v4-review crosswalk): The v5 crosswalk misstates two findings from the v4 review: `GPT2-A-03` was about shared signing-key/config compatibility across copies, not absence of an audience; `GPT2-F-02` covered mixed roles, entitlement changes, role-revocation races and reactivation, not only a cached-auth race. Reloading auth per request addresses only part of that second finding.
  - Evidence: `multi-product-plan-v5.md:611`; `plan-v4-review-gpt-2026-12-09.md:152,191`
  - Suggested fix: Correct the labels and record partial resolution: common issuer/audience is verified, but all copies still share the signing secret; per-request reload does not close the full effective-permission lifecycle question.
- **GPT2-C-01** (C, High; plan M1a, M1b, M2a, decision 22): The route classes are a good classification rule, but the route contract must explicitly distinguish shared `/auth` routes, HRS employee OTP, patient public routes, signed webhook and platform-admin routes across product-only processes. Otherwise the same URL can reach a process lacking its owning context.
  - Evidence: `multi-product-plan-v5.md:312,348-352,422,444-445`; `apps/api/src/api/v1/index.js:108-127,157-169`
  - Suggested fix: Add a route-to-owner-and-upstream matrix, with explicit shared-route and employee-OTP exceptions; test the actual mounted middleware sequence.
- **GPT2-C-02** (C, Medium; plan §1, §6, M6f): “One registry entry” still means editing both API and web registries and adding a migration to the global migration folder/catalog. That is an intended extension point, but it is not literally “no edits to shared code.”
  - Evidence: `multi-product-plan-v5.md:72-82,240-253,436`
  - Suggested fix: Reword the goal to “one API and one web registry entry plus product-owned files; no product-specific edits to other shared modules.”
- **GPT2-C-03** (C, Medium; plan 14a, §6): The web and API registries are compared, but shared branch and user routes still need product-specific authorization semantics. A common `/branches` route can expose a general organization branch list to any product unless branch visibility is deliberately global.
  - Evidence: `multi-product-plan-v5.md:192-199,308-319,444`; `apps/api/src/api/v1/index.js:108-127`
  - Suggested fix: Explicitly classify which shared resources are truly global (organization branches) and which need product-specific filters/permissions; add mixed-product authorization tests.
- **GPT2-C-04** (C, Medium; plan M1a, M2a, M8): The route map can pass while Caddy still points every request to the existing single API upstream. It validates an application map, not the final proxy config or multi-upstream health behavior.
  - Evidence: `multi-product-plan-v5.md:310-319,364-365,552,582`; `deploy/oracle/Caddyfile:24-38`
  - Suggested fix: Call M8 an API-process conformance test only; make real Caddy/Compose routing an explicit pre-scale operations gate.
- **GPT2-D-01** (D, High; plan §7 M4, M6d): M4 (three PRs) and M6d (two PRs) remain broad dependency-graph moves. “Rename-only” does not eliminate changed import evaluation, singleton construction, circular imports, route order or web lazy-load behavior.
  - Evidence: `multi-product-plan-v5.md:355,360-362,394`; `apps/api/src/api/v1/index.js:57-169`; `apps/web/src/app/App.jsx` (routes)
  - Suggested fix: Keep the split PR count, but require one module family or one route family per PR, import/boot tests and a rollback point before deleting old trees.
- **GPT2-D-02** (D, High; plan §7 M2a/M2b, decision 7, §8): M2a changes route mounting and M2b changes effective authorization. If M2a can reach production without M2b, the existing product-role leak through shared routes may remain; if either is partly deployed, mixed code/catalog versions can disagree.
  - Evidence: `multi-product-plan-v5.md:350-352,426,477-480`; `apps/api/src/modules/staff-access/users.routes.js:17-20,100-109`; `apps/api/src/modules/staff-access/permissions.js:338-347`
  - Suggested fix: Require M2a and M2b to be released atomically or block production promotion between them; test mixed product assignments and rollback behavior.
- **GPT2-D-03** (D, Medium; plan M3a, decision 15): M3a is explicitly forward-only once a new role is assigned. That is acceptable, but a normal rollback of the app release cannot also assume the schema migration can be reversed.
  - Evidence: `multi-product-plan-v5.md:368-378,390-392`; `apps/api/knexfile.js:14-22`
  - Suggested fix: Document the post-assignment forward-fix path and make release rollback distinguish app rollback from schema rollback.
- **GPT2-E-01** (E, High; plan M3a, M3b): Role catalog existence and module FK integrity do not by themselves enforce subscription entitlement. A valid role row can still be assigned to an organization that does not use that product unless M2b checks it on every path.
  - Evidence: `multi-product-plan-v5.md:351,368-387`; `apps/api/src/modules/staff-access/users.routes.js:17-20,65-80,150-156`; `apps/api/src/modules/subscriptions/access.js:50-78`
  - Suggested fix: Test create/replace/remove, existing legacy assignments, product cancellation, re-subscription and direct administrative flows; make the entitlement rule one shared authorization function.
- **GPT2-E-02** (E, Medium; plan M3b): The M3b description says `switchable` cannot be turned off while any organization has a switch enabled, but its acceptance criteria do not explicitly test that transition or a product/module ownership mismatch.
  - Evidence: `multi-product-plan-v5.md:353-354,379-387`; migration `20261207000040_organization_module_switches.js` (current pre-M3 schema)
  - Suggested fix: Add tests for enabled switch → attempted `switchable=false`, wrong product/module pair, deleted/renamed module, no-row-means-off and rollback with populated rows.
- **GPT2-E-03** (E, Medium; plan M3a, M3b, step 3): The migration inventory is not enough to prove future schema split readiness; current shared tables and DB triggers include append-only audit and subscription history behavior. Moving a table without its function/trigger or required cross-table references changes behavior.
  - Evidence: `multi-product-plan-v5.md:348,583`; migration `20261110000001_tenancy_foundation.js:119-126`; migration `20261122000021_products_subscriptions.js:125-131`
  - Suggested fix: Make the generated object inventory include dependencies and ownership, then require a reviewed migration rehearsal against populated staging data.
- **GPT2-F-01** (F, High; plan ADR 0022, decision 24, step 3): Products are forbidden from importing `withSystem`, but the database role still permits setting `app.rls_bypass=on`; code import rules cannot prevent a product using raw SQL or a shared helper to set that GUC.
  - Evidence: `apps/api/src/core/db.js:25-62`; migration `20261110000001_tenancy_foundation.js:20-21,129-145`; `multi-product-plan-v5.md:286-292,413,583`
  - Suggested fix: Treat the app-settable RLS bypass as a security-track release gate before real sensitive data, not as solved by the product import rule. **LEGAL: TO VERIFY** for any regulatory interpretation.
- **GPT2-F-02** (F, Medium; plan §7 M1a, M1b, M2b): The tests do not explicitly list all entitlement permutations for every non-staff entry point: bought/active, never bought, cancelled, suspended/read-only, missing catalog row and database failure across patient and webhook write paths.
  - Evidence: `multi-product-plan-v5.md:348-352`; `apps/api/src/modules/patients/portal.routes.js:82-114`; `apps/api/src/modules/whatsapp/routes.js:120-182`; `apps/api/src/modules/subscriptions/gate.js:78-94`
  - Suggested fix: Add a table-driven matrix for each route class and assert no writes on every denied/fault case.
- **GPT2-F-03** (F, Medium; plan decision 20, ADR 0021–0022): Restore and MFA are go-live gates, but RTO/RPO are unanswered and the plan does not state measurable MFA coverage, recovery procedure, break-glass controls or restore-drill cadence.
  - Evidence: `multi-product-plan-v5.md:438-439,616-624`; `AGENTS.md` security/privacy workflow
  - Suggested fix: Keep go-live blocked until owners set numerical RTO/RPO and evidence-based restore/MFA acceptance criteria. **LEGAL: TO VERIFY** if any legal requirement is asserted.
- **GPT2-F-04** (F, Medium; plan decision 24, M2c): Narrow named system lookups reduce direct product access, but the plan does not specify authorization, rate limits, audit, failure behavior or query budgets for every lookup. A future helper can quietly become a broad cross-tenant data API.
  - Evidence: `multi-product-plan-v5.md:286-292,443`; `apps/api/src/core/db.js:47-62`
  - Suggested fix: Keep lookup functions allowlisted by exact query/fields and caller; test denied fields, organization scope, audit and timeout behavior.
- **GPT2-F-05** (F, Medium; plan ADR 0022, decision 31): Rate limiting remains fail-open while it is deferred to a separate security track. Public patient/OTP endpoints therefore depend on other throttles to remain safe during Redis outages.
  - Evidence: `apps/api/src/core/rate-limit.js:30-46`; `apps/api/src/modules/patient-accounts/index.js:115-135`; `multi-product-plan-v5.md:413,563,609`
  - Suggested fix: Specify per-route fallback controls and make Redis-outage behavior an explicit security decision with tests.
