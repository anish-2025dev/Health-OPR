import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { PASSWORD, addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';
import { hashPassword } from '../../src/modules/authentication/passwords.js';

// Product catalog and subscriptions (Suntek Part 2 §6–7). Fictional data only.
const { app, db } = setupTestApp();
let admin;
let org;
let other;
let ownerToken;

const platform = () => ({
  get: (url) => request(app).get(`/api/v1/platform${url}`).set(bearer(admin)),
  put: (url, body) => request(app).put(`/api/v1/platform${url}`).set(bearer(admin)).send(body),
});
const future = (days) => new Date(Date.now() + days * 86_400_000).toISOString();
const past = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
const sub = (entitlements, code) => entitlements.find((e) => e.product.code === code);

beforeAll(async () => {
  const email = `subs-${randomUUID().slice(0, 6)}@platform.test`;
  await sys(db, async (x) =>
    x('platform_admins').insert({
      email,
      full_name: 'Subscription Admin',
      password_hash: await hashPassword(PASSWORD),
      must_change_password: false,
    }),
  );
  admin = (
    await request(app).post('/api/v1/platform/auth/login').send({ email, password: PASSWORD })
  ).body.accessToken;
  org = await createTenant(db, 'subs', { products: [] });
  other = await createTenant(db, 'subsb', { products: [] });
  ownerToken = (await login(app, org.owner.email)).token;
});
afterAll(() => db.destroy());

describe('product catalog', () => {
  it('lists Suntek-HRS, Suntek-OPR and the planned transport placeholder', async () => {
    const res = await platform().get('/products');
    expect(res.status).toBe(200);
    expect(res.body.data.map((p) => [p.code, p.status])).toEqual([
      ['SUNTEK_MGT', 'active'],
      ['SUNTEK_OPS', 'active'],
      ['SUNTEK_TRANSPORT', 'planned'],
    ]);
  });
});

describe('subscriptions', () => {
  it('a new organization has no products (no backfill; missing data means none)', async () => {
    const res = await platform().get(`/organizations/${org.organization.id}/subscriptions`);
    expect(res.status).toBe(200);
    for (const e of res.body.data) {
      expect(e).toMatchObject({ status: 'none', effectiveStatus: 'none', hasAccess: false });
    }
  });

  it('a platform admin activates HRMS; history and both audit logs record it', async () => {
    const res = await platform().put(
      `/organizations/${org.organization.id}/subscriptions/SUNTEK_MGT`,
      {
        status: 'active',
        startsAt: past(1),
        reason: 'Signed up for HRMS',
      },
    );
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'active', hasAccess: true, version: 1 });

    const list = await platform().get(`/organizations/${org.organization.id}/subscriptions`);
    expect(sub(list.body.data, 'SUNTEK_OPS').hasAccess).toBe(false);
    expect(list.body.history[0]).toMatchObject({
      product: 'SUNTEK_MGT',
      fromStatus: null,
      toStatus: 'active',
      reason: 'Signed up for HRMS',
      by: 'Subscription Admin',
    });
    const audits = await sys(db, async (x) => ({
      platform: await x('platform_audit_logs')
        .where({ organization_id: org.organization.id, action: 'platform.subscription_changed' })
        .count({ n: '*' })
        .first(),
      tenant: await x('audit_logs')
        .where({ organization_id: org.organization.id, action: 'subscription.changed' })
        .count({ n: '*' })
        .first(),
    }));
    expect(Number(audits.platform.n)).toBe(1);
    expect(Number(audits.tenant.n)).toBe(1);
  });

  it('rejects invalid transitions, a trial without expiry, missing reasons and planned products', async () => {
    const base = `/organizations/${org.organization.id}/subscriptions`;
    expect(
      (await platform().put(`${base}/SUNTEK_OPS`, { status: 'suspended', reason: 'Not valid' }))
        .body.error.code,
    ).toBe('INVALID_TRANSITION');
    expect(
      (await platform().put(`${base}/SUNTEK_OPS`, { status: 'trial', reason: 'Trial' })).body.error
        .code,
    ).toBe('TRIAL_NEEDS_EXPIRY');
    expect((await platform().put(`${base}/SUNTEK_OPS`, { status: 'active' })).status).toBe(400);
    expect(
      (await platform().put(`${base}/SUNTEK_TRANSPORT`, { status: 'active', reason: 'Too early' }))
        .body.error.code,
    ).toBe('PRODUCT_NOT_AVAILABLE');
    expect(
      (await platform().put(`${base}/NOPE`, { status: 'active', reason: 'Nope' })).status,
    ).toBe(404);
  });

  it('suspension removes access at once; renewal restores it without recreating anything', async () => {
    const url = `/organizations/${org.organization.id}/subscriptions/SUNTEK_MGT`;
    const suspended = await platform().put(url, { status: 'suspended', reason: 'Unpaid invoice' });
    expect(suspended.body).toMatchObject({
      effectiveStatus: 'suspended',
      hasAccess: false,
      version: 2,
    });
    const renewed = await platform().put(url, {
      status: 'active',
      startsAt: past(1),
      expiresAt: future(30),
      reason: 'Paid',
    });
    expect(renewed.body).toMatchObject({ effectiveStatus: 'active', hasAccess: true, version: 3 });
    const rows = await sys(db, (x) =>
      x('organization_subscriptions').where({ organization_id: org.organization.id }),
    );
    expect(rows).toHaveLength(1);
  });

  it('an expiry in the past means expired, with no access', async () => {
    const res = await platform().put(
      `/organizations/${org.organization.id}/subscriptions/SUNTEK_OPS`,
      { status: 'trial', startsAt: past(10), expiresAt: past(1), reason: 'Old trial' },
    );
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 'trial',
      effectiveStatus: 'expired',
      hasAccess: false,
    });
  });

  it('refuses a stale update (optimistic version check)', async () => {
    const url = `/organizations/${org.organization.id}/subscriptions/SUNTEK_MGT`;
    const res = await platform().put(url, {
      status: 'active',
      reason: 'Stale editor',
      expectedVersion: 1,
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('VERSION_CONFLICT');
  });

  it('concurrent first assignments create exactly one subscription', async () => {
    const url = `/organizations/${other.organization.id}/subscriptions/SUNTEK_MGT`;
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        platform().put(url, { status: 'active', reason: 'Concurrent assign' }),
      ),
    );
    expect(results.filter((r) => r.status === 200).length).toBeGreaterThanOrEqual(1);
    for (const r of results) expect([200, 409]).toContain(r.status);
    const rows = await sys(db, (x) =>
      x('organization_subscriptions').where({ organization_id: other.organization.id }),
    );
    expect(rows).toHaveLength(1);
  });

  it('history is append-only', async () => {
    await expect(
      sys(db, (x) => x('subscription_history').update({ reason: 'edited' })),
    ).rejects.toThrow(/append-only/);
    await expect(sys(db, (x) => x('subscription_history').delete())).rejects.toThrow(/append-only/);
  });
});

describe('organization side', () => {
  it('the owner sees only their own organization, read-only', async () => {
    const res = await request(app).get('/api/v1/subscriptions').set(bearer(ownerToken));
    expect(res.status).toBe(200);
    expect(sub(res.body.data, 'SUNTEK_MGT')).toMatchObject({ hasAccess: true });
    const otherOwner = (await login(app, other.owner.email)).token;
    const theirs = await request(app).get('/api/v1/subscriptions').set(bearer(otherOwner));
    expect(sub(theirs.body.data, 'SUNTEK_OPS').status).toBe('none');
  });

  it('owners and staff cannot change subscriptions (platform token required)', async () => {
    const res = await request(app)
      .put(`/api/v1/platform/organizations/${org.organization.id}/subscriptions/SUNTEK_OPS`)
      .set(bearer(ownerToken))
      .send({ status: 'active', reason: 'Self-grant attempt' });
    expect(res.status).toBe(401);
    const hr = (
      await login(app, (await addUser(db, org.organization.id, ['hr_manager'], 'hr')).email)
    ).token;
    expect((await request(app).get('/api/v1/subscriptions').set(bearer(hr))).status).toBe(403);
  });

  it('tenant RLS: an organization cannot read another organization’s subscription rows', async () => {
    const { withTenant } = await import('../../src/core/db.js');
    const seen = await withTenant(db, org.organization.id, (trx) =>
      trx('organization_subscriptions').select('organization_id'),
    );
    expect(seen.every((r) => r.organization_id === org.organization.id)).toBe(true);
  });
});
