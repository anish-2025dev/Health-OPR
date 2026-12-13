/**
 * Migration 41: the roles catalog (multi-product plan M3a, decision 15).
 *
 * `roles`: one row per staff role, with the product it belongs to (`product_id` empty for the
 * shared owner and admin roles). Platform catalog, not tenant data: no `organization_id`, no RLS.
 * What a role may do stays in code (`src/products/roles.js`); the catalog only says which role keys
 * exist and whose they are. A test compares this list with the code role by role.
 *
 * `user_role_assignments.role_key` loses its CHECK list (migrations 1, 19, 26, 36) and gets a
 * foreign key to `roles.code`, added NOT VALID and then validated. Assignments get no `product_id`:
 * the role's product is fixed in `roles`, and a copied column could disagree with it.
 *
 * The migration stops before any change if a stored role key is not in the catalog. `down`
 * restores the latest CHECK list and refuses to run if a role outside it is assigned: once such a
 * role is in use, this migration is forward-only and a problem is fixed by a new migration.
 */
const PRODUCT_CODES = { hrs: 'SUNTEK_MGT', opr: 'SUNTEK_OPS' };

// The 14 roles in code on 2026-12-09, by product (null = shared). Never edited: a later role is
// added by a new migration.
const ROLES = [
  // The order of the migration-36 CHECK list, which `down` restores.
  ['organization_owner', null],
  ['organization_admin', null],
  ['clinic_manager', 'opr'],
  ['receptionist', 'opr'],
  ['doctor', 'opr'],
  ['nurse', 'opr'],
  ['hr_manager', 'hrs'],
  ['payroll_manager', 'hrs'],
  ['department_manager', 'hrs'],
  ['employee', 'hrs'],
  ['team_leader', 'hrs'],
  ['finance_manager', 'hrs'],
  ['pharmacist', 'opr'],
  ['lab_technician', 'opr'],
];
const ROLE_KEYS = ROLES.map(([code]) => code);
const list = (keys) => keys.map((k) => `'${k}'`).join(', ');

/** Fail fast instead of holding the API down behind a lock; see all tenants' rows. */
async function prepare(knex) {
  await knex.raw("SET LOCAL lock_timeout = '5s'");
  await knex.raw("SET LOCAL statement_timeout = '60s'");
  await knex.raw("SELECT set_config('app.rls_bypass', 'on', true)");
}

export async function up(knex) {
  await prepare(knex);

  const unknown = await knex.raw(
    `SELECT DISTINCT role_key FROM user_role_assignments WHERE role_key NOT IN (${list(ROLE_KEYS)})`,
  );
  if (unknown.rows.length > 0) {
    throw new Error(
      `Role keys not in the catalog: ${unknown.rows.map((r) => r.role_key).join(', ')}; migration 41 changed nothing`,
    );
  }
  const products = await knex('products')
    .whereIn('code', Object.values(PRODUCT_CODES))
    .select('id', 'code');
  const productId = Object.fromEntries(products.map((p) => [p.code, p.id]));
  for (const code of Object.values(PRODUCT_CODES)) {
    if (!productId[code])
      throw new Error(`Product ${code} is missing; migration 41 changed nothing`);
  }

  await knex.raw(`
    CREATE TABLE roles (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      code        text NOT NULL UNIQUE CHECK (code ~ '^[a-z][a-z0-9_]{1,40}$'),
      product_id  uuid REFERENCES products (id),
      created_at  timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX roles_product_idx ON roles (product_id);
  `);
  await knex('roles').insert(
    ROLES.map(([code, product]) => ({
      code,
      product_id: product ? productId[PRODUCT_CODES[product]] : null,
    })),
  );

  await knex.raw(`
    ALTER TABLE user_role_assignments DROP CONSTRAINT user_role_assignments_role_key_check;
    ALTER TABLE user_role_assignments ADD CONSTRAINT user_role_assignments_role_key_fkey
      FOREIGN KEY (role_key) REFERENCES roles (code) NOT VALID;
    ALTER TABLE user_role_assignments VALIDATE CONSTRAINT user_role_assignments_role_key_fkey;
    CREATE INDEX ura_role_key_idx ON user_role_assignments (role_key);
  `);
}

export async function down(knex) {
  await prepare(knex);
  // Never delete role assignments to make a rollback pass.
  const outside = await knex.raw(
    `SELECT role_key, count(*)::int AS n FROM user_role_assignments
     WHERE role_key NOT IN (${list(ROLE_KEYS)}) GROUP BY role_key`,
  );
  if (outside.rows.length > 0) {
    throw new Error(
      `Roles outside the migration-36 list are assigned (${outside.rows
        .map((r) => `${r.role_key}: ${r.n}`)
        .join(', ')}); migration 41 is forward-only now`,
    );
  }
  await knex.raw(`
    DROP INDEX ura_role_key_idx;
    ALTER TABLE user_role_assignments DROP CONSTRAINT user_role_assignments_role_key_fkey;
    ALTER TABLE user_role_assignments ADD CONSTRAINT user_role_assignments_role_key_check
      CHECK (role_key IN (${list(ROLE_KEYS)}));
    DROP TABLE roles;
  `);
}
