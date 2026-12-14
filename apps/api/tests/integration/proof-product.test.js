import path from 'node:path';
import { fileURLToPath } from 'node:url';
import knex from 'knex';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CSRF, addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';
import { testDatabaseUrl } from './test-db.js';

/**
 * The proof product (multi-product plan rule 6, M8). It is added the way the guide
 * (`docs/architecture/adding-a-product.md`) says a real product is: its own files in
 * `tests/proof-product/` (data, permissions and one role, a registry entry with one route, a
 * migration with one table under row-level security) plus one catalog entry. Here the catalog
 * entry is added for this file only; nothing else in `src/` names it. If adding a product ever
 * needs another change, these tests fail.
 */
vi.mock('../../src/products/catalog.js', async (importOriginal) => {
  const catalog = await importOriginal();
  const { default: proof } = await import('../proof-product/catalog-entry.js');
  return { ...catalog, ...catalog.catalogOf([...catalog.CATALOG_ENTRIES, proof]) };
});

const here = path.dirname(fileURLToPath(import.meta.url));
const migrations = {
  directory: path.resolve(here, '../proof-product/migrations'),
  tableName: 'proof_knex_migrations',
  loadExtensions: ['.js'],
};
const NOTES = '/api/v1/proof/notes';

let migrator;
let all;
let alone;
let hrsOnly;
let a;
let b;
let unsubscribed;

const routeMissing = (res) => res.status === 404 && res.body.error?.code === 'ROUTE_NOT_FOUND';

beforeAll(async () => {
  migrator = knex({ client: 'pg', connection: testDatabaseUrl(), migrations });
  await migrator.migrate.latest();
  all = setupTestApp();
  alone = setupTestApp({ PRODUCT_MODE: 'proof' });
  hrsOnly = setupTestApp({ PRODUCT_MODE: 'mgt' });
  a = await createTenant(all.db, 'proof-a', { products: ['PROOF_DEMO'] });
  b = await createTenant(all.db, 'proof-b', { products: ['PROOF_DEMO', 'SUNTEK_MGT'] });
  unsubscribed = await createTenant(all.db, 'proof-none', { products: ['SUNTEK_MGT'] });
  await sys(all.db, (t) =>
    t('proof_notes').insert([
      { organization_id: a.organization.id, body: 'note of A' },
      { organization_id: b.organization.id, body: 'note of B' },
    ]),
  );
});

afterAll(async () => {
  for (const app of [all, alone, hrsOnly]) await app?.db.destroy();
  await migrator.migrate.rollback({}, true);
  // Knex's own bookkeeping tables for the proof migration go too, so the database is as before.
  await migrator.schema.dropTable('proof_knex_migrations');
  await migrator.schema.dropTable('proof_knex_migrations_lock');
  await migrator.destroy();
});

const ownerToken = async (app, tenant) => (await login(app, tenant.owner.email)).token;

describe('proof product, with every product in one process', () => {
  it('serves its route under its own prefix only, to an organization that uses it', async () => {
    const token = await ownerToken(all.app, a);
    const res = await request(all.app).get(NOTES).set(bearer(token));
    expect(res.status).toBe(200);
    expect(res.body.data.map((n) => n.body)).toEqual(['note of A']);
    // No root alias for a new product (plan rule 4).
    expect(routeMissing(await request(all.app).get('/api/v1/notes').set(bearer(token)))).toBe(true);
  });

  it('keeps each organization to its own rows (row-level security)', async () => {
    const res = await request(all.app)
      .get(NOTES)
      .set(bearer(await ownerToken(all.app, b)));
    expect(res.body.data.map((n) => n.body)).toEqual(['note of B']);
  });

  it('does not exist for an organization that does not use it', async () => {
    const res = await request(all.app)
      .get(NOTES)
      .set(bearer(await ownerToken(all.app, unsubscribed)));
    expect(routeMissing(res)).toBe(true);
  });

  it('its role is assigned through the shared users API and grants only its permission', async () => {
    const owner = await ownerToken(all.app, b);
    const created = await request(all.app)
      .post('/api/v1/users')
      .set({ ...bearer(owner), ...CSRF })
      .send({
        fullName: 'Proof Viewer',
        email: `viewer-${b.organization.id.slice(0, 8)}@example.test`,
        roles: [{ role: 'proof_viewer' }],
      });
    expect(created.status, JSON.stringify(created.body)).toBe(201);

    const viewer = await addUser(all.db, b.organization.id, ['proof_viewer'], 'viewer');
    const token = (await login(all.app, viewer.email)).token;
    const notes = await request(all.app).get(NOTES).set(bearer(token));
    expect(notes.status).toBe(200);
    // Nothing of the other products.
    expect((await request(all.app).get('/api/v1/hr/employees').set(bearer(token))).status).toBe(
      403,
    );

    const other = await addUser(all.db, b.organization.id, ['hr_manager'], 'hr');
    const hr = (await login(all.app, other.email)).token;
    expect((await request(all.app).get(NOTES).set(bearer(hr))).status).toBe(403);
  });
});

describe('proof product alone in its own process (PRODUCT_MODE=proof)', () => {
  it('serves its route and the shared routes, and nothing of the other products', async () => {
    // B uses HRS too: the HRS route answers in the all-products process, not in this one.
    const token = await ownerToken(alone.app, b);
    expect((await request(alone.app).get(NOTES).set(bearer(token))).status).toBe(200);
    expect((await request(alone.app).get('/api/v1/auth/me').set(bearer(token))).status).toBe(200);
    expect((await request(alone.app).get('/api/v1/branches').set(bearer(token))).status).toBe(200);
    expect((await request(all.app).get('/api/v1/hr/employees').set(bearer(token))).status).toBe(
      200,
    );
    for (const other of ['/api/v1/hr/employees', '/api/v1/mgt/hr/employees', '/api/v1/patients']) {
      expect(routeMissing(await request(alone.app).get(other).set(bearer(token))), other).toBe(
        true,
      );
    }
    expect(routeMissing(await request(alone.app).get('/api/v1/platform/organizations'))).toBe(true);
  });

  it('is not served by another product’s process', async () => {
    const token = await ownerToken(hrsOnly.app, b);
    expect(routeMissing(await request(hrsOnly.app).get(NOTES).set(bearer(token)))).toBe(true);
  });
});
