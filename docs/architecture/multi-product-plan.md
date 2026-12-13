# Multi-product structure: the plan (version 6)

**Status: approved by the owner on 2026-12-09.** Implemented one phase at a time, each phase a pull
request into `qa` that starts only after the previous one is merged. Decision record:
[ADR 0012](../adr/0012-product-registry-and-boundaries.md). Every review, its findings, and why earlier
versions failed: [`multi-product-reviews.md`](multi-product-reviews.md).

- Version 6 (final), 2026-12-09. Written from `main` at `a9d2b46` (after PR #93). Every finding names
  the file where it can be checked.
- It went through three GPT reviews (of versions 2, 4 and 5), each checked against the code before
  anything was adopted. Section 13 tells that history in order.
- Also read: `demo_for_oracle` (for merge risk) and the archived architecture package
  (tag `archive/claude/elegant-feynman-99xbsu`, ADRs 0012–0023).

**What this plan delivers, in one sentence:** clean product boundaries inside one codebase (a modular
monolith), with the known permission leak and fail-open gate fixed first, so that a new product is
added in its own folders and each product's API can later run and scale as its own copies.

**What it does not deliver:** separate databases, separate deployments, separate repositories, or a
guarantee that patient data is technically kept apart. Section 14 says what each of those would need.

**What changed from version 5** (from GPT's review of version 5, section 13):

- **The known leak is fixed earlier.** The R1 and R2 fixes (permissions of unused products switched
  off; `/auth/me` lists used products only) move from M2b to M1b, so they ship before the registry
  changes. M2b only splits the role files.
- **Employee sign-in routing is stated exactly.** Ordinary sign-in (`/auth/*`) is shared; employee
  mobile-code sign-in (`/auth/employee/*`) belongs to HRS and is routed to HRS copies (decision 32).
  `/auth/me` gives the same answer on every copy (decision 33).
- **The platform console gets its own copy** in the multi-copy picture (decision 34).
- **The app-settable RLS bypass becomes a go-live gate** for real data (decision 20).
- **Shared tables are listed by name** (23 tables, section 5) and the step-3 inventory includes
  dependencies from the database itself.
- **Decision 30 is narrowed to audit metadata.** Domain events and moving audit writes out of the
  business transaction belong to the step-4 design.
- **More tests named:** a table of every subscription state for every route class, every role
  assignment path, M3b transitions, and the named system lookups.
- **M4 is split by module family** (about 6 PRs) and keeps a rollback point.
- **Wording:** step 1 is "done after M8", not "done"; "100 companies is small" is now "probably small;
  measure first"; the goal says "one API and one web registry entry".

## 1. Goal

A new product (retail, factory, transport and so on) is added as:

- **one entry in the API registry and one in the web registry;**
- **product-owned files:**
  - its API folder and its web folder;
  - its own migrations, which add its tables, its `products` row, its roles and its modules;
  - its own tests.

It needs no product-specific edits to other shared modules or to the existing products. (The two
registries and the one migrations folder are the intended extension points.) Automated tests fail if one product
reaches into another. The exact checklist for a new product is written in M8
(`docs/architecture/adding-a-product.md`), and the proof product in the test suite shows that it holds.

**Not in this plan:**

- building retail or factory;
- splitting the database, the deployment or the team;
- a website for the public or patients for a new product (decision 21);
- changing product codes, the URLs clients use, or what users see, except where section 9 says so.

## 2. How the analysis was done

| Check                              | Method                                                                                          |
| ---------------------------------- | ----------------------------------------------------------------------------------------------- |
| API module-to-module imports       | Script over every `.js` file in every subfolder of `apps/api/src`, covering all import forms    |
| Web feature-to-feature imports     | The same script over `apps/web/src`, including the `@/` alias                                   |
| Which product owns each table      | All 98 tables collected from the 40 migrations and assigned to HRS, OPR or shared               |
| Tables used across products        | Script over all module SQL, then every match read by hand                                       |
| Foreign keys across products       | Every `REFERENCES` clause in every migration: only one crosses products (doctors → departments) |
| Web routes in the three staff apps | Script comparing each page's permission check in `App.jsx`, `MgtApp.jsx` and `OpsApp.jsx`       |
| What is deployed                   | `deploy/oracle/web.Dockerfile`, `docker-compose.yml`, `e2e/playwright.config.js`                |
| Demo branch                        | `git merge-base` and a diff between `main` and `demo_for_oracle`                                |
| GPT review                         | Each of its 104 points checked against the cited code (section 13)                              |

Nothing was run against staging or production, and nothing in the repository was changed.

## 3. What already works (keep it)

| In place                                                                                                       | Where                                                                                            |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| One API process; each product has its own router                                                               | `modules/mgt.routes.js`, `ops.routes.js`, `platform.routes.js`                                   |
| Products, modules, subscriptions and agreements are data, keyed by product code                                | Migrations 21–23 and 33. `subscriptions/service.js` and `agreements/routes.js` work for any code |
| Product gate: not bought or cancelled = 404; suspended or expired = read-only                                  | `subscriptions/gate.js`, `access.js`                                                             |
| `core/` and `integrations/` import no business module                                                          | Import script                                                                                    |
| No HRS module imports an OPR module, nor the reverse; the same holds for web features                          | Import scripts                                                                                   |
| Only one foreign key crosses products                                                                          | Migrations 17 and 18                                                                             |
| pgTAP row-level-security checks cover every table with `organization_id`; only two exceptions, both documented | `apps/api/tests/db/01_schema.sql` (`patient_account_clinics`, `platform_audit_logs`)             |
| The route-authorization test finds every route while the app runs                                              | `tests/integration/route-inventory.js`, `route-authorization.test.js`                            |
| CI also runs every unit test in one job, so the per-product lists are a second signal, not the only one        | `.github/workflows/ci.yml` job `test-all`                                                        |
| The web app hides pages of products an organization doesn't use                                                | `app/access.js` `productVisible`; `navigation.js`                                                |

## 4. Findings

### 4a. Product knowledge is scattered, so a third product would have to edit shared code

| #   | Finding                                                                                                                                                                                                                                         | Evidence                                                                                                                                   |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| P1  | Product codes appear in 26 runtime files (19 web, 7 API). About 8 are shared code; in the rest a product only names itself, which is fine. The new import and literal test (M1) fails only for product codes in shared code                     | e.g. web `app/navigation.js`, `app/access.js`, `features/analytics/OwnerBoard.jsx`, `role-analytics/views.js`; API `subscriptions/gate.js` |
| P2  | The gate's error label assumes exactly two products: anything that isn't OPR is labelled HR                                                                                                                                                     | `gate.js`: `productCode === 'SUNTEK_OPS' ? 'suntek-ops' : 'suntek-mgt'`                                                                    |
| P3  | Product routers are mounted by one `if` per product, and on purpose twice: `/mgt/x` and `/ops/x` are compatibility aliases of the root paths. Clients use the root paths                                                                        | `api/v1/index.js:132–169`; web `lib/api-client.js`                                                                                         |
| P4  | `PRODUCT_MODE` accepts only a fixed list                                                                                                                                                                                                        | `config/env.js:38`                                                                                                                         |
| P5  | All permissions and all 15 roles of every product are in one 371-line file                                                                                                                                                                      | `staff-access/permissions.js`                                                                                                              |
| P6  | Allowed role keys are a CHECK list; each new role rewrites it in a migration (done 3 times)                                                                                                                                                     | Migrations 1, 19, 26, 36                                                                                                                   |
| P7  | Module switches: an OPR-only list sits in shared code. The database's CHECK list isn't linked to `product_modules`, although that table already holds the `nursing` and `clinical` rows (migration 33). No runtime code reads `product_modules` | `subscriptions/modules.js`; migrations 33, 40                                                                                              |
| P8  | The web app records a page's product in two places, which can disagree                                                                                                                                                                          | `access.js` `OPS_PATHS`/`MGT_PATHS`; `navigation.js` `product:`                                                                            |
| P9  | Per-product test lists and CI matrices are written by hand                                                                                                                                                                                      | Both `package.json` files; `ci.yml`; `scripts/qa/check-test-lists.js`                                                                      |
| P10 | Both products' background jobs are started by hand in shared code                                                                                                                                                                               | `api/v1/index.js:76–107`                                                                                                                   |
| P11 | One environment variable per product frontend                                                                                                                                                                                                   | `config/env.js:48–49`, `app.js:47–49`                                                                                                      |
| P12 | The shared bootstrap builds OPR-only services for every process: the patient notifier and the WhatsApp processor                                                                                                                                | `api/v1/index.js:62–75`                                                                                                                    |

### 4b. Hidden couplings between products

| #   | Coupling                                                                                                                                                                                                                                                                                 | Evidence                                                          |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| C1  | OPR doctors point at the HRS `departments` table: a foreign key, a join in the doctor list and a check when saving                                                                                                                                                                       | `clinic/routes.js:90–115`; migrations 17, 18                      |
| C2  | Every request that passes `authenticate` reads the HRS `employees` row once, plus a second count query when the user has an employee record. This adds the employee record, department scope and manager flag. Employee sign-in with a mobile code also lives in shared `authentication` | `auth.service.js:386–447`; `employee-login.js`                    |
| C3  | Shared `analytics` holds code from both products: `workforce` and `owner` are HRS-only, `clinic` is OPR-only                                                                                                                                                                             | `analytics/index.js:110, 241, 343`; it imports `../tasks/calc.js` |
| C4  | The "shared" `reminders` module only sends HRS task reminders and imports HRS `messages`                                                                                                                                                                                                 | `reminders/task-deadlines.js`                                     |
| C5  | The "shared" `retention` module only handles HRS claim files                                                                                                                                                                                                                             | `retention/claim-files.js`                                        |
| C6  | The platform console counts employees and patients itself                                                                                                                                                                                                                                | `platform/index.js:293–297`                                       |
| C7  | The boundary test is weak: top-level files only, one import form, hand-written lists, no SQL check, no web check                                                                                                                                                                         | `tests/product-boundaries.test.js`                                |

### 4c. Defects found during the analysis

| #   | Defect                                                                                                                                                                                        | Evidence                                                                                          | Effect today                                                                                                                                                                              |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1  | The product gate fails open. If a product's row is missing, `productAccess` returns `null`, and the staff gate and the patient and WhatsApp write check both allow everything                 | `access.js:75–77`; `gate.js:35–43, 84–86`; no test covers it                                      | None for HRS and OPR, whose rows exist. A new product whose migration forgot its row would be open to every organization                                                                  |
| R1  | Roles aren't filtered by product, and role permissions work even when their product isn't used. See the three points below the table                                                          | `staff-access/users.routes.js:17–18, 100–109`; `permissions.js:139–176`; `api/v1/index.js:124`    | Goes against the owner decision of 2026-11-24 that an HRS-only organization never learns the hospital product exists. Through the Clinic manager role it also opens the shared staff list |
| R2  | `/auth/me` returns every product in the catalog, including ones the organization doesn't use and the planned `SUNTEK_TRANSPORT`, with their names. The web app only uses visible entries      | `auth.routes.js:215–227`; `access.js` `organizationAccess`; web `ProductNotices.jsx`, `access.js` | Leaks product existence to the browser                                                                                                                                                    |
| W1  | The three hand-written staff web apps have drifted apart. The same page has different permission checks in different apps (examples below the table)                                          | `app/App.jsx` (72 routes), `mgt/MgtApp.jsx` (46), `ops/OpsApp.jsx` (37)                           | Production deploys only the combined app and the patient site, and e2e tests only those. The API still enforces every permission, so this is a usability fault, not a security hole       |
| J1  | Background jobs ignore `PRODUCT_MODE`: an OPR-only process still runs HRS claim retention and task reminders                                                                                  | `api/v1/index.js:76–107`                                                                          | None in production (mode `all`)                                                                                                                                                           |
| D1  | Dead code: `clinic/routes.js` catches "table missing" (`42P01`) for `departments`. The table always exists here, and PostgreSQL aborts the transaction anyway, so the catch can never recover | `clinic/routes.js:110–114`                                                                        | None; misleading                                                                                                                                                                          |
| D2  | An OPR-only hospital can't create departments (`/departments` is behind the HRS gate). The API accepts `departmentId` for doctors, but the web form has no such field                         | `mgt.routes.js`; `clinic/routes.js:49–68`; `features/clinic/DoctorsPage.jsx`                      | Doctors' department is unused in practice                                                                                                                                                 |
| D3  | A stale CI comment says Render deploys the `staff` build                                                                                                                                      | `.github/workflows/ci.yml:95`                                                                     | None                                                                                                                                                                                      |
| D4  | The platform console calls every client a "hospital", though a client can be an HRS-only company. OPR screens rightly say hospital                                                            | `web/src/platform`, `modules/platform`, `modules/subscriptions`                                   | Wrong wording for HRS-only clients                                                                                                                                                        |

R1 in detail:

- `GET /users/roles` lists all 15 roles, with their permission names.
- Role assignment accepts any of them.
- A role's permissions stay active even when its product is not used. Example: Clinic manager includes
  `users.read`, and `/users` is a shared route without the OPR gate. So an HRS-only company that gives
  someone the Clinic manager role gives them the staff list.

W1 drift examples:

- `users` needs `users.manage` in one app and `users.read` in another.
- `attendance/employees/:id` has no permission check at all in the combined app.
- `payroll/setup` needs `payroll.read` in one app and `payroll.manage` in another.

### 4d. Things to protect during the moves (not defects today)

| #   | What                                                                                                                                               | Evidence                                                                                            | Protection in this plan                                                             |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| K1  | The WhatsApp webhook URL is registered with Meta. It needs raw-body signature checks, duplicate detection and a `withSystem` lookup of the channel | `app.js:61–68`; `whatsapp/routes.js:124–182`                                                        | Exact-URL snapshot test and the existing signature tests (M1)                       |
| K2  | The patient website, patient booking and WhatsApp writes check the OPR entitlement outside the staff router (`productWriteAllowed`)                | `patients/portal.routes.js:84–106`; `patient-accounts/index.js:356–375`; `whatsapp/routes.js:47–65` | Tests for these entry points with a bought, suspended and missing product (M1)      |
| K3  | Audit action names (e.g. `auth.logout`, `whatsapp.*`) are read by the audit page and by people                                                     | `audit/index.js`; callers                                                                           | Snapshot of all action names, which must not change in a move (M1)                  |
| K4  | Patient accounts are cross-tenant by design: one patient, several hospitals (ADR 0009); `patient_account_clinics` has no RLS on purpose            | `01_schema.sql:22–27`; migration 9                                                                  | Classified as "OPR-owned, cross-tenant by design" (decision 21), not as tenant data |

## 5. Who owns what (target)

**Shared:**

- `authentication`, except employee sign-in with a mobile code;
- `organizations`, `branches`, `audit`, `agreements`, `platform`;
- `staff-access`: the permission engine plus the shared roles `organization_owner` and
  `organization_admin`;
- `subscriptions`: the entitlement engine only;
- the owner-dashboard composer.

**Shared tables (23), owned by the platform and readable by every product:**

- identity and access: `organizations`, `branches`, `users`, `user_role_assignments`, `auth_sessions`,
  `user_invites`, `roles` (new in M3a);
- audit: `audit_logs`;
- platform console: `platform_admins`, `platform_sessions`, `platform_audit_logs`;
- products and subscriptions: `products`, `product_modules`, `organization_subscriptions`,
  `subscription_history`, `subscription_notifications`, `organization_module_switches`;
- agreements: `product_agreements`, `agreement_acceptances`.

Patient identity is not shared any more (owner, 2026-12-09; decision 21): see OPR below.

Every other table belongs to the product whose migration created it (test rule 2).

**Shared resources visible to every product:** branches are organization-wide (one branch list for
all products), guarded by the branch permissions; the staff list is guarded by `users.read`, which
only roles of used products can grant (R1).

**HRS:**

- all `hr-*` modules;
- `tasks`, `device`, `messages`, `org-structure`, `otp`;
- `people-analytics`, plus the `workforce` and `owner` analytics sections;
- `reminders`, `retention`;
- employee sign-in with a mobile code, as a whole flow: account creation, device, session and audit;
- roles `hr_manager`, `payroll_manager`, `department_manager`, `team_leader`, `finance_manager`,
  `employee`.

**OPR:**

- `clinic`, `patients`, `whatsapp`, `notifications`, `encounters`, `ipd`;
- `billing`, `pharmacy`, `lab`, `nursing`, `clinical`, `intelligence`, `role-analytics`;
- the `clinic` analytics section;
- `patient-accounts` and the patient website: cross-tenant by design, see K4;
- the patient read-only message and the switchable modules `nursing` and `clinical`;
- roles `clinic_manager`, `receptionist`, `doctor`, `nurse`, `pharmacist`, `lab_technician`;
- patient identity (decision 21, changed 2026-12-09): `patient_accounts`, `patient_account_otps`,
  `patient_account_sessions`, `patient_account_clinics`. OPR data that spans hospitals inside OPR
  (one patient, several hospitals, ADR 0009), so it can be separated together with the clinical
  records.

**Web app:**

- **HRS:** attendance, leave, payroll, employees, org-structure, tasks, claims, requests, messages,
  approvals, people dashboards.
- **OPR:** clinic, patients, ipd, billing, pharmacy, lab, nursing, clinical, intelligence, clinical
  dashboards.
- **Shared:** auth, users, branches, audit, agreements, dashboard, system status, owner-dashboard frame.
- **Split:** the messaging settings page. The WhatsApp channel goes to OPR; the employee sign-in code
  fallback goes to HRS.

## 6. Target structure

Same repository, one API process, one database, one deployment.

```text
apps/api/src/
  core/                   unchanged
  integrations/           unchanged (+ the generic code-delivery helper)
  shared/                 authentication, organizations, branches, staff-access, audit,
                          subscriptions, agreements, platform, dashboard composer
  products/
    registry.js           [hrs, opr]   ← the only shared file a new product touches
    hrs/  product.js  index.js  routes.js  permissions.js  modules/…
    opr/  product.js  index.js  routes.js  permissions.js  modules/…
  db/migrations/          ONE folder, unchanged history; new files named <date>_<product>_<what>.js

apps/web/src/
  shell/                  layout, auth, menu engine, route engine, product visibility
  shared/                 components, lib, shared features
  products/
    registry.js
    hrs/  manifest.js  routes.jsx  features/…
    opr/  manifest.js  routes.jsx  features/…
  patient/  platform/     stay separate apps
```

Product codes in the database (`SUNTEK_MGT`, `SUNTEK_OPS`) do not change. Folders use `hrs` and `opr`.

### The product manifest: small and declarative (decision 22)

`product.js` holds only data. `index.js` exports the product's functions under fixed names. The registry
loads both and checks their shape at startup and in tests.

| Item                                                             | Kind                | OPR example                                                    | Replaces                                                   |
| ---------------------------------------------------------------- | ------------------- | -------------------------------------------------------------- | ---------------------------------------------------------- |
| `code`, `key`, `label`                                           | data                | `SUNTEK_OPS`, `opr`, `Suntek-OPR`                              | Literals in shared code (P1), gate label (P2)              |
| `legacyRootMount`                                                | data                | `true` for HRS and OPR only                                    | The `if` blocks and the fixed `PRODUCT_MODE` list (P3, P4) |
| `permissions`, `roles`                                           | data                | OPR permissions and six roles, with globally unique names      | One `permissions.js` (P5)                                  |
| `switchableModules`                                              | data                | `nursing`, `clinical` and their permissions                    | `GATED_MODULES` in shared code (P7)                        |
| `createRouter(deps)`                                             | function            | Today's `createOpsRouter`; the registry wraps it with the gate | Hand mounting (P3)                                         |
| `createServices(deps)`                                           | function            | The patient notifier, the WhatsApp processor                   | Shared bootstrap building OPR services (P12)               |
| `jobs`                                                           | function list       | The WhatsApp retry sweep                                       | Jobs started by hand (P10, J1)                             |
| `authContext(trx, auth)`                                         | function            | Nothing for OPR; HRS adds the employee record                  | `employees` reads in shared sign-in (C2)                   |
| `usage(trx, orgIds)`                                             | function            | Count of active patients, numbers only                         | Counts in the platform console (C6)                        |
| `dashboardSections`                                              | function list       | Clinic analytics                                               | Product code in shared `analytics` (C3)                    |
| Web: `nav`, `routes`, `firstPage`, `dashboardCards`, `roleViews` | data and components | OPR menu and pages                                             | Path lists and three route trees (P8, W1)                  |

There is no `tables` field. Table ownership comes from which product's migration created the table
(test rule 2).

### Rules enforced by tests

1. **Imports, API and web.**
   - A product imports only `core`, `integrations`, `shared` and itself; `shared` imports no product.
   - The check follows the resolved import graph, including re-exports and `import()`, and forbids
     shared files that re-export product code.
   - Products may not import `withSystem`. A product that needs a lookup before a tenant is known calls a
     named system lookup in `shared/system-lookups.js` (for example: organization by slug, WhatsApp
     channel by phone-number ID, queue entry by tracking code, active organizations for a job). Each
     lookup returns only the fields it needs. Adding one needs the owner's review. Today seven modules
     call `withSystem` directly (`clinic`, `patients/portal`, `patient-accounts`, `whatsapp`,
     `reminders`, `retention`, `employee-login`); M1a lists them as dated exceptions and M4 replaces
     them with lookups.
   - Each named lookup is listed with its exact query, the fields it returns and its callers, and has
     a test that it returns nothing more. Lookups run inside routes that already have their own rate
     limits.
2. **Tables.**
   - Ownership is derived from the migrations: the product whose migration file created the table, or
     a shared list for the foundation tables. It is not taken from manifest declarations.
   - Every SQL table name in product code (query builder calls and raw SQL strings) is checked against
     it.
   - Allowed exceptions are listed with a date and a reason (today: C1 only, after M5); adding one
     needs the owner's approval.
   - Seeds, test helpers and e2e builders are scanned too. The few that set up several products on
     purpose are named exceptions.
   - Known limit: a table name built at runtime from variables can't be checked, so a test forbids
     that pattern.
3. **Registry complete.**
   - Every registry entry has a router that really mounts routes, at least one role, a `products` row,
     its modules in `product_modules`, and a non-empty test folder.
   - Every `products` row is in the registry or marked `planned`.
   - The API and web registries name the same products.
4. **Routes.**
   - Snapshot of every method and URL, with its guard and product gate.
   - Only HRS and OPR may also answer at the root and the declared `/mgt` and `/ops` aliases.
   - Every route records its class: staff, patient public, signed webhook or platform (decision 22).
   - OpenAPI ratchet: the list of routes missing from `docs/openapi/healthos.yaml` may only shrink, and
     every new product route must be documented. (`contract.test.js` already checks the other
     direction.)
   - New rate limiters use the prefix `<product key>:` (decision 31).
   - A new product answers only under `/api/v1/<key>/`, and no two products answer the same method
     and path.
   - Every route of a product carries its product gate.
5. **Web page permissions.** One test table lists every page with its required permission and product.
   Each build (combined, HRS only, OPR only) is checked against it, including opening the page directly
   by URL and with a module switched off.
6. **Proof product.** A tiny fictional product that exists only in the test suite. It adds one table
   with RLS, one route, one role and one menu item through product-owned files and one registry entry.
   If adding it ever needs another change, the test fails.

## 7. Phases

Each phase is one or more pull requests into `qa`. The app stays runnable throughout, and every
existing test suite must stay green:

| Suite            | Tests today     |
| ---------------- | --------------- |
| API unit         | 314             |
| Web              | 299             |
| Integration      | 551             |
| e2e              | 35              |
| pgTAP            | 30              |
| Contract and ZAP | must stay green |

Where a phase says "no behaviour change", those unchanged suites, plus the snapshots from M1, are the
proof. A snapshot proves "unchanged", not "correct": any change to a snapshot needs a reviewed diff in
the PR.

| Phase   | PRs | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Behaviour change                                                          | Done when                                                                                                                                                                                                                                                    |
| ------- | --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **M0**  | 1   | ADR 0012 "Product registry and boundaries" (replacing the unadopted proposal 0012). Update `docs/architecture/README.md`, `PROJECT_CONTEXT.md` and `roadmap.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | None (docs)                                                               | The owner approves the ADR                                                                                                                                                                                                                                   |
| **M1a** | 1   | **Guard rails.** Rules 1 and 2 (imports, tables, `withSystem`) with today's couplings as dated exceptions; snapshots of all routes with their class (K1), all audit action names (K3) and the role-to-permission sets; a table-driven test of every route class against every subscription state (bought and active, never bought, cancelled, expired or suspended read-only, missing catalog row, database error), asserting no write on any denied or failed case; WhatsApp tests for invalid signature, unknown channel, duplicate message and tenant mismatch (K2); cross-organization and cross-branch tests for 12 named high-risk routes (payroll, patients, users, roles, attachments, visits); the OpenAPI ratchet; a database-object inventory generated from PostgreSQL itself (tables, foreign keys, functions, triggers, policies, sequences, views, with their dependencies). Nothing moves | None                                                                      | Tests pass on today's code; a deliberately added cross-import, cross-table read, renamed route or renamed audit action fails them                                                                                                                            |
| **M1b** | 2   | **Safety fixes.** PR 1: the gate refuses a product missing from the catalog on staff, patient and WhatsApp paths with 503 `PRODUCT_NOT_CONFIGURED` and an error log; a database error is not turned into "allowed" (G1, decision 13); dead code removed (D1); CI comment fixed (D3). PR 2: **the leak fix.** One function computes effective permissions; permissions of roles whose product is not used are switched off on every request; the role list and every assignment path (create, replace, invite) accept only roles of used products (R1, decision 12); `/auth/me` lists used products only (R2, decision 23)                                                                                                                                                                                                                                                                                 | G1: none for existing products. R1, R2: yes                               | Missing-row and database-error tests on all three paths; for R1: HRS-only and OPR-only organizations, an existing Clinic manager assignment in an HRS-only one, mixed shared and product roles, branch scope, cancel and re-subscribe, every assignment path |
| **M2a** | 1   | **API registry, mounting.** Manifests point at today's modules. Routers are mounted from the registry, which applies the check of each route's class (decision 22). `PRODUCT_MODE` values, gate label, services (P12) and jobs come from the registry (P2–P4, P10, J1). An unknown mode refuses to start                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | J1 only when `PRODUCT_MODE` is not `all`                                  | Route snapshot unchanged; per-mode tests show no other product's routes, services or jobs are built                                                                                                                                                          |
| **M2b** | 1   | **Role files split per product** (P5). Behaviour already fixed in M1b                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | None                                                                      | Role-permission snapshot unchanged                                                                                                                                                                                                                           |
| **M2c** | 1   | **Per-product hooks.** HRS adds its own part to the signed-in context (C2). Analytics sections move into their products with URLs unchanged (C3). Usage counts come from products (C6). Each hook has a time limit (proposed 2 s); one that fails or times out returns `unavailable` for its own section only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | None                                                                      | Snapshots unchanged; tests where one product's section throws or is slow                                                                                                                                                                                     |
| **M3a** | 1   | **Roles catalog migration** (decision 15)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | None                                                                      | Migration tested up and down on a database holding every current role; catalog compared with code role by role; pgTAP passes; staging row counts and validate time in the PR                                                                                 |
| **M3b** | 1   | **Module-switch migration** (decision 15)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | None                                                                      | The same, with both switches on and off; an orphan row and a wrong product/module pair must abort; turning `switchable` off while a switch is on must fail; no row still means off; `down` tested with populated rows                                        |
| **M4**  | ~6  | **Move the API folders** with `git mv`, one module family per PR: shared; HRS people and payroll; HRS tasks, messages, reminders and retention (C4, C5); OPR clinic, patients and WhatsApp; OPR hospital modules; analytics sections. Renames, import lines, and direct `withSystem` calls replaced by named lookups (rule 1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | None                                                                      | Route and audit snapshots unchanged; importing any module starts nothing (no timers, no database calls); startup smoke test per mode; all suites green; each PR can be reverted alone                                                                        |
| **M5**  | 1   | **Employee sign-in becomes an HRS sign-in method** (C2, decision 3). Before merge: count employee code sign-ins in the last 90 days, from audit logs on staging and production, for organizations without HRS. If any exist, the owner decides first                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Yes: see decision 3                                                       | The C2 exception is removed from the table test                                                                                                                                                                                                              |
| **M6a** | 1   | **Web page-permission table** (rule 5) from today's code, with my choice where the three apps differ (decision 11). Each page has its view permission and the permission of each action on it. Tests only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | None for the deployed combined app, except pages corrected by decision 11 | Every page and action is in the table; every build is checked, by direct URL too                                                                                                                                                                             |
| **M6b** | 1   | **Shared shell** (layout, error page, redirects), no route changes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | None                                                                      | Screen tests and e2e green                                                                                                                                                                                                                                   |
| **M6c** | 1   | **Web registry** for menus, first pages and product visibility (P1, P8)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | None                                                                      | Screen tests and e2e green                                                                                                                                                                                                                                   |
| **M6d** | 2   | **Page routes from manifests:** one PR for HRS, one for OPR. Old `MgtApp` and `OpsApp` trees stay until both are verified. Mixed features split                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | The HRS-only and OPR-only builds follow the table                         | Rule 5 green for all three builds                                                                                                                                                                                                                            |
| **M6e** | 1   | **Remove the old route trees** (W1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | None                                                                      | Rule 5 and e2e green                                                                                                                                                                                                                                         |
| **M6f** | 1   | **Builds, test lists and the CI matrix come from the registry** (P9)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | None                                                                      | `qa:check-tests` reads the registry                                                                                                                                                                                                                          |
| **M7**  | 1   | **Platform console says "client"** (D4)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Console wording only                                                      | Owner reviews screenshots                                                                                                                                                                                                                                    |
| **M8**  | 1   | **Proof product** (rule 6) and the guide `docs/architecture/adding-a-product.md`. The proof product lives only in the test suite, with a test-only migration folder; a test checks the production registry and catalog don't contain it. **It must also run alone in its own process** (`PRODUCT_MODE=<proof>`). Real separate API processes run one per product side by side, and a path-to-product map generated from the route snapshot is checked for every method and path, including root aliases, the WhatsApp webhook and shared routes (decision 25). The guide has the checklist for a new product and section 14                                                                                                                                                                                                                                                                               | None                                                                      | Proof product passes with all products in one process **and** alone; the side-by-side and route-map tests pass; guide reviewed                                                                                                                               |

What decision 15 means for the two M3 migrations:

- **Roles (M3a):**
  - A new table `roles` (`code` unique across all products, `product_id` empty for shared roles) is
    filled with all 15 current roles. The seed is generated from `permissions.js`, and a test compares
    catalog and code role by role.
  - The migration then checks that every stored `user_role_assignments.role_key` exists in it, and
    aborts before any change if one doesn't.
  - The old CHECK is replaced by a foreign key `role_key → roles.code`, added `NOT VALID` and then
    validated. Assignments get no `product_id` column: the role's product is fixed in `roles`, and a
    copied column could disagree with it (decision 15).
  - Its `down` restores the latest CHECK list (all 15 roles) and refuses to run if a role outside that
    list is in use. **Once such a role is assigned, M3a is forward-only.**
  - Rolling back the app after M3a does not roll back the schema: the old app works with the catalog
    (it only reads `role_key`). Once forward-only, a problem is fixed by a new migration.
- **Module switches (M3b):**
  - `product_modules` gets `UNIQUE (product_id, code)` and a `switchable` flag, set for `nursing` and
    `clinical`.
  - `organization_module_switches` gets `product_id NOT NULL`, filled from the existing rows. Orphan or
    duplicate rows abort the migration before any change.
  - A composite foreign key `(product_id, module_code)` points at that unique key, with no cascade;
    "no row means off" is kept.
  - A trigger refuses a switch row for a module that is not `switchable`. `switchable` cannot be turned
    off while any organization has that switch on.
- **Both migrations:**
  - set `lock_timeout` and `statement_timeout`, so a blocked migration fails fast instead of holding
    the API down;
  - never use `CASCADE`;
  - are rehearsed on staging with the sample data first.

About 28 pull requests in all. M4 and M6d are the large, mechanical ones. After M8, retail or factory
starts like any product: requirements first, then its own phases.

### M7 notes (2026-12-12)

- The platform console says "client" for an organization (list, onboarding form, detail page,
  product status help), since a client can be an HRS-only company. The API's platform error
  messages say "Client not found" and "This client code is already used"; error codes are
  unchanged.
- Kept as "hospital", where it is right: the module switches card (nursing and consultation
  notes are Suntek-OPR modules), the Suntek-OPR product description, the patient site and the
  OPR module refusal message.
- Console URLs are unchanged (`/platform/hospitals/:id`): recorded test fixtures and any saved
  links use them, and nobody reads the URL as wording.

### M3 notes (2026-12-09)

- Migrations 41 (`shared_roles_catalog`) and 42 (`shared_module_switch_catalog`), in one pull request
  to save CI minutes. The catalog has **14** roles, not 15: the code (`src/products/roles.js`) has
  14 role keys, and the migration-36 CHECK list has the same 14.
- `UNIQUE (product_id, code)` on `product_modules` already existed (migration 21).
- Changing `switchable` is refused outside system mode, because the check that no hospital has the
  module on must read every organization's switches.
- Tested in `tests/integration/catalog-migrations.test.js` on a throwaway database holding every
  role and both switches. Not yet rehearsed on staging (no staging server is configured).

### M8 notes (2026-12-12)

- One catalog list: `CATALOG_ENTRIES` in `apps/api/src/products/catalog.js` holds each product's
  data and its permissions and roles; the registry loads its code from
  `src/products/<key>/index.js` (data only: the web image builds read this file). `roles.js` and
  `registry.js` read it (the registry with a top-level `await`), and so does the test helper
  `tests/helpers/ownership.js`. A new product adds its catalog entry and one loader line in
  `registry.js` (`LOADERS`), and edits no other shared API file or test list. The catalog imports
  no product code, not even lazily: `vite.config.js` reads it through `scripts/products.js`, and the
  web image's build has no API code (a lazy import there broke the image build; a test guards it).
- Proof product (rule 6): `apps/api/tests/proof-product/` (product, permissions, router, and a
  migration with a `products` row, a role and an RLS table, applied with its own migration table
  and reverted after the test). `tests/integration/proof-product.test.js` runs it with all products
  and alone: its route only under `/api/v1/proof`, tenant isolation, an unsubscribed client gets
  `ROUTE_NOT_FOUND`, its role is assigned through the normal users API and gives nothing outside
  it, and the alone process serves the shared routes but no HRS, OPR or platform route.
  `tests/product-registry.test.js` checks the production catalog, modes, registry and roles never
  contain it. On the web, `src/products/proof-product.test.js` adds its manifest to the generated
  list and checks its menu item follows the same visibility and build rules.
- Path-to-product map (decision 25): `tests/integration/route-map.js` builds it from the route
  snapshot. `tests/integration/side-by-side.test.js` starts real `mgt`, `ops` and `platform`
  processes and sends every route in the snapshot (root paths, aliases, the WhatsApp webhook,
  shared routes) to each; a process answers exactly the routes the map gives it. The first run
  showed that `/api/v1/branches` is mounted three times (shared, and again by HRS and OPR), so the
  snapshot tags it `hrs+opr` although every process serves it; the map now treats a path mounted
  more often than its owners as shared too. Not changed here: whether HRS and OPR still need their
  own `/branches` mounts (the shared one answers first).
- Guide: `docs/architecture/adding-a-product.md` (checklist and the section 14 summary).

### M6f notes (2026-12-12)

- One list for tooling: the API product catalog (`apps/api/src/products/catalog.js`, data only).
  `scripts/products.js` reads it; a product's `mode` names its API process, its web build and its
  unit-test domain.
- CI: the unit-test domains and the web surfaces to build are a matrix computed from it in the
  lint job (`node scripts/products.js matrix`), not hand lists. `npm run build:all` builds every
  surface from it; the per-product `build:mgt` and `build:ops` scripts are gone
  (`node scripts/products.js build <surface>` builds one).
- Web: `vite.config.js` generates the product list from the catalog (`virtual:web-products`,
  each `src/products/<key>/manifest.js`, and `virtual:web-routes`, each `routes.jsx`). A product's
  own build gets only that product, so it no longer bundles the other product's pages (1072 KB
  and 1024 KB of assets, from 1308 KB after M6e). The web registry no longer lists products by
  hand; a test checks the web manifests match the catalog.
- Test lists: which domain a test file belongs to stays a per-file choice in `package.json` (many
  tests in shared folders test a product's screens). `qa:check-tests` now takes the domains from
  the catalog, and fails if a domain has no `test:<domain>` script in the root or either workspace,
  or a product has no web `manifest.js` or `routes.jsx`.

### M6e notes (2026-12-12)

- `mgt/MgtApp.jsx`, `mgt/MgtLayout.jsx`, `ops/OpsApp.jsx` and `ops/OpsLayout.jsx` are removed.
  The HRS-only and OPR-only builds run the same staff app as the deployed one (`App build="mgt"`
  or `"ops"`), with only their product's pages and the shared ones; pages, guards, menu and first
  page come from the registry and the page-permission table, so the three builds can't drift
  apart again (W1).
- Each manifest names its build (`build`) and its look there (`shell`: name badge, menu label,
  header tagline, and for OPR its no-access text), so the single-product builds keep their name
  and flat menu. Shared pages are listed in `apps/web/src/products/routes.js`.
- What changes in the two single-product builds (not deployed): their menus use the registry's
  labels and rules ("Loans & advances" for "My financial requests", "Analytics" for "Workforce
  analytics"; "Users & roles" shows with `users.manage`, the page still opens with `users.read`);
  the separate "Dashboard" and "Clinic overview" items are gone, and the first page follows the
  same rule as the deployed app (a payroll manager lands on Payroll, a pharmacist on the pharmacy).
- Known cost: the two single-product builds now include every product's pages (1308 KB of assets
  each, from 1048 KB and 960 KB). M6f, which makes builds from the registry, loads only the
  build's products. The patient site is unchanged (556 KB).

### M6d notes (2026-12-12)

- Each product lists its pages as `{ path, Page }` in `apps/web/src/products/<key>/routes.jsx`.
  `apps/web/src/shell/product-routes.jsx` turns them into routes, and the guard of each page is
  its row in the M6a page-permission table, so the table is the only place that says who may open
  a page. The combined app builds its product routes this way; the HRS-only and OPR-only trees
  stay as they are until M6e.
- Two pull requests: HRS pages first, then OPR pages. After both, the combined app's route tree
  holds only shared pages and the public pages.
- Mixed features: after M6c the shared folders `analytics`, `dashboard`, `role-analytics` and
  `integrations` import no product code. They are views across products (owner and role
  dashboards; `/messaging` holds both WhatsApp setup and the employee sign-in code setting), so
  they stay shared and are not split.

### M6c notes (2026-12-12)

- The web registry is `apps/web/src/products/registry.js`, with one manifest per product in
  `apps/web/src/products/<key>/manifest.js`: its pages (`paths`), menu items (group and order),
  first-page candidates, approval sources, menu badges, header items and owner dashboard cards.
  The menu, first page, product visibility, header, "Waiting for me" and the owner dashboard read
  products only through it. No menu item, first page or wording changed.
- Small shared helpers moved out of product folders: dates to `lib/dates.js`, the approvals count
  hook to `shell/use-approvals.js`. The web boundary test has no exceptions left; the registry is
  the only shared file that names every product (besides the route trees, until M6d).
- `src/products/registry.test.js` checks that every page in the M6a table belongs to the product
  whose manifest lists it, and that every menu item a manifest adds is one of its pages.

### M6b notes (2026-12-11)

- `apps/web/src/shell/` (the target folder in section 6): `ProductLayout.jsx` (the menu, header and page of a single-product
  build, used by the HRS-only and OPR-only builds) and `guards.jsx` (page guard, no-access page,
  sign-in and forced password change), used by all three builds. No route, menu or wording
  changed; the OPR-only build keeps its own no-access text.

### M6a notes (2026-12-11)

- The table is `apps/web/src/app/page-permissions.js`; rows where the builds differed carry a
  `decided` note with the old guards. Only `/branches` and `/users` change who can open a page in
  the deployed combined app: roles with `branches.read` (10 roles) or `users.read` (clinic and HR
  managers) but not the `manage` permission can now open them by URL, read-only, as the API
  already allows. Their menu entries still need the `manage` permission (menus are M6c).
- In the HRS-only build no real role loses a page: every role with `payroll.read` also has
  `payroll.manage`, and the owner and admin hold `employees.read` and `attendance.read`.
- The action check covers `auth.can(...)` in each page's own file, not child components in other
  files.
- **Owner, 2026-12-12:** approved every choice in the table as proposed, including read-only
  `/branches` and `/users` with the `read` permissions.

### M5 notes (2026-12-11)

- Employee sign-in (`employee-sign-in/service.js` and `routes.js`) and the OTP service are built by
  HRS. The C2 table exception and the `api/v1` → HRS `otp` import exception are removed.
- An organization uses HRS when its subscription is visible (not `none` or `cancelled`), as in the
  staff gate; with `ENTITLEMENT_MODE` `log` or `off` the check is skipped, also as in the gate.
- **Before merge (owner):** on staging (production has no data yet), count employee sign-ins in the
  last 90 days for organizations without HRS. Run as the admin database user (RLS bypass):

  ```sql
  SELECT o.slug, count(*) AS sign_ins
  FROM audit_logs a
  JOIN organizations o ON o.id = a.organization_id
  WHERE a.action = 'auth.employee_login'
    AND a.created_at > now() - interval '90 days'
    AND NOT EXISTS (
      SELECT 1
      FROM organization_subscriptions s
      JOIN products p ON p.id = s.product_id
      WHERE s.organization_id = o.id
        AND p.code = 'SUNTEK_MGT'
        AND s.status NOT IN ('none', 'cancelled'))
  GROUP BY o.slug;
  ```

  No rows: merge. Any rows: the owner decides first.

- **Owner, 2026-12-12:** no organization without HRS used employee sign-in; merge approved.

### M4 notes (2026-12-09)

- Six pull requests, stacked in order: M4a shared, M4b HRS people and payroll, M4c HRS tasks,
  messages, reminders and retention, M4d OPR clinic, patients and WhatsApp, M4e the other OPR
  modules, M4f named system lookups. The analytics sections already moved in M2c.
- Semgrep rules select files by path, so each move updated them; the no-`withSystem` rule now
  covers all of `src/products/`.
- **Open follow-up (owner decision 2026-12-09):** `src/shared/system-lookups.js` reads four product
  tables (`queue_entries`, `whatsapp_channels`, `whatsapp_inbound_events` for OPR,
  `claim_attachments` for HRS). It is a recorded table exception. It costs nothing today (the
  queries are the ones the code already ran). When the products are separated into their own apps
  or databases, move each lookup into its product and remove the exception.

### M2c notes (2026-12-09)

- The time limit applies to the `usage` counters only. `authContext` has none: a signed-in request
  without its employee record could pass checks it should fail (employee-only sign-in, department
  scope), so a failing hook fails the request, as a database error does today.
- `dashboardSections` was not needed: each product already mounts only its own analytics routes,
  so the sections moved as plain route files under the product's modules.
- Hooks are called for every product in the registry, whatever `PRODUCT_MODE` the process serves,
  which keeps today's behaviour.

### M1a notes (2026-12-09)

What the M1a tests found on today's code. Each is recorded as current behaviour in a test, so any
change to it is a reviewed diff; none was changed in M1a.

1. **G1 confirmed.** With the product missing from the catalog, staff writes, patient writes and the
   WhatsApp bot are all let through (`product-matrix.test.js`, state "missing catalog row"). M1b
   PR 1 changes those cells to 503 `PRODUCT_NOT_CONFIGURED`.
2. **Patient pages when the hospital product is cancelled or never bought.** Staff get 404, but the
   public clinic page and a signed-in patient's own page still answer 200. Patient writes are
   refused (403), so nothing can be changed. **Answered by the owner (2026-12-09, M1c):** for a
   visitor the hospital is "not on our platform at the moment" (404, the same answer as an unknown
   code, and joining is refused the same way); a patient who already joined keeps the page and
   their history, read-only, with booking hidden (`servicesOpen: false`).
3. **Payroll runs and branch-limited staff.** A run created for the whole organization can be read,
   and deleted while it is a draft, by a payroll manager limited to one branch
   (`cross-boundary.test.js`). **Answered by the owner (2026-12-09, M1c):** a payroll manager is
   limited to branches and handles only those branches' runs; runs for the whole organization and
   payroll configuration that applies to every branch (settings, components, policies, statutory
   rules) are for the owner and admin only. A global payroll role may come later.
4. **Users and branch-limited admins.** An organization admin limited to one branch can rename a
   user of another branch (users have no branch) but cannot change their roles. **Answered by the
   owner (2026-12-09, M1c):** owner and admin cover the whole organization; the API refuses either
   role limited to a branch, and one stored that way earlier grants nothing.
5. **Database error state.** It can't be produced from an integration test without stubbing
   internals, so its test arrives with the fix in M1b PR 1 (decision 13), as a unit test of the gate.
6. Another organization gets 404 on every high-risk route, by root path and by `/mgt` or `/ops`
   alias, and changes nothing. Patients are visible to all branches by decision (PROJECT_CONTEXT).

### M2a notes (2026-12-09)

- **Registry.** `apps/api/src/products/`: `hrs/` and `opr/` each have `product.js` (data: code, key,
  label, error slug, mode, alias path, root mount) and `index.js` (`createServices`, `createRouter`,
  `jobs`). `catalog.js` lists the data (configuration reads it without loading product code);
  `registry.js` adds the functions, checks every entry's shape at startup and builds a mode's
  products. These two files are the only code allowed to import every product.
- **Gate.** The registry wraps the staff sign-in with each product's subscription check, so the
  product routers no longer apply it themselves; the error slug (`suntek-mgt`, `suntek-ops`) comes
  from the product data (P2). Patient website and WhatsApp routes keep their per-request check
  (`productWriteAllowed`); the route snapshot records their guards.
- **Modes.** `PRODUCT_MODE` values come from the catalog (`all`, `mgt`, `ops`, `platform`, unchanged);
  an unknown value stops the process at start. In `mgt`, the OPR notifier and WhatsApp processor
  are no longer built and the WhatsApp sweep never starts; in `ops`, the HRS claim retention and
  task reminders no longer run (J1, P12). The subscription expiry warnings are shared and run in
  every mode. Production runs `all`: nothing changes there.
- **One new import exception:** `api/v1/index.js` → `otp` (employee sign-in through shared `/auth`),
  until M5.

### M2b notes (2026-12-09)

- **Role files per product.** `apps/api/src/products/hrs/permissions.js` and
  `opr/permissions.js` hold each product's permissions and roles (HRS: payroll approval is owner
  only, the payroll manager is branch only; OPR: clinical writing and signing are doctors' only).
  Shared permissions (organization, branches, users, audit log, holidays, owner dashboard,
  agreements) are in `staff-access/shared-permissions.js`; holidays stay shared because every staff
  role reads the calendar. `src/products/roles.js` combines them and refuses a permission or role
  defined twice; `staff-access/permissions.js` keeps its exports and builds the owner and admin
  roles from the combined catalog.
- **No behaviour change.** The role-permission snapshot is unchanged; a test checks that each
  product's roles hold only shared and their own product's permissions, and that every permission
  has exactly one home.

## 8. The archived ADRs 0012–0023

They were proposals (status "Proposed", 2026-11-30) and were never adopted.

| ADR  | Proposal                                      | In this plan                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0012 | Hybrid modular monolith with bounded contexts | **Adopted in spirit, step by step.** Rewritten in M0. Schema per context deferred (0014)                                                                                                                                                                                                                                                                                                                                                                        |
| 0013 | PostgreSQL outbox and job queue               | **Deferred.** The audit envelope is decided now (decision 30). Domain events, and moving audit writes out of the business transaction, are part of the step-4 design. Jobs move into manifests (M2a). Until a worker exists, production runs one API copy (decision 19)                                                                                                                                                                                         |
| 0014 | One database schema and role per product      | **Deferred.** Needs its own design first: database logins and grants, RLS, functions, triggers, `search_path`, and the shared identity schema (section 14b, step 3). M1a's inventory of functions, triggers and policies is the starting list                                                                                                                                                                                                                   |
| 0015 | Global identity                               | **Not now.** This plan doesn't change user keys, email uniqueness or sessions                                                                                                                                                                                                                                                                                                                                                                                   |
| 0016 | Asymmetric tokens with key IDs                | **Security track**                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 0017 | No Kubernetes yet                             | **Agreed**                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 0018 | Build images once, deploy by digest           | **Operations track**                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 0019 | Point-in-time recovery                        | **Operations track; a go-live gate for real data** (decision 20)                                                                                                                                                                                                                                                                                                                                                                                                |
| 0020 | Demo as a configuration overlay               | **Not applicable**                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 0021 | MFA for privileged roles                      | **Security track; a go-live gate for real data** (decision 20)                                                                                                                                                                                                                                                                                                                                                                                                  |
| 0022 | RLS without an app-settable bypass            | **Still true today** (`core/db.js` `withSystem` sets `app.rls_bypass`). **Security track, and a go-live gate for real data** (decision 20): the bypass moves to a separate database login that the app's normal login can't switch on. Meanwhile products use named system lookups only (rule 1). Also for the security track: rate limiting fails open when Redis is down (`core/rate-limit.js`; login has a database lockout, patient codes a database limit) |
| 0023 | Entitlement snapshot and product lifecycle    | **Partly exists.** The fail-closed gate is in M1b; the token snapshot is deferred                                                                                                                                                                                                                                                                                                                                                                               |

## 9. Decisions I took (you can override any of them)

| #   | Question                                                                   | My decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Why                                                                                                                                                                                                                               |
| --- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Folder names vs product codes                                              | Folders `hrs`/`opr`; codes stay `SUNTEK_MGT`/`SUNTEK_OPS`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Codes live in subscriptions, history and accepted agreements                                                                                                                                                                      |
| 2   | Doctors' department (C1, D2)                                               | Keep the foreign key as the only allowed, dated exception; remove the dead code (D1); no clinical-department feature now. Add a test that deleting a department only empties the doctor's department                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | The web never sets it; visits keep their own free-text department. OPR departments would be a feature needing hospital requirements                                                                                               |
| 3   | Employee sign-in with a mobile code (C2)                                   | Becomes an HRS-owned flow (codes, account creation, device, session, audit), offered only while HRS is used by the organization **and** served by the process. Its routes are HRS routes (decision 32). URLs stay `/auth/employee/*`. Every refusal (no HRS, unknown company, unknown number) gives the same status, body and rate limit                                                                                                                                                                                                                                                                                                                                                     | **Behaviour change:** employees of an organization that cancelled HRS, or an API running only OPR, can no longer get a code. Today they can, but then land in an empty app. Employee records are only created through HRS         |
| 4   | Owner dashboard                                                            | One page; each product supplies its own section, which can fail without hiding the others                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Owners of both products want one view                                                                                                                                                                                             |
| 5   | Root paths vs `/mgt` and `/ops`                                            | HRS and OPR keep root paths and both aliases, unchanged. Root paths are reserved. New products answer only under `/api/v1/<key>/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Clients and the Meta webhook use root paths                                                                                                                                                                                       |
| 6   | Global identity                                                            | Not now                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | No business need yet                                                                                                                                                                                                              |
| 7   | Order vs the AI reviews                                                    | **Changed to your proposal:** restructure first (M0–M8), then run the AI reviews on the new structure. Exception: the security review of track E runs before go-live with real data, even if M8 isn't done                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Findings point to files and lines, so after M4 and M6 most would be out of date. On the new structure each fix lands in one product folder. The security fixes already known (G1, R1, R2) are inside M1b, so nothing urgent waits |
| 8   | Demo branches                                                              | No freeze. `demo2` is never touched; `demo_for_oracle` gets no product changes while M4 or M6 is open                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `demo_for_oracle` has had no commits since 2026-12-07 and its tip is already in `main`                                                                                                                                            |
| 9   | Security and operations tracks                                             | Write the security-track plan after this one is approved, then the operations track                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | They matter before real data; folding them in makes this plan too big                                                                                                                                                             |
| 10  | Platform wording                                                           | "Client" in the console; products keep their own words                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | One client can have several products                                                                                                                                                                                              |
| 11  | Web page permissions (W1)                                                  | Each page's guard is the permission its main API call needs (the API is the source of truth), not a copy of any one of today's apps. Where today's apps differ, M6a lists each page with my choice for your review                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Copying the combined app would keep its gaps, such as the missing guard on `attendance/employees/:id`                                                                                                                             |
| 12  | Roles of products an organization doesn't use (R1)                         | Not listed and not assignable. If already assigned, they stay stored but their permissions are switched off while the product is not used, and come back when it is. Shared roles (owner, admin) are unaffected                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Hiding the list alone would keep the leak through shared routes that GPT found. Keeping the rows means a re-subscribed client doesn't have to redo assignments                                                                    |
| 13  | Unknown product in the gate (G1)                                           | A product missing from the catalog gives 503 `PRODUCT_NOT_CONFIGURED` on staff, patient and WhatsApp paths, with an error log. A database error stays an error (500). Neither lets the request through                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | An access check must never fail open, and a configuration mistake must not look like "not subscribed"                                                                                                                             |
| 14  | Jobs and `PRODUCT_MODE` (J1)                                               | A process runs only the jobs of the products it serves; shared jobs always run                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Correct, and no effect in production                                                                                                                                                                                              |
| 15  | Role keys and module switches in the database                              | Catalog tables with foreign keys, as detailed in section 7. Role codes are unique across products. Assignments reference the role and carry no `product_id` of their own. Permissions stay in code, and a test checks code and catalog agree                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Valid values stay enforced by the database, and a new product adds rows in its own migration. A role's product is a fact about the role, so storing it once can't disagree                                                        |
| 16  | Frontend variables                                                         | Keep the two existing ones; add a generic list only when a third site exists                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Neither product site is deployed                                                                                                                                                                                                  |
| 17  | Migrations                                                                 | One folder, unchanged history, one global order; new files carry the product key; a product's migrations come after the migration that creates its `products` row. Only the `migrate` service runs them. Changes are expand-then-contract, so the previous API release still works with the new schema                                                                                                                                                                                                                                                                                                                                                                                       | Moving them would disturb `knex_migrations`; one database means one order                                                                                                                                                         |
| 18  | OTP                                                                        | `otp` belongs to HRS; only the delivery helper (WhatsApp then SMS) moves to `integrations`. Patient sign-in keeps its own SMS codes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Its table is tied to employees; patient sign-in must not change here                                                                                                                                                              |
| 19  | **New:** number of API copies                                              | Production runs one API copy until jobs have their own worker (operations track). The deployment test fails if the Oracle Compose file has more than one API copy and no worker                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | In-process jobs would run twice with two copies                                                                                                                                                                                   |
| 20  | Go-live gates                                                              | Before real patient or employee data: (1) a tested restore meeting **RPO 24 hours and RTO 8 hours** (owner, 2026-12-09): the daily backup is copied off the server (`BACKUP_S3_BUCKET` and `BACKUP_AGE_RECIPIENT` set), and a full restore from that off-server copy onto a fresh server is done, timed and written down. PITR (ADR 0019) comes later, when the targets tighten; (2) MFA for every owner, admin and platform admin, with a written recovery procedure (ADR 0021); (3) the RLS bypass no longer switchable by the app's normal login (ADR 0022); (4) the security review of track E (decision 7). No legal requirement is claimed (LEGAL: TO VERIFY if one is needed)         | A restructuring that touches every tenant needs a proven way back; privileged accounts and the bypass are the biggest risks with health data                                                                                      |
| 21  | **Changed again 2026-12-09 (owner):** public websites and patient accounts | All patient-related information must be separable from HRS in future: clinical records, patient identity, phone numbers, sign-in codes, sessions and hospital links. The patient-account tables (`patient_accounts`, `patient_account_otps`, `patient_account_sessions`, `patient_account_clinics`) are therefore **OPR data** that spans hospitals, no longer shared platform identity. The patient sign-in flow and website code stay in OPR. Clinical records stay OPR tenant data, reached only inside `withTenant`. Whether separation is ever required is open: **LEGAL: TO VERIFY** by a lawyer (legal and contractual requirements). New products get no public website in this plan | The owner wants the option to separate patient data without redesign. HRS never reads these tables today (rule 2 checks it), so the move costs nothing now                                                                        |
| 22  | **New:** manifest size and the gate                                        | Manifests stay small and declarative (section 6). Every route has one of four classes: **staff** (sign-in plus product gate), **patient public** (patient sign-in or none, plus product gate), **signed webhook** (signature plus channel lookup plus product gate), **platform** (platform admin, no product gate). The registry, not the product, applies the check of the class                                                                                                                                                                                                                                                                                                           | A product can't forget the gate, and one generic wrapper would be wrong for public and webhook routes                                                                                                                             |
| 23  | **New:** `/auth/me` (R2)                                                   | Lists only the products the organization uses (visible), unless entitlement is switched off                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | The web app only uses visible products; nothing changes on screen                                                                                                                                                                 |
| 24  | **New:** what product hooks may do                                         | `authContext` gets the caller's tenant transaction. `usage` gets a transaction from the platform and returns counts only. Products never import `withSystem`; they use named system lookups (rule 1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Product code can't widen system access, and every system lookup is listed in one file                                                                                                                                             |
| 25  | **New in version 4:** each product can run alone                           | A product's routes, jobs and services work when it is the only product in a process. **Shared routes (sign-in, users, branches, subscriptions, agreements, audit log) are served by every process**, so a user can sign in through any copy. A separate shared tier comes only at step 4. The registry tests start each product alone; M8 runs real processes side by side and checks the path-to-product map                                                                                                                                                                                                                                                                                | This keeps per-product API scaling a deployment setting rather than a rewrite. The full Caddy/Compose topology is tested when the operations track builds it, not as made-up configuration now                                    |
| 26  | **New in version 5:** who serves shared routes                             | Every product copy (decision 25)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Same code and database; a separate service would be one more thing to run on one VM                                                                                                                                               |
| 27  | **New in version 5:** one user, several organizations                      | Not now: one staff email belongs to one organization (`users_email_unique`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | No business need yet; ADR 0015 stays deferred                                                                                                                                                                                     |
| 28  | **New in version 5:** file storage                                         | New products store objects under `<product key>/<organization id>/…`. Existing keys don't change. Separate buckets and keys come at step 4                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | A prefix is free now and makes a later split possible                                                                                                                                                                             |
| 29  | **New in version 5:** WhatsApp webhook routing                             | The webhook URL never changes. When copies are split, the entry point sends that exact path to OPR copies. Duplicate detection stays in the database                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Simplest; no forwarding service                                                                                                                                                                                                   |
| 30  | **New in version 5, narrowed in 6:** audit envelope                        | Written into ADR 0012 now: every audit entry records product key, organization ID, actor, action and time; new products' action names start with their key. Audit stays one shared log written in the business transaction. Domain events (type, schema version, ordering, replay) and audit after a database split are designed at step 4, not now                                                                                                                                                                                                                                                                                                                                          | Cheap now; a full event contract without a consumer would be guesswork                                                                                                                                                            |
| 31  | **New in version 5:** rate-limit keys                                      | New limiters use `<product key>:` in their prefix. Redis stays shared until measurements say otherwise                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Keeps counters separable later                                                                                                                                                                                                    |
| 32  | **New in version 6:** sign-in routes                                       | `/auth/*` (password sign-in, refresh, sign-out, `/auth/me`, invites) is shared and served by every copy. `/auth/employee/*` is an HRS route: served only where HRS is served, routed to HRS copies                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Removes the conflict between decisions 3 and 25                                                                                                                                                                                   |
| 33  | **New in version 6:** `/auth/me` on any copy                               | The signed-in context is built from the hooks of every product the organization uses, whichever copy answers. Hooks are plain read functions loaded from the registry in every mode; the mode limits only routes, services with side effects and jobs                                                                                                                                                                                                                                                                                                                                                                                                                                        | The same request must give the same answer on every copy                                                                                                                                                                          |
| 34  | **New in version 6:** platform console                                     | `/platform/*` runs in its own copy (`PRODUCT_MODE=platform`) when copies are split; in one process it stays in `all`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | It is shared, low traffic and has its own sign-in and token audience (`platform/index.js:11`)                                                                                                                                     |
| 35  | **New in version 6:** existing rate-limit prefixes                         | Existing limiters keep their names (`login-ip`, `pat-otp-req`, `portal-ip` and the rest); the route snapshot records which product owns each. Only new limiters use `<product key>:`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Renaming would reset counters and gain nothing                                                                                                                                                                                    |

## 10. Risks

| Risk                                                                  | How the plan handles it                                                                                                                                        |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A move silently drops a route, a gate or a permission                 | M1a snapshots (routes with guards and gates, audit actions, role permissions); the registry applies the gate itself; move PRs contain only renames and imports |
| Migration stalls or fails                                             | Short lock and statement timeouts, no `CASCADE`, data checked before constraints, staging rehearsal, a `down` that refuses instead of deleting                 |
| Web page access widens during M6                                      | The page-permission table (M6a) comes before any route moves                                                                                                   |
| Merge pain                                                            | Moves happen only when no other feature branch is open, one module family per PR                                                                               |
| The plan grows into a rewrite                                         | Separate schemas, events, global identity and separate deployments are out (section 8)                                                                         |
| Hidden behaviour change                                               | Only G1, J1, R1, R2, employee sign-in (M5), the web page corrections (decision 11) and M7's wording change behaviour; each has its own tests                   |
| Someone reads "products can be separated" as "products are separated" | Section 14 lists what stays shared and what each later step needs                                                                                              |
| The registry change ships before the leak fix                         | The leak fix is in M1b, before any registry work                                                                                                               |

## 11. Opinion on your order (restructure first, then the AI reviews)

I agree, for three reasons:

1. **The findings would go stale.** Review findings cite files and lines. M4 and M6 move almost every
   file, so most findings from a review run today would point at the wrong place.
2. **Fixes become smaller.** On the new structure, a fix stays inside one product folder, and the
   guard-rail tests show if it leaks.
3. **The review can judge the new boundaries.** The architecture track of the AI review is more useful
   on the finished structure.

Two conditions:

- **Known security problems are fixed inside the restructuring.** G1, R1 and R2 are all in M1b, early,
  so nothing urgent waits for the review.
- **The security review is not postponed past go-live.** If real data goes live before M8, the
  security track of the AI review runs before go-live (decision 7).

## 12. What happens next

1. Approved by the owner on 2026-12-09. The questions in section 15 don't block M0–M1.
2. M0 (ADR 0012 and docs) is the first PR into `qa`.
3. Each later phase starts only after you have merged the one before it.
4. After M8: the AI reviews (`docs/qa/ai-review-prompts.md`) on the new structure, and I check each
   finding against the code.

## 13. Review history, in order

Each version was checked against the code before anything from a review was adopted. "Adopted" always
means "in the plan text"; nothing is implemented yet. The reviews' findings, word for word, and my verdict on each
are in [`multi-product-reviews.md`](multi-product-reviews.md).

### Version 1 → version 2 (my own analysis)

- **Version 1** (draft) mapped the products and found the scattered product knowledge (P1–P12) and the
  hidden couplings (C1–C7). It was replaced, not kept, at your request.
- **Version 2** added the phases M0–M8, the ownership map, the test rules and the first decisions. Its
  weak points, found by the next review: it hid unused roles in the list but left their permissions
  active, the gate failed open for a missing product, and M3 and M6 were too big.

### GPT's review of version 2 → version 3

Review 1 in `multi-product-reviews.md`. I checked each point against the code.

- **Real and adopted:** the role leak through shared routes (an HR-only client could give the Clinic
  manager role and through it read the staff list: R1); the fail-open gate (G1); `/auth/me` listing
  unused products (R2); registry-applied gate; stronger import and table tests; splitting M2, M3 and
  M6; employee sign-in as a behaviour change; a safe `down` for M3.
- **Partly adopted:** table ownership from migrations but no full SQL parser (H-01); new cross-tenant
  tests only for new code (H-04, widened again in version 5); OpenAPI completeness outside this plan
  (B-13, became a ratchet in version 5); refusing `down` (D-12).
- **Not correct:** "372 lines" (it is 371); "nursing and clinical rows missing" (migration
  `20261206000033_hospital_operations_foundation.js:15,18` inserts them); "mgt/ops have page tests"
  (`Surfaces.test.jsx` checks menus only). The all-migrations foreign-key scan (only C1 crosses HRS and
  OPR) was run by me; GPT has not reproduced it, so it stays author-reported.
- **Missing from the version 3–5 crosswalk, added now:** A-02 (the `/mgt` and `/ops` aliases: adopted,
  kept and reserved by rule 4) and B-05 (public sites for new products: resolved by leaving them out
  of scope, decision 21; a later public site needs its own build, domain, CORS and deployment plan).
- **Corrected now:** version 3–5 said seeds and e2e builders are excluded from the table scan (H-07);
  since version 5 they are scanned, with named exceptions.

### Version 4 (your two additions)

Added section 14 (scaling one product alone, and the separation ladder) and decision 25 (each product
runs alone in a process; M8 proves it).

### GPT's review of version 4 → version 5

Review 2 in `multi-product-reviews.md`, with my check.

- **Its main point was right:** section 14 overstated readiness ("Ready", "a list of `ALTER TABLE`",
  "C1 is the last link", "mechanical"). Version 5 rewrote it: each product's API can scale alone, on a
  shared platform.
- **Adopted (23 points):** route classes, fail-closed 503, patient accounts as shared identity, M3
  details, hook time limits, M5 usage count, M6 split, proof product test-only, and the others listed
  in `multi-product-reviews.md`.
- **My own finding:** seven modules that become product code call `withSystem`, so the "no
  `withSystem` in products" rule would have failed in M4. Fixed with named system lookups.
- **Rejected:** `product_id` on role assignments (the role already fixes its product); a full
  Compose/Caddy topology in M8 (it doesn't exist yet).
- **Two of my summaries were wrong, corrected now:**
  - I wrote that GPT claimed "tokens have no audience". Its point was that all copies share one
    signing key and that there is no audience _per product_. Both are true. Issuer and audience are
    checked (`tokens.js:4–5,29–33`), and the shared key is an accepted single trust domain for now
    (security track, ADR 0016).
  - I answered GPT2-F-02 only on the "cached auth" part (roles are reloaded every request,
    `middleware.js:23`). Its other parts (mixed roles, entitlement changes, re-subscription) are
    covered by the M1b tests.

### GPT's review of version 5 → this version 6

Review 3 in `multi-product-reviews.md`. I checked its claims against `main` at `a9d2b46`.

**Confirmed and adopted:**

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

**Partly adopted or not adopted:**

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

**GPT's 12 questions:**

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

## 14. Scaling one product alone, and separating products (rewritten in version 5, corrected in 6)

This section answers two questions:

- Can one product be scaled without the others?
- Can products be separated from each other later?

It also goes into the guide `docs/architecture/adding-a-product.md` in M8.

**Short answer:**

- After this plan, **each product's API can be scaled on its own, on top of a shared platform.**
  The shared platform is PostgreSQL, Redis, file storage, the web build, migrations, sign-in and the
  job worker.
- Separating more than the API is possible step by step, but **each step after step 1 is its own
  design and its own plan.** Version 4 called these steps easier than they are; this version lists what
  each one really needs.

### 14a. Scaling one product without the others

Example: 100 companies use retail, 10 use the hospital product.

**First, a sense of size.** 100 companies is probably small for this design, but that is a guess until
measured: load is set by requests per second, data size and job volume, not by the number of
companies. Measure first, then scale the part that is short.

**When retail does need more capacity**, the same build image runs as several copies, each serving one
product plus the shared routes (decisions 25 and 26):

```text
                         Caddy (one entry point)
         ┌───────────────────────┼──────────────────────────┐
  /api/v1/retail/*        HRS paths (map)            OPR paths (map) + WhatsApp webhook
         │                       │                          │
   API copy ×4             API copy ×1                API copy ×1
   mode=retail             mode=hrs                   mode=opr
         │     shared paths (sign-in, users, …): any copy   │
         └──────────── shared platform (below) ─────────────┘
   PostgreSQL · Redis · file storage · migrate service · one jobs worker
```

**Today versus after this plan:**

| Item                        | Today (`a9d2b46`)                                                                                                              | After this plan                                                                                                       | Still needed before a second copy                                                                      |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| One copy serves one product | Partly: `PRODUCT_MODE` picks routers, but every service and job is built first (`api/v1/index.js:57–107`)                      | Yes: only that product's routes, services and jobs (M2a), proven per mode (M8)                                        | Nothing more                                                                                           |
| Path → product              | Caddy sends all `/api/*` to one `api:4000`                                                                                     | A path-to-product map generated from the route snapshot and tested (M8). HRS and OPR root paths are listed one by one | The Caddy file built from the map (operations track)                                                   |
| Shared routes               | Mounted in every process                                                                                                       | Same, on purpose (decision 26)                                                                                        | Nothing more                                                                                           |
| Sign-in on any copy         | Tokens: HS256, same key, issuer and audience checked (`tokens.js`); sessions and roles read from the database on every request | Unchanged                                                                                                             | Same `APP_SECRET_KEY` on all copies. Key rotation is the security track (ADR 0016)                     |
| Background jobs             | Run inside every API process                                                                                                   | Only the served products' jobs (M2a)                                                                                  | **The jobs worker** (operations track). Until then one API copy only, enforced by a test (decision 19) |
| WhatsApp webhook            | One URL, one process                                                                                                           | Unchanged URL; OPR-owned (decision 29)                                                                                | Caddy sends that exact path to OPR copies                                                              |

**What stays shared after this plan, and what that means:**

| Shared part                                                            | Effect on the example                                                                                | What would separate it, and when                                      |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| PostgreSQL (one database, one login, one pool per copy)                | A retail spike uses the same disk, locks and connections as the hospital                             | Connection limits per copy first; schemas or databases at steps 3–4   |
| Redis (rate-limit counters)                                            | Shared memory and CPU; small load. If Redis is down, limiters let requests through (by design today) | Product prefixes now (decision 31); a separate Redis only if measured |
| File storage (one bucket, one key)                                     | Shared space and credentials                                                                         | Product prefixes now (decision 28); buckets and keys at step 4        |
| Web build (one staff app, one patient site)                            | Scaling API copies doesn't change the web; static files are cheap                                    | Out of scope; a product web build only with a separate team           |
| Migrations (one folder, one order, the `migrate` service)              | A retail migration runs on the same database as the hospital                                         | Expand-then-contract rules (decision 17); split only at step 4        |
| Sign-in, organizations, users, roles, subscriptions, agreements, audit | One control plane for all products                                                                   | Stays shared at every step (one login per client)                     |
| Jobs worker                                                            | One worker for all products                                                                          | Split per product only if measured                                    |

**Starting budget per API copy (owner, 2026-12-09):** about 1 vCPU, 1 GB of memory and at most 5
PostgreSQL connections. These are starting limits for step 2, not permanent ones; they grow with
measured traffic, monitoring and database capacity. Today production runs one API copy that also runs
the jobs (decision 19), with a pool of up to 10 connections (`apps/api/knexfile.js`) and no container
limits; the budget is applied when copies are split, together with a configurable pool size, and the
database's `max_connections` is checked against copies × 5 plus the worker and `migrate`.

So the honest name for step 2 is **independent API scaling with shared platform dependencies.** For
100 retail and 10 hospital clients this is enough. If the database itself becomes the bottleneck, the
next lever is a bigger database server, then step 4.

### 14b. The separation ladder

Each step needs the one before it, and a step is taken only when its trigger actually happens. **Each
step after step 1 is its own plan, with its own approval.**

| Step                      | What is separated                                                                                                                       | Trigger                                                                                                        | What it needs                                                                                                                                                                                                                                                                                                                                                                                                                                      | Status after this plan                                                                                                        |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 1. Code                   | Folders; tests stop products importing each other, reading each other's tables or calling `withSystem`                                  | Always                                                                                                         | This plan, M0–M8                                                                                                                                                                                                                                                                                                                                                                                                                                   | **Done when M8 merges.** It is code ownership, not a data barrier: all products still use one database login                  |
| 2. Processes              | Each product's API runs as its own copies (14a)                                                                                         | One product needs much more capacity, or must not slow another down                                            | The jobs worker; the Caddy file from the path map (product paths, shared paths, `/platform/*`, the WhatsApp webhook, `/auth/employee/*`) tested against real copies; a connection budget (each copy's pool is 10 today, `knexfile.js`, so the total of all copies plus the worker and `migrate` must stay under the database limit); the same token key on every copy                                                                              | **Designed:** the code is ready; the operations work above is not done                                                        |
| 3. Database schemas       | Each product's tables in its own PostgreSQL schema, with a database login per product that can't read other products' tables (ADR 0014) | A contract or audit requires that one product's code technically cannot read another's data, e.g. patient data | Its own ADR covering: a shared schema holding the 23 shared tables (section 5); the classification of patient data (section 15, question 2); product logins and grants; RLS policies, functions and triggers moved with their tables (M1a's inventory); `search_path`; a system login separate from product logins (ADR 0022)                                                                                                                      | **Possible, not simple.** Table ownership is known (rule 2), and the inventory gives the starting list                        |
| 4. Databases              | Each product gets its own database server; the shared platform stays in one                                                             | Very high load on one product, or a requirement to keep patient data physically apart (LEGAL: TO VERIFY)       | Step 3; an outbox and a domain-event contract; audit written by each product and gathered by the platform (today `recordAudit` writes in the business transaction, `audit/index.js`); API calls for every product→platform reference (users, organizations, branches, patient accounts) and for C1; usage and owner-dashboard numbers through product APIs with time limits; storage buckets and keys per product; backup and restore per database | **Possible later.** C1 is the last direct HRS↔OPR business link; the product→platform references are listed in the step-3 ADR |
| 5. Repositories and teams | A product moves into its own repository with its own releases                                                                           | A separate team with its own release schedule                                                                  | Steps 1–4; the shared platform as a versioned library or service; API and event contracts with compatibility rules; the web shell, patient site, environment variables, secrets, Caddy and Compose files, and migrations each with a named owner; CI and on-call per team                                                                                                                                                                          | **A separate project,** not a mechanical move                                                                                 |

**What stays shared at every step:** one sign-in, one organization, one subscription view and one
platform console. A client that buys retail plus HRS keeps one login. This is a deliberate shared
control plane: if it is down, every product is down.

**Limits to know now:**

- **Step 1 alone does not stop a determined bug from reading another product's tables.** Products share
  one database login, and the tests check code, not the database. Until step 3 the barriers are:
  - forced RLS between clients;
  - the table-ownership test (rule 2) and the named system lookups (rule 1);
  - code review.
- **Steps 2–5 need the security and operations tracks:** the jobs worker, token key rotation,
  point-in-time recovery. They are listed in section 8 and are not part of this plan.

## 15. Questions only you can answer (answered 2026-12-09)

1. **Restore targets (decision 20).** RPO 24 hours, RTO 8 hours to start. Daily backups and a
   manually tested restore are enough; more frequent backups and faster restores follow as users and
   the importance of the data grow.
2. **Patient data kept apart.** Not known yet. Design so that all patient-related information can be
   separated from HRS later: medical records, phone numbers, sign-in codes (OTPs), sessions and hospital
   links (decision 21, changed). **LEGAL: TO VERIFY:** a lawyer must check the legal and contractual
   requirements before anyone relies on a reading of them.
3. **Capacity budget.** About 1 vCPU, 1 GB of memory and at most 5 PostgreSQL connections per API copy
   to start (section 14a), raised as traffic, monitoring and database capacity show.

### 15a. Patient data inventory, for a future separation

Where patient-related information lives today (checked 2026-12-09 against the code and the
database-object snapshot):

| Where                                                                                                                                                    | Owner                  | What                                                                                                                                                            |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `patients`, `contact_patient_links`, `consents`, `patient_settings`, `patient_duplicate_flags`, clinical, IPD, lab, pharmacy, nursing and billing tables | OPR (tenant)           | Patient records, contacts and phone numbers, consents, clinical data                                                                                            |
| `patient_accounts`, `patient_account_otps`, `patient_account_sessions`, `patient_account_clinics`                                                        | OPR (across hospitals) | Patient sign-in identity, phone number, sign-in codes, sessions, hospital links. Moved from shared on 2026-12-09                                                |
| `whatsapp_channels`, `whatsapp_conversations`, `whatsapp_inbound_events`, `notification_log`                                                             | OPR (tenant)           | Message metadata and phone numbers; message text is cleared after processing                                                                                    |
| `audit_logs`                                                                                                                                             | **shared**             | For patient actions: record ids, changed field names, consent choices, request types, masked phone numbers, IP address. No names, full numbers or clinical text |
| Logs (pino)                                                                                                                                              | shared                 | Redacted (`REDACT_PATHS`); no OTPs or tokens                                                                                                                    |

**Open for a separation:** the shared audit log is the only shared table holding patient-related
entries. A separation would need either its own audit log for OPR or a copy of those entries moved
with the patient data. This is recorded, not changed. Rule 2 keeps HRS code away from every OPR table
above, so the rest can move without touching HRS.
