import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { PASSWORD, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';
import { hashPassword } from '../../src/modules/authentication/passwords.js';

// Product enforcement (Suntek Part 2 §7.2, §8.2; owner decision: blocked products are read-only).
const { app, db } = setupTestApp();
let admin;
let org;
let owner;

const platform = (method, url, body) =>
  request(app)[method](`/api/v1/platform${url}`).set(bearer(admin)).send(body);
const api = (token) => ({
  get: (url) => request(app).get(`/api/v1${url}`).set(bearer(token)),
  post: (url, body = {}) => request(app).post(`/api/v1${url}`).set(bearer(token)).send(body),
});
const setSub = (code, body) =>
  platform('put', `/organizations/${org.organization.id}/subscriptions/${code}`, body);
const past = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
const newDepartment = (token) =>
  api(token).post('/departments', { name: `Dept ${randomUUID().slice(0, 6)}` });
const newDoctor = (token, name = 'Dr Gate Test') =>
  api(token).post('/doctors', { displayName: name, branchId: org.branch.id });

beforeAll(async () => {
  const email = `gate-${randomUUID().slice(0, 6)}@platform.test`;
  await sys(db, async (x) =>
    x('platform_admins').insert({
      email,
      full_name: 'Gate Admin',
      password_hash: await hashPassword(PASSWORD),
      must_change_password: false,
    }),
  );
  admin = (
    await request(app).post('/api/v1/platform/auth/login').send({ email, password: PASSWORD })
  ).body.accessToken;
  // HRMS only: a hospital that has not bought the hospital product.
  org = await createTenant(db, 'gate', { products: ['SUNTEK_MGT'] });
  owner = (await login(app, org.owner.email)).token;
});
afterAll(async () => {
  await sys(db, (x) =>
    x('product_agreements')
      .where({ status: 'published' })
      .update({ status: 'retired', retired_at: x.fn.now() }),
  );
  await db.destroy();
});

describe('product enforcement', () => {
  it('an HRMS-only organization can work in HRMS; the hospital product does not exist for it', async () => {
    expect((await newDepartment(owner)).status).toBe(201);
    // Not even reads: the API answers as if the hospital product did not exist.
    expect((await api(owner).get('/doctors')).status).toBe(404);
    expect((await api(owner).get('/patients')).status).toBe(404);
    expect((await newDoctor(owner)).status).toBe(404);
    // Shared routes still work.
    expect((await api(owner).get('/branches')).status).toBe(200);
    const me = await api(owner).get('/auth/me');
    const ops = me.body.products.find((p) => p.product === 'SUNTEK_OPS');
    const mgt = me.body.products.find((p) => p.product === 'SUNTEK_MGT');
    // R2 (decision 23): a product the organization does not use is not listed at all.
    expect(ops).toBeUndefined();
    expect(me.body.products.map((p) => p.product)).toEqual(['SUNTEK_MGT']);
    expect(mgt).toMatchObject({ visible: true, writable: true, reason: null });
  });

  it('a cancelled product disappears completely; re-activating brings the data back', async () => {
    expect((await setSub('SUNTEK_MGT', { status: 'cancelled', reason: 'test' })).status).toBe(200);
    expect((await api(owner).get('/departments')).status).toBe(404);
    expect((await api(owner).get('/hr/employees')).status).toBe(404);
    const me = await api(owner).get('/auth/me');
    expect(me.body.products.find((p) => p.product === 'SUNTEK_MGT')).toBeUndefined();
    expect((await setSub('SUNTEK_MGT', { status: 'active', reason: 'test' })).status).toBe(200);
    expect((await api(owner).get('/departments')).status).toBe(200);
  });

  it('suspension makes HRMS read-only at once; reactivation restores it; nothing is deleted', async () => {
    const before = await api(owner).get('/departments');
    await setSub('SUNTEK_MGT', { status: 'suspended', reason: 'Unpaid' });
    const blocked = await newDepartment(owner);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.details.reason).toBe('suspended');
    const during = await api(owner).get('/departments');
    expect(during.status).toBe(200);
    expect(during.body.data.length).toBe(before.body.data.length);
    await setSub('SUNTEK_MGT', { status: 'active', reason: 'Paid' });
    expect((await newDepartment(owner)).status).toBe(201);
  });

  it('an expiry in the past makes the product read-only with reason expired', async () => {
    await setSub('SUNTEK_MGT', {
      status: 'active',
      startsAt: past(30),
      expiresAt: past(1),
      reason: 'Lapsed',
    });
    const res = await newDepartment(owner);
    expect(res.status).toBe(403);
    expect(res.body.error.details).toMatchObject({ reason: 'expired' });
    await setSub('SUNTEK_MGT', { status: 'active', startsAt: past(30), reason: 'Renewed' });
  });

  it('a published, unaccepted agreement makes the product read-only until an owner accepts', async () => {
    const draft = await platform('post', '/products/SUNTEK_MGT/agreements', {
      title: 'Placeholder terms',
      body: 'PLACEHOLDER TERMS FOR TESTS ONLY. Not a real agreement.',
    });
    await platform('post', `/agreements/${draft.body.id}/publish`, { reason: 'Test' });
    const res = await newDepartment(owner);
    expect(res.status).toBe(403);
    expect(res.body.error.details.reason).toBe('agreement_pending');
    // Accepting is not blocked by the gate (it is how the owner gets out of read-only).
    const accepted = await api(owner).post(`/agreements/${draft.body.id}/accept`, {
      version: draft.body.version,
    });
    expect(accepted.status).toBe(201);
    expect((await newDepartment(owner)).status).toBe(201);
  });
});

describe('rollback switches', () => {
  it('log mode lets writes through (and only logs); off disables the check', async () => {
    for (const mode of ['log', 'off']) {
      const other = setupTestApp({ ENTITLEMENT_MODE: mode });
      const token = (await login(other.app, org.owner.email)).token;
      const res = await request(other.app)
        .post('/api/v1/doctors')
        .set(bearer(token))
        .send({ displayName: `Dr Rollback ${mode}`, branchId: org.branch.id });
      expect(res.status).toBe(201);
      await other.db.destroy();
    }
  });
});
