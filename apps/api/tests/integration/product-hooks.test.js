import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { PASSWORD, createTenant, setupTestApp, sys } from './helpers.js';
import { hashPassword } from '../../src/modules/authentication/passwords.js';
import { withSystem, withTimeLimit } from '../../src/core/db.js';
import { createMemoryStore } from '../../src/core/rate-limit.js';
import { errorHandler, notFoundHandler } from '../../src/core/middleware.js';
import { platformRouter } from '../../src/modules/platform/index.js';
import { productHooks } from '../../src/products/registry.js';

// Plan M2c: products' hooks. A usage counter that fails or is too slow makes only its own figure
// unavailable (null); the other figures and the page still work. Fictional data only.
const { db, config } = setupTestApp();
const s = randomUUID().slice(0, 6);
const adminEmail = `hooks-${s}@platform.test`;
const LIMIT_MS = 300;

const slow = (trx) => trx.raw('SELECT pg_sleep(2)').then(() => []);
const broken = () => {
  throw new Error('fictional counter failure');
};

let tenant;
let token;
let warnings;

function consoleWith(usage) {
  warnings = [];
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(
    '/platform',
    platformRouter({
      db,
      config,
      rateLimitStore: createMemoryStore(),
      usage,
      usageTimeLimitMs: LIMIT_MS,
      logger: { warn: (fields) => warnings.push(fields.counter) },
    }),
  );
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

const counts = async (app) => {
  const res = await request(app)
    .get(`/platform/organizations/${tenant.organization.id}`)
    .set('Authorization', `Bearer ${token}`);
  expect(res.status).toBe(200);
  return res.body.counts;
};

beforeAll(async () => {
  tenant = await createTenant(db, 'hooks');
  await sys(db, async (x) =>
    x('platform_admins').insert({
      email: adminEmail,
      full_name: 'Hooks Reviewer',
      password_hash: await hashPassword(PASSWORD),
      must_change_password: false,
    }),
  );
  const res = await request(consoleWith({}))
    .post('/platform/auth/login')
    .send({ email: adminEmail, password: PASSWORD });
  token = res.body.accessToken;
  expect(token).toBeTruthy();
});
afterAll(() => db.destroy());

describe('product usage counters in the platform console (C6)', () => {
  it('the registry gives one counter per product figure, with today’s names', () => {
    expect(Object.keys(productHooks().usage)).toEqual(['employees', 'patients']);
    expect(productHooks().authContext).toHaveLength(1);
  });

  it('with every counter working, the figures are numbers', async () => {
    const c = await counts(consoleWith(productHooks().usage));
    expect(c).toEqual({ branches: 1, staff: 1, employees: 0, patients: 0 });
    expect(warnings).toEqual([]);
  });

  it('a counter that throws shows null for its own figure only, and is logged', async () => {
    const c = await counts(consoleWith({ ...productHooks().usage, patients: broken }));
    expect(c).toEqual({ branches: 1, staff: 1, employees: 0, patients: null });
    expect(warnings).toEqual(['patients']);
  });

  it('a slow counter is stopped at the time limit and shows null; the others still count', async () => {
    const started = Date.now();
    const c = await counts(
      consoleWith({ employees: slow, patients: productHooks().usage.patients }),
    );
    expect(Date.now() - started).toBeLessThan(1500);
    expect(c).toEqual({ branches: 1, staff: 1, employees: null, patients: 0 });
    expect(warnings).toEqual(['employees']);
  });
});

describe('withTimeLimit', () => {
  it('rolls back only its savepoint; the transaction carries on with its own limit unchanged', async () => {
    await withSystem(db, async (trx) => {
      await trx.raw("SET LOCAL statement_timeout = '7s'");
      expect(await withTimeLimit(trx, 100, slow, { fallback: 'unavailable' })).toBe('unavailable');
      expect(await withTimeLimit(trx, 100, (sp) => sp.raw('SELECT 1 AS one'))).toBeTruthy();
      const { rows } = await trx.raw("SELECT current_setting('statement_timeout') AS v");
      expect(rows[0].v).toBe('7s');
    });
  });
});
