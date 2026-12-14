# Adding a product

How to add a third product (for example retail or factory) next to Suntek-HRS and Suntek-OPR.
Written in plan M8 (`docs/architecture/multi-product-plan.md`, rule 6, decision 25). The proof
product in `apps/api/tests/proof-product/` and `apps/web/src/products/proof-product.test.js`
follows these steps; if a step stops being enough, those tests fail.

**Before you start:** a new product is a business decision. Agree its code, name, permissions,
roles and tables with the owner first. Patient, payroll or legal rules are never guessed.

## Names

Pick four names and keep them everywhere:

| Name   | Example         | Used for                                                                   |
| ------ | --------------- | -------------------------------------------------------------------------- |
| `code` | `SUNTEK_RETAIL` | The `products` row, subscriptions, `/auth/me` `products`, the web manifest |
| `key`  | `retail`        | Folder names (`src/products/<key>/`), migration file names, test owners    |
| `mode` | `retail`        | `PRODUCT_MODE`, the web build, the `test:<mode>` scripts, the CI matrix    |
| alias  | `/retail`       | The API prefix: `/api/v1/retail/*`                                         |

A new product answers **only under its prefix** (`legacyRootMount: false`). Root paths
(`/api/v1/<thing>`) belong to HRS and OPR for old clients and are not given to new products.

## Checklist

### API (`apps/api`)

1. `src/products/<key>/product.js`: the product's data: `code`, `key`, `label`, `slug`, `mode`,
   `aliasPath`, `legacyRootMount: false`. Copy `tests/proof-product/product.js`.
2. `src/products/<key>/permissions.js`: its permissions and roles (`PERMISSIONS`, `ROLES`), the
   same shape as `src/products/hrs/permissions.js`. Shared permissions are not redefined.
3. `src/products/<key>/index.js` and `routes.js`: the registry entry, with the fixed export names
   `registry.js` checks (`product`, `createServices`, `createRouter`, `jobs`, and hooks such as
   `authContext` and `usage` where needed); copy `src/products/hrs/index.js`. Every handler that reads tenant data
   uses `withTenant` and a `requirePermission` guard; `withSystem` only for pre-tenant lookups
   with a named reason (rule 1).
4. **One entry in `src/products/catalog.js`** (`CATALOG_ENTRIES`): `{ product, access }`, plus one
   line in `LOADERS` in `src/products/registry.js` that imports `./<key>/index.js` (the catalog
   stays data only, because build tools and the web image read it).
   These two lines are the only shared API code a product edits. Product modes, the role list, the
   product gate, the test owners (`tests/helpers/ownership.js`), the CI matrix and
   the web product list all read this list.
5. Migration `src/db/migrations/<timestamp>_<key>_<name>.js` (decision 17: the key in the file
   name makes the product the owner of its tables):
   - insert the `products` row and the product's `roles` rows (`product_id` set);
   - create its tables, each with `organization_id`, forced RLS and the `tenant_isolation`
     policy, like `tests/proof-product/migrations/20990101000001_proof_product.js`;
   - a `down` that removes exactly what `up` added.
6. Tests in `tests/`, and each unit test file in the `test:<mode>` script of `package.json`
   (`npm run qa:check-tests` checks every file is in exactly one list).
7. Update the snapshots on purpose, with the owner's decision written next to them
   (`npx vitest run --config vitest.integration.config.js -u <file>`, only for the files that
   changed because of the product):
   routes, role permissions, database objects.

### Web (`apps/web`)

8. `src/products/<key>/manifest.js`: data and components only (menu items, first pages, header
   items, owner cards, approval sources, badges, `shell`). Copy the OPR manifest's fields.
9. `src/products/<key>/routes.jsx`: `pages` and `publicPages`. Each page needs a row in
   `src/app/page-permissions.js` (product, view rule, actions, builds); a route without a row fails
   the tests.
10. The page rows use the product's build (`builds: ['app', '<mode>']`). The build and the product
    list come from the catalog (`vite.config.js`), so nothing else in shared web code changes.
11. Web tests in the `test:<mode>` script of `apps/web/package.json`, and a root `test:<mode>`
    script that runs both workspaces.

### Checks before the pull request

```bash
npm run lint && npm run format:check && npm run qa:check-tests
```

```bash
npm test && npm run build:all
```

```bash
npm run test:integration --workspace apps/api
```

The product must pass with all products in one process **and alone**
(`PRODUCT_MODE=<mode>`): `tests/integration/proof-product.test.js` shows how. The side-by-side
test (`tests/integration/side-by-side.test.js`) starts one real process per mode and checks every
route in the snapshot against the path-to-product map (`tests/integration/route-map.js`).

## What you get, and what stays shared

- **Scaling the product alone:** run the same image with `PRODUCT_MODE=<mode>` as several copies.
  Each copy serves the product and the shared routes (sign-in, users, branches, subscriptions,
  agreements, audit log), so a user can sign in through any copy. The path-to-product map says
  which process serves which path; the future Caddy file is built from it (operations track).
- **Still shared:** one PostgreSQL database and login, Redis, file storage, the web build that is
  deployed, one migration order, one sign-in, and the jobs (until the jobs worker exists, run one
  API copy only; decision 19).
- **Not a data barrier yet:** products share one database login. Between products the barriers are
  forced RLS between clients, the table-ownership test and code review. Separate schemas or
  databases are later steps, each with its own plan (plan section 14b).

Plan section 14 has the full picture: the scaling example, the starting budget per API copy and
the separation ladder.
