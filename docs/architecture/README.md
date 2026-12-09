# Architecture

How HealthOS is built today. It replaces the separate architecture notes written before the
2026-12-07 release (they remain in git history). Decisions behind it: `docs/adr/`. Tenancy in detail:
[`tenancy-model.md`](tenancy-model.md).

## Shape: one modular monolith, several products

One repository and one Node 22 API (Express 5, ES modules) with React 19 web apps, PostgreSQL 17 and
Redis. The API serves several **products** from one codebase:

| Product                   | Code         | API modules (`apps/api/src/modules`)                                                                                                                                               |
| ------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Suntek-HRS (HR)           | `SUNTEK_MGT` | `hr-*`, `tasks`, `messages`, `org-structure`, `otp`, `device`, `people-analytics` (mounted by `mgt.routes.js`)                                                                     |
| Suntek-OPR (hospital)     | `SUNTEK_OPS` | `clinic`, `patients`, `patient-accounts`, `whatsapp`, `encounters`, `ipd`, `billing`, `pharmacy`, `lab`, `nursing`, `clinical`, `intelligence`, `role-analytics` (`ops.routes.js`) |
| Platform (Suntek console) | n/a          | `platform`, `subscriptions`, `agreements` (`platform.routes.js`)                                                                                                                   |
| Shared                    | n/a          | `authentication`, `staff-access`, `organizations`, `branches`, `audit`, `analytics`, `retention`, `reminders`; plus `src/core`                                                     |

- **Boundaries.** An HR module never imports a hospital module and the reverse;
  `apps/api/tests/product-boundaries.test.js` fails if one does. Shared code lives in `src/core` and the
  shared modules.
- **Product gate.** Each product's routes pass `subscriptions/gate.js`: a product the organization
  never bought or cancelled does not exist for it (404, no menus); a suspended one is read-only.
- **Module switches.** Inside Suntek-OPR, `nursing` and `clinical` are also switched per hospital
  (`subscriptions/modules.js`, migration 40), off until Suntek switches them on.
- **Product registry.** `apps/api/src/products/registry.js` lists the products; each product's
  `product.js` and `index.js` give its data, services, router and background jobs. The registry
  mounts each router (under its alias and at the root paths) and applies the product gate itself.
- **One deployment or several.** `PRODUCT_MODE` (`all`, `mgt`, `ops`, `platform`; values from the
  registry, an unknown one refuses to start) builds only the chosen products' routes, services and
  jobs. Production runs one API in `all`. Running one API copy per product still needs the jobs
  worker and routing work in ADR 0012; see the plan's section 14.

## Request path

`routes → service → repository` in every module (`apps/api/src/modules/README.md`): zod validates the
request at the route, business rules live in the service, SQL in the repository. Every tenant query
filters by the caller's organization **and** runs inside `withTenant(db, organizationId, …)`, which
sets the PostgreSQL row-level-security context, so RLS is the second layer. Expected failures throw
`AppError(status, CODE, message)`; the error middleware renders one envelope with a correlation ID.

## Data

- PostgreSQL only; schema changes only through Knex migrations (`apps/api/src/db/migrations`).
- Every tenant table has `organization_id` (and `branch_id` where it applies) with RLS **enabled and
  forced**; composite keys stop references across organizations.
- Money is `numeric` and moves as strings or integer paise; timestamps are `timestamptz` (UTC).
- Finalized records (approved payroll, approved statutory rules, signed clinical notes, released lab
  results, audit log, payments) are protected by database triggers; corrections are new rows.
- Statutory payroll values and GST rates are effective-dated **data**, never constants.

## Web

`apps/web` builds five surfaces from one codebase: the staff app (`npm run build`) and separate
builds for HR (`build:mgt`), hospital (`build:ops`), the patient website (`build:patient`) and the
Suntek platform console (`build:platform`). Features live in `src/features/<feature>`; data comes
through TanStack Query and `src/lib/api-client.js`. Hiding something in the web app is never access
control: the API checks permission and object ownership on every request.

## Integrations

Every vendor sits behind an adapter in `apps/api/src/integrations/<kind>/` (`sms`, `whatsapp`,
`storage`), so a provider can be swapped without touching the modules.

## Deployment

Oracle Cloud only (`deploy/oracle`): Docker Compose with Caddy (HTTPS, both websites, `/api` proxy),
the API, PostgreSQL 17 and Redis on one VM; a one-shot `migrate` service applies migrations before the
API starts. Staging deploys from `qa`, production from release tags on `main`
(`docs/operations/release-process.md`); guides in `docs/deployment/`.

## Next: more products in the same repository

Approved 2026-12-09: [ADR 0012](../adr/0012-product-registry-and-boundaries.md) and the plan
[`multi-product-plan.md`](multi-product-plan.md) (phases M0–M8). Each product gets its own folder and
manifest in a product registry; tests enforce imports, table ownership, routes and page permissions;
the known permission leak and the fail-open gate are fixed first. The reviews of the plan, their
findings and why earlier versions failed are in [`multi-product-reviews.md`](multi-product-reviews.md).
