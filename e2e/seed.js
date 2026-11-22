#!/usr/bin/env node
/**
 * Prepares the E2E database: drops and recreates `healthos_e2e_test`, applies every migration, then
 * creates one fictional hospital through the real API (in-process), so every validation applies.
 * Run by `npm run e2e` before Playwright starts the servers.
 */
import { rm } from 'node:fs/promises';
import knex from 'knex';
import Redis from 'ioredis';
import request from 'supertest';
import { E2E, apiEnv } from './env.js';

const url = new URL(E2E.databaseUrl);
const dbName = url.pathname.slice(1);
if (!/_test$/.test(dbName)) throw new Error(`Refusing to reset ${dbName}`);

const admin = knex({
  client: 'pg',
  connection: {
    connectionString: Object.assign(new URL(url), { pathname: '/postgres' }).toString(),
  },
});
await admin.raw(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
await admin.raw(`CREATE DATABASE ${dbName}`);
await admin.destroy();

Object.assign(process.env, apiEnv);
const { migrationsDir } = await import('../apps/api/tests/integration/test-db.js');
const migrator = knex({
  client: 'pg',
  connection: E2E.databaseUrl,
  migrations: { directory: migrationsDir, loadExtensions: ['.js'] },
});
await migrator.migrate.latest();
await migrator.destroy();

// Files uploaded by earlier runs.
await rm(new URL('./.uploads', import.meta.url), { recursive: true, force: true });

// Fresh rate-limit counters for this run.
const redis = new Redis(E2E.redisUrl);
await redis.flushdb();
await redis.quit();

const { loadConfig } = await import('../apps/api/src/config/env.js');
const { createApp } = await import('../apps/api/src/app.js');
const { createLogger } = await import('../apps/api/src/core/logger.js');
const { createDb, withSystem } = await import('../apps/api/src/core/db.js');
const { createMemoryStore } = await import('../apps/api/src/core/rate-limit.js');
const { createMemorySms } = await import('../apps/api/src/integrations/sms/index.js');
const { createMemoryWhatsApp } = await import('../apps/api/src/integrations/whatsapp/index.js');
const { createOrganizationWithOwner } =
  await import('../apps/api/src/modules/organizations/index.js');
const { hashPassword } = await import('../apps/api/src/modules/authentication/passwords.js');

const config = loadConfig();
const db = createDb(config);
const app = createApp({
  config,
  logger: createLogger(config),
  db,
  sms: createMemorySms(),
  whatsapp: createMemoryWhatsApp(),
  rateLimitStore: createMemoryStore(),
  checks: {},
});
const api = (token) => ({
  post: (u, b) => request(app).post(`/api/v1${u}`).set('Authorization', `Bearer ${token}`).send(b),
  put: (u, b) => request(app).put(`/api/v1${u}`).set('Authorization', `Bearer ${token}`).send(b),
});
const must = (res, label) => {
  if (res.status >= 300) throw new Error(`${label}: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
};

const passwordHash = await hashPassword(E2E.password);
const { organization } = await createOrganizationWithOwner(db, {
  name: 'E2E Clinic',
  slug: E2E.org,
  owner: { email: E2E.owner, fullName: 'Olivia Owner' },
  branch: { name: 'Main', code: 'MAIN' },
  passwordHash,
});
await withSystem(db, async (trx) => {
  await trx('users').where({ email: E2E.owner }).update({ must_change_password: false });
  const products = await trx('products').whereIn('code', ['SUNTEK_MGT', 'SUNTEK_OPS']).select('id');
  await trx('organization_subscriptions').insert(
    products.map((p) => ({
      organization_id: organization.id,
      product_id: p.id,
      status: 'active',
      reason: 'E2E test organization',
    })),
  );
  const [hr] = await trx('users')
    .insert({
      organization_id: organization.id,
      email: E2E.hr,
      full_name: 'Harish HR',
      password_hash: passwordHash,
      must_change_password: false,
    })
    .returning('id');
  await trx('user_role_assignments').insert({
    organization_id: organization.id,
    user_id: hr.id,
    role_key: 'hr_manager',
  });
});

const login = must(
  await request(app).post('/api/v1/auth/login').send({ email: E2E.owner, password: E2E.password }),
  'owner login',
);
const owner = api(login.accessToken);
const branch = await withSystem(db, (trx) =>
  trx('branches').where({ organization_id: organization.id }).first('id'),
);
must(
  await owner.post('/hr/employees', {
    fullName: 'Esha Employee',
    mobile: E2E.employeeMobile,
    branchId: branch.id,
    joiningDate: '2025-01-01',
  }),
  'employee',
);
must(
  await owner.put('/hr/claims/loan-settings', {
    loans: { enabled: true, hrLimit: '5000000' },
    advances: { enabled: true, hrLimit: '2000000' },
  }),
  'loan settings',
);
const notice = must(
  await owner.post('/privacy/notices', {
    version: 'e2e-1',
    title: 'Privacy notice',
    content: 'Placeholder privacy notice for automated tests only.',
  }),
  'notice',
);
must(await owner.post(`/privacy/notices/${notice.id}/publish`), 'publish notice');

await db.destroy();
process.stdout.write(`E2E database ready: ${dbName} (organization ${E2E.org})\n`);
