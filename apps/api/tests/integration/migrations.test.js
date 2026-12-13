import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import knex from 'knex';
import { migrationsDir, testDatabaseUrl } from './test-db.js';

// QA Q4: the Knex migrations themselves (ADR 0005: Knex is the only migration tool). Uses its own
// throwaway database, `<test database>_migrations_test`, so the shared test database is untouched.
const url = new URL(testDatabaseUrl());
url.pathname = `${url.pathname.replace(/_test$/, '')}_migrations_test`;
const dbName = url.pathname.slice(1);
const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.js'));

let db;

/** Everything a migration can create, in a stable text form, so two schemas can be compared. */
async function schemaSnapshot() {
  const rows = async (sql) => (await db.raw(sql)).rows.map((r) => Object.values(r).join(' | '));
  return {
    columns: await rows(`
      SELECT table_name, column_name, data_type, is_nullable, coalesce(column_default, '')
      FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1, 2`),
    constraints: await rows(`
      SELECT c.conrelid::regclass::text, c.conname, pg_get_constraintdef(c.oid)
      FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
      WHERE n.nspname = 'public' ORDER BY 1, 2`),
    indexes: await rows(`
      SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1, 2`),
    rowSecurity: await rows(`
      SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY 1`),
    policies: await rows(`
      SELECT tablename, policyname, cmd, coalesce(qual, ''), coalesce(with_check, '')
      FROM pg_policies WHERE schemaname = 'public' ORDER BY 1, 2`),
    triggers: await rows(`
      SELECT c.relname, t.tgname, pg_get_triggerdef(t.oid)
      FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND NOT t.tgisinternal ORDER BY 1, 2`),
    functions: await rows(`
      SELECT p.proname, pg_get_function_identity_arguments(p.oid), md5(p.prosrc)
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' ORDER BY 1, 2`),
  };
}

const publicTables = async () =>
  (
    await db.raw(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`)
  ).rows.map((r) => r.tablename);

/**
 * Drops the throwaway database. `WITH (FORCE)` ends leftover sessions, but the test role is not a
 * superuser and may not end PostgreSQL's own background workers: autovacuum often starts on the
 * new database right after the migrations ("permission denied to terminate process"). A plain DROP
 * makes PostgreSQL stop its autovacuum workers itself, so fall back to that, retrying briefly while
 * the database is still in use.
 */
async function dropThrowawayDatabase(admin) {
  try {
    await admin.raw(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    return;
  } catch (error) {
    if (error.code !== '42501') throw error; // insufficient_privilege
  }
  for (let attempt = 1; ; attempt += 1) {
    try {
      await admin.raw(`DROP DATABASE IF EXISTS ${dbName}`);
      return;
    } catch (error) {
      if (error.code !== '55006' || attempt === 10) throw error; // object_in_use
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}

beforeAll(async () => {
  if (!/^[a-z0-9_]*_migrations_test$/.test(dbName))
    throw new Error(`unsafe database name ${dbName}`);
  const adminUrl = new URL(url);
  adminUrl.pathname = '/postgres';
  const admin = knex({ client: 'pg', connection: adminUrl.toString() });
  try {
    await dropThrowawayDatabase(admin);
    await admin.raw(`CREATE DATABASE ${dbName}`);
  } finally {
    await admin.destroy();
  }
  db = knex({
    client: 'pg',
    connection: url.toString(),
    migrations: { directory: migrationsDir, loadExtensions: ['.js'] },
  });
});

afterAll(async () => {
  await db?.destroy();
  const adminUrl = new URL(url);
  adminUrl.pathname = '/postgres';
  const admin = knex({ client: 'pg', connection: adminUrl.toString() });
  try {
    await dropThrowawayDatabase(admin);
  } finally {
    await admin.destroy();
  }
});

describe('Knex migrations', () => {
  it('every migration file is named <14-digit timestamp>_<name>.js, once each', () => {
    expect(files.length).toBeGreaterThan(0);
    const stamps = files.map((f) => f.slice(0, 14));
    for (const f of files) expect(f).toMatch(/^\d{14}_[a-z0-9_]+\.js$/);
    expect(new Set(stamps).size).toBe(stamps.length);
  });

  it('every migration exports both up and down', async () => {
    for (const f of files) {
      const migration = await import(`${migrationsDir}/${f}`);
      expect(typeof migration.up, `${f} up`).toBe('function');
      expect(typeof migration.down, `${f} down`).toBe('function');
    }
  });

  it('apply all, roll all back to an empty schema, apply again: the same schema both times', async () => {
    const [, applied] = await db.migrate.latest();
    expect(applied).toHaveLength(files.length);
    const first = await schemaSnapshot();
    expect(first.columns.length).toBeGreaterThan(0);

    await db.migrate.rollback(undefined, true); // all batches
    expect(await publicTables()).toEqual(['knex_migrations', 'knex_migrations_lock']);
    const leftovers = await db.raw(`
      SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'`);
    expect(leftovers.rows.map((r) => r.proname)).toEqual([]);

    const [, reapplied] = await db.migrate.latest();
    expect(reapplied).toHaveLength(files.length);
    expect(await schemaSnapshot()).toEqual(first);
  });

  it('running the migrations again changes nothing (deploys are idempotent)', async () => {
    const before = await schemaSnapshot();
    const [, applied] = await db.migrate.latest();
    expect(applied).toEqual([]);
    expect(await schemaSnapshot()).toEqual(before);
  });
});
