# ADR 0012: Product registry and product boundaries

- Status: Accepted
- Date: 2026-12-09
- Plan: [`docs/architecture/multi-product-plan.md`](../architecture/multi-product-plan.md) (version 6,
  approved by the owner on 2026-12-09). Reviews and findings:
  [`docs/architecture/multi-product-reviews.md`](../architecture/multi-product-reviews.md).
- Replaces the proposal of the same number in the archived architecture package
  (tag `archive/claude/elegant-feynman-99xbsu`). That proposal was never adopted.

## Context

One codebase serves two products: Suntek-HRS (HR and payroll, code `SUNTEK_MGT`) and Suntek-OPR
(hospital operations, code `SUNTEK_OPS`), plus the Suntek platform console. More products (retail,
factory) are expected. On `main` at `a9d2b46`, knowledge of the two products is spread across shared
code:

- the `PRODUCT_MODE` list, the gate label and the router mounting;
- one permissions file for every role;
- background jobs started for every product;
- the signed-in context reading the HR `employees` table;
- the analytics and platform usage code.

A third product would have to edit all of these.

The analysis also found security defects that must be fixed before the code is restructured:

- **G1:** the product gate lets a request through when the product is missing from the catalog.
- **R1:** a client that uses only one product can assign another product's role and, through shared
  routes, use its permissions. Example: the Clinic manager role gives `users.read` on the shared staff
  list.
- **R2:** `/auth/me` lists products the client does not use.

## Decision

1. **Modular monolith with a product registry.** The codebase stays one repository, one API image and
   one database. Each product is a folder (`products/hrs`, `products/opr` in the API and the web app)
   with a small declarative manifest. The API and web registries name the products. A new product is
   one entry in each registry plus product-owned files (folders, migrations, tests). It needs no
   product-specific edits to other shared modules.
2. **Ownership.**
   - 19 tables are shared platform tables (18 today, plus `roles` in M3a): identity and access,
     audit, platform console, products and subscriptions, and agreements. Amended 2026-12-09 by the
     owner: patient identity (the four patient-account tables) is OPR data, so that all
     patient-related information can be separated from HRS later (plan decision 21).
   - Every other table belongs to the product whose migration created it.
   - Products import only `core`, `integrations`, `shared` and themselves, and read only their own
     tables plus shared ones.
   - Products never call `withSystem`. Lookups needed before a tenant is known go through named,
     narrow system lookups in `shared/`, each listed with its fields and callers.
   - Tests enforce all of this. Today's exceptions are listed with a date: the doctor → department
     link (C1) and the existing direct `withSystem` calls until M4.
3. **The gate fails closed.**
   - A product missing from the catalog returns 503 `PRODUCT_NOT_CONFIGURED` and logs an error.
   - A database error stays an error.
   - Neither lets the request through.
4. **Permissions of unused products are switched off** on every request, by one function, and
   only roles of used products can be listed or assigned. Stored assignments are kept, so a client who
   subscribes again keeps them.
5. **Route classes.** Every route is one of: staff, patient public, signed webhook, platform. The
   registry, not the product, applies the check that belongs to the class, including the product gate.
6. **Routing and process modes.**
   - HRS and OPR keep their root paths and the `/mgt` and `/ops` aliases. New products answer only
     under `/api/v1/<key>/`.
   - `/auth/*` is shared. `/auth/employee/*` belongs to HRS.
   - A process in a product mode builds only that product's routes, services with side effects and
     jobs, plus the shared routes.
   - `/auth/me` gives the same answer on every process.
7. **Database.**
   - One migrations folder and one global order. Changes are expand-then-contract, so the previous
     release keeps working.
   - Role keys and switchable modules move to catalog tables with foreign keys.
   - Role assignments carry no copied `product_id`.
8. **Audit envelope.** Every audit entry records product key, organization ID, actor, action and time.
   New products' action names start with their key. Audit stays one shared log written in the business
   transaction. Domain events are designed only when a product gets its own database.
9. **Storage and limits.**
   - New products store files under `<product key>/<organization id>/…`.
   - New rate limiters use the prefix `<product key>:`.
   - Existing keys and limiter names do not change.
10. **Scaling and separation are staged, each step with its own plan and trigger:**
    1. code ownership (this plan);
    2. one API copy per product, which needs a jobs worker, Caddy routing and a connection budget
       first;
    3. a schema and database login per product;
    4. a database per product;
    5. a repository per product.

    Until the jobs worker exists, production runs one API copy.

11. **Go-live gates** for real patient or employee data:
    - a tested restore meeting RPO 24 hours and RTO 8 hours (owner, 2026-12-09);
    - MFA for owners, admins and platform admins;
    - the RLS bypass no longer switchable by the app's normal database login;
    - the security review.

## Consequences

- The work runs as phases M0–M8, about 28 pull requests into `qa`, each after the previous one is
  merged. Known security fixes (G1, R1, R2) come first, in M1b, before anything moves.
- Behaviour changes, each with tests:
  - G1, R1 and R2;
  - jobs per process mode (J1);
  - employee mobile-code sign-in offered only to clients that use HRS (M5, after a usage count);
  - web page permissions corrected to match the API (M6);
  - "client" wording in the platform console (M7).
- Code ownership is not a data barrier. All products still share one database login. Patient data is
  not technically kept apart from other products until step 3 or 4, and those happen only if a
  contract requires it (LEGAL: TO VERIFY).
- The database, Redis, file storage, the web build, migrations, sign-in and the jobs worker stay
  shared. Each product's API can be scaled on its own once step 2 is done.
- ADRs 0013–0023 of the archived package stay unadopted. Their disposition is in section 8 of the plan.
