import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import knex from 'knex';
import { migrationsDir, testDatabaseUrl } from './test-db.js';
import { ROLE_KEYS, ROLE_PRODUCTS } from '../../src/modules/staff-access/permissions.js';

// Plan M3a and M3b (decision 15): migrations 41 (roles catalog) and 42 (module switches point at
// the module catalog), run up and down on a database that holds every current role and both
// switches. Uses its own throwaway database, `<test database>_catalog_migrations_test`.
// Fictional data only.
const url = new URL(testDatabaseUrl());
url.pathname = `${url.pathname.replace(/_test$/, '')}_catalog_migrations_test`;
const dbName = url.pathname.slice(1);
const M40 = '20261207000040_organization_module_switches.js';

let db;

/** Drops the throwaway database (see migrations.test.js for why the plain DROP fallback exists). */
async function dropThrowawayDatabase() {
  const adminUrl = new URL(url);
  adminUrl.pathname = '/postgres';
  const admin = knex({ client: 'pg', connection: adminUrl.toString() });
  try {
    try {
      await admin.raw(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
      return;
    } catch (error) {
      if (error.code !== '42501') throw error;
    }
    for (let attempt = 1; ; attempt += 1) {
      try {
        await admin.raw(`DROP DATABASE IF EXISTS ${dbName}`);
        return;
      } catch (error) {
        if (error.code !== '55006' || attempt === 10) throw error;
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
  } finally {
    await admin.destroy();
  }
}

/** Runs `fn` in one transaction with RLS bypassed (system mode), like `withSystem`. */
const sys = (fn) =>
  db.transaction(async (trx) => {
    await trx.raw("SELECT set_config('app.rls_bypass', 'on', true)");
    return fn(trx);
  });

const current = async () => {
  const done = await db('knex_migrations').orderBy('id', 'desc').first('name');
  return done.name;
};
/** Back to migration 40, the schema before M3. */
async function downTo40() {
  while ((await current()) !== M40) await db.migrate.down();
}
const upOne = () => db.migrate.up();

const productId = (trx, code) =>
  trx('products')
    .where({ code })
    .first('id')
    .then((r) => r.id);

/** One organization with a user holding each current role, and both module switches. */
async function populate() {
  return sys(async (trx) => {
    const [org] = await trx('organizations')
      .insert({ name: 'Catalog Test Hospital', slug: `catalog-${Date.now()}` })
      .returning('id');
    for (const role of ROLE_KEYS) {
      const [user] = await trx('users')
        .insert({
          organization_id: org.id,
          email: `${role}-${org.id.slice(0, 8)}@catalog.test`,
          full_name: `Fictional ${role}`,
        })
        .returning('id');
      await trx('user_role_assignments').insert({
        organization_id: org.id,
        user_id: user.id,
        role_key: role,
      });
    }
    await trx('organization_module_switches').insert([
      { organization_id: org.id, module_code: 'nursing', enabled: true, reason: 'Review done' },
      { organization_id: org.id, module_code: 'clinical', enabled: false, reason: 'Review open' },
    ]);
    return org.id;
  });
}

const assignments = () =>
  sys((trx) => trx('user_role_assignments').orderBy('role_key').pluck('role_key'));
const switches = () =>
  sys((trx) =>
    trx('organization_module_switches')
      .orderBy('module_code')
      .select('organization_id', 'module_code', 'enabled', 'reason'),
  );
const constraintDef = (table, name) =>
  db
    .raw(
      `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
       WHERE conrelid = ?::regclass AND conname = ?`,
      [table, name],
    )
    .then((r) => r.rows[0]?.def ?? null);

beforeAll(async () => {
  if (!/^[a-z0-9_]*_catalog_migrations_test$/.test(dbName))
    throw new Error(`unsafe database name ${dbName}`);
  await dropThrowawayDatabase();
  const adminUrl = new URL(url);
  adminUrl.pathname = '/postgres';
  const admin = knex({ client: 'pg', connection: adminUrl.toString() });
  try {
    await admin.raw(`CREATE DATABASE ${dbName}`);
  } finally {
    await admin.destroy();
  }
  db = knex({
    client: 'pg',
    connection: url.toString(),
    migrations: { directory: migrationsDir, loadExtensions: ['.js'] },
  });
  await db.migrate.latest();
  await downTo40();
});

afterAll(async () => {
  await db?.destroy();
  await dropThrowawayDatabase();
});

describe('migrations 41 and 42 on populated data (plan M3a, M3b)', () => {
  let orgId;
  let roleCheckAt40;
  let switchCheckAt40;

  it('up keeps every role assignment and switch, and fills the switch product', async () => {
    orgId = await populate();
    roleCheckAt40 = await constraintDef(
      'user_role_assignments',
      'user_role_assignments_role_key_check',
    );
    switchCheckAt40 = await constraintDef(
      'organization_module_switches',
      'organization_module_switches_module_code_check',
    );
    const rolesBefore = await assignments();
    const switchesBefore = await switches();

    await upOne();
    await upOne();

    expect(await assignments()).toEqual(rolesBefore);
    expect(await switches()).toEqual(switchesBefore);
    const opr = await sys((trx) => productId(trx, 'SUNTEK_OPS'));
    const rows = await sys((trx) => trx('organization_module_switches').pluck('product_id'));
    expect(rows).toEqual([opr, opr]);
    expect(
      await constraintDef('user_role_assignments', 'user_role_assignments_role_key_check'),
    ).toBeNull();
  });

  it('the roles catalog matches the code role by role', async () => {
    const rows = await sys((trx) =>
      trx('roles as r')
        .leftJoin('products as p', 'p.id', 'r.product_id')
        .orderBy('r.code')
        .select('r.code', 'p.code as product'),
    );
    expect(rows).toEqual(
      [...ROLE_KEYS].sort().map((code) => ({ code, product: ROLE_PRODUCTS[code] ?? null })),
    );
  });

  it('only switchable modules take a switch, and only with their own product', async () => {
    const mgt = await sys((trx) => productId(trx, 'SUNTEK_MGT'));
    const opr = await sys((trx) => productId(trx, 'SUNTEK_OPS'));
    const insert = (row) =>
      sys((trx) =>
        trx('organization_module_switches').insert({
          organization_id: orgId,
          enabled: true,
          reason: 'Fictional test',
          ...row,
        }),
      );
    // An OPR module without a per-hospital switch.
    await expect(insert({ product_id: opr, module_code: 'pharmacy' })).rejects.toThrow(
      /no per-hospital switch/,
    );
    // A wrong product/module pair.
    await expect(insert({ product_id: mgt, module_code: 'nursing' })).rejects.toThrow();
    const roleRow = sys(async (trx) =>
      trx('user_role_assignments').insert({
        organization_id: orgId,
        user_id: (await trx('users').where({ organization_id: orgId }).first('id')).id,
        role_key: 'not_a_role',
      }),
    );
    await expect(roleRow).rejects.toThrow(/user_role_assignments_role_key_fkey/);
  });

  it('switchable cannot be turned off while a hospital has the module on, nor outside system mode', async () => {
    const turnOff = (trx, code) =>
      trx('product_modules')
        .where({ code })
        .where('switchable', true)
        .update({ switchable: false });
    // nursing is on for the test hospital.
    await expect(sys((trx) => turnOff(trx, 'nursing'))).rejects.toThrow(/switched on/);
    // Not in system mode: refused even for a module no hospital has on.
    await expect(db.transaction((trx) => turnOff(trx, 'clinical'))).rejects.toThrow(/system mode/);
    // clinical is off everywhere: allowed in system mode (rolled back here).
    await expect(
      sys(async (trx) => {
        expect(await turnOff(trx, 'clinical')).toBe(1);
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
  });

  it('down keeps every row and restores the migration-36 and migration-40 checks', async () => {
    const rolesBefore = await assignments();
    const switchesBefore = await switches();
    await downTo40();
    expect(await assignments()).toEqual(rolesBefore);
    expect(await switches()).toEqual(switchesBefore);
    expect(
      await constraintDef('user_role_assignments', 'user_role_assignments_role_key_check'),
    ).toBe(roleCheckAt40);
    expect(
      await constraintDef(
        'organization_module_switches',
        'organization_module_switches_module_code_check',
      ),
    ).toBe(switchCheckAt40);
  });

  it('down refuses once a role outside the migration-36 list is assigned (forward-only)', async () => {
    await upOne();
    await upOne();
    await sys(async (trx) => {
      await trx('roles').insert({ code: 'fictional_new_role' });
      await trx('user_role_assignments').insert({
        organization_id: orgId,
        user_id: (await trx('users').where({ organization_id: orgId }).first('id')).id,
        role_key: 'fictional_new_role',
      });
    });
    await db.migrate.down(); // 42
    await expect(db.migrate.down()).rejects.toThrow(/forward-only/);
    await sys(async (trx) => {
      await trx('user_role_assignments').where({ role_key: 'fictional_new_role' }).delete();
      await trx('roles').where({ code: 'fictional_new_role' }).delete();
    });
    await downTo40();
  });

  it('up changes nothing when a stored role key is not in the catalog', async () => {
    // A drifted database: the CHECK list is gone and an unknown role is stored.
    await sys(async (trx) => {
      await trx.raw(
        'ALTER TABLE user_role_assignments DROP CONSTRAINT user_role_assignments_role_key_check',
      );
      await trx('user_role_assignments').insert({
        organization_id: orgId,
        user_id: (await trx('users').where({ organization_id: orgId }).first('id')).id,
        role_key: 'fictional_drifted_role',
      });
    });
    await expect(upOne()).rejects.toThrow(/fictional_drifted_role/);
    expect(await current()).toBe(M40);
    expect(await db.schema.hasTable('roles')).toBe(false);
    await sys(async (trx) => {
      await trx('user_role_assignments').where({ role_key: 'fictional_drifted_role' }).delete();
      await trx.raw(
        `ALTER TABLE user_role_assignments ADD CONSTRAINT user_role_assignments_role_key_check ${roleCheckAt40}`,
      );
    });
  });

  it('up changes nothing when a switch names a module of another product', async () => {
    await upOne(); // 41
    await sys(async (trx) => {
      await trx.raw(
        'ALTER TABLE organization_module_switches DROP CONSTRAINT organization_module_switches_module_code_check',
      );
      // `payroll` is an HRS module: a wrong product/module pair for an OPR switch.
      await trx('organization_module_switches')
        .where({ organization_id: orgId, module_code: 'clinical' })
        .update({ module_code: 'payroll' });
    });
    await expect(upOne()).rejects.toThrow(/name no OPR module \(payroll\)/);
    expect(await current()).toBe('20261209000041_shared_roles_catalog.js');
    expect(await db.schema.hasColumn('product_modules', 'switchable')).toBe(false);
    expect(await db.schema.hasColumn('organization_module_switches', 'product_id')).toBe(false);
  });
});
