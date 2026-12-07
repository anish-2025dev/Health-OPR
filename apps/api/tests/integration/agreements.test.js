import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { PASSWORD, addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';
import { hashPassword } from '../../src/modules/authentication/passwords.js';
import { bodyHash } from '../../src/modules/agreements/service.js';

// Product agreements (owner decision OD-1). Placeholder text only; Suntek writes the real terms.
const { app, db } = setupTestApp();
let admin;
let org;
let other;
let owner;
let adminUser;
let v1;
let v2;

const platform = () => ({
  get: (url) => request(app).get(`/api/v1/platform${url}`).set(bearer(admin)),
  post: (url, body = {}) =>
    request(app).post(`/api/v1/platform${url}`).set(bearer(admin)).send(body),
  patch: (url, body) => request(app).patch(`/api/v1/platform${url}`).set(bearer(admin)).send(body),
  delete: (url) => request(app).delete(`/api/v1/platform${url}`).set(bearer(admin)),
});
const tenant = (token) => ({
  get: (url) => request(app).get(`/api/v1${url}`).set(bearer(token)),
  post: (url, body = {}) => request(app).post(`/api/v1${url}`).set(bearer(token)).send(body),
});
const TEXT = 'PLACEHOLDER TERMS FOR TESTS ONLY. Not a real agreement.';
const hrms = (rows) => rows.find((r) => r.product.code === 'SUNTEK_MGT');

beforeAll(async () => {
  const email = `agr-${randomUUID().slice(0, 6)}@platform.test`;
  await sys(db, async (x) =>
    x('platform_admins').insert({
      email,
      full_name: 'Agreement Admin',
      password_hash: await hashPassword(PASSWORD),
      must_change_password: false,
    }),
  );
  admin = (
    await request(app).post('/api/v1/platform/auth/login').send({ email, password: PASSWORD })
  ).body.accessToken;
  org = await createTenant(db, 'agr');
  other = await createTenant(db, 'agrb');
  owner = (await login(app, org.owner.email)).token;
  adminUser = (
    await login(app, (await addUser(db, org.organization.id, ['organization_admin'], 'adm')).email)
  ).token;
});
afterAll(async () => {
  // Published agreements are platform-wide; retire them so other test files are not affected.
  await sys(db, (x) =>
    x('product_agreements')
      .where({ status: 'published' })
      .update({ status: 'retired', retired_at: x.fn.now() }),
  );
  await db.destroy();
});

describe('writing and publishing (platform admins)', () => {
  it('creates numbered drafts that can be edited until published', async () => {
    const created = await platform().post('/products/SUNTEK_MGT/agreements', {
      title: 'Suntek-HRS terms',
      body: TEXT,
    });
    expect(created.status).toBe(201);
    expect(created.body.status).toBe('draft');
    expect(created.body.version).toBeGreaterThanOrEqual(1);
    v1 = created.body;
    const edited = await platform().patch(`/agreements/${v1.id}`, { title: 'Suntek-HRS terms v1' });
    expect(edited.body.title).toBe('Suntek-HRS terms v1');
  });

  it('an organization sees "not published" until a version is published', async () => {
    const res = await tenant(owner).get('/agreements');
    expect(hrms(res.body.data)).toMatchObject({ status: 'not_published', agreement: null });
  });

  it('publishing makes the text immutable; it can never be edited or deleted', async () => {
    const pub = await platform().post(`/agreements/${v1.id}/publish`, { reason: 'First version' });
    expect(pub.body).toMatchObject({ status: 'published', version: v1.version });
    expect(
      (await platform().patch(`/agreements/${v1.id}`, { body: `${TEXT} changed` })).status,
    ).toBe(409);
    expect((await platform().delete(`/agreements/${v1.id}`)).status).toBe(409);
    // Even a direct database update is refused.
    await expect(
      sys(db, (x) =>
        x('product_agreements').where({ id: v1.id }).update({ body: 'tampered text here' }),
      ),
    ).rejects.toThrow(/immutable/);
  });

  it('planned products cannot get agreements; unknown products are 404', async () => {
    expect(
      (
        await platform().post('/products/SUNTEK_TRANSPORT/agreements', {
          title: 'Transport',
          body: TEXT,
        })
      ).status,
    ).toBe(409);
    expect(
      (await platform().post('/products/NOPE/agreements', { title: 'Nope', body: TEXT })).status,
    ).toBe(404);
  });
});

describe('acceptance (organization owners)', () => {
  it('the organization sees the published version as pending; only an owner can accept', async () => {
    // Agreements are owner-only (owner decision 2026-11-24): the admin no longer sees them.
    expect((await tenant(adminUser).get('/agreements')).status).toBe(403);
    const asOwner = await tenant(owner).get('/agreements');
    expect(asOwner.body.canAccept).toBe(true);
    expect(hrms(asOwner.body.data)).toMatchObject({ status: 'pending' });
    expect(hrms(asOwner.body.data).agreement.body).toBe(TEXT);
    const denied = await tenant(adminUser).post(`/agreements/${v1.id}/accept`, {
      version: v1.version,
    });
    expect(denied.status).toBe(403);
    const hr = (
      await login(app, (await addUser(db, org.organization.id, ['hr_manager'], 'hr')).email)
    ).token;
    expect((await tenant(hr).get('/agreements')).status).toBe(403);
  });

  it('the owner accepts; who, when and a hash of the exact text are recorded; repeating is harmless', async () => {
    const res = await tenant(owner).post(`/agreements/${v1.id}/accept`, { version: v1.version });
    expect(res.status).toBe(201);
    const again = await tenant(owner).post(`/agreements/${v1.id}/accept`, { version: v1.version });
    expect(again.status).toBe(200);
    const rows = await sys(db, (x) =>
      x('agreement_acceptances').where({ organization_id: org.organization.id }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ agreement_version: v1.version, body_sha256: bodyHash(TEXT) });
    const view = await tenant(owner).get('/agreements');
    expect(hrms(view.body.data)).toMatchObject({
      status: 'accepted',
      acceptance: { version: v1.version },
    });
    const audit = await sys(db, (x) =>
      x('audit_logs').where({ organization_id: org.organization.id, action: 'agreement.accepted' }),
    );
    expect(audit).toHaveLength(1);
  });

  it('acceptances are per organization and append-only', async () => {
    const theirs = await tenant((await login(app, other.owner.email)).token).get('/agreements');
    expect(hrms(theirs.body.data).status).toBe('pending');
    await expect(sys(db, (x) => x('agreement_acceptances').delete())).rejects.toThrow(
      /append-only/,
    );
  });

  it('a new version requires re-acceptance (owner decision) and the old one cannot be accepted', async () => {
    v2 = (
      await platform().post('/products/SUNTEK_MGT/agreements', {
        title: 'Suntek-HRS terms v2',
        body: `${TEXT} Version two.`,
      })
    ).body;
    expect(v2.version).toBe(v1.version + 1);
    // An owner who was shown v1 cannot accept v2 by mistake, and vice versa.
    expect(
      (await tenant(owner).post(`/agreements/${v2.id}/accept`, { version: v2.version })).status,
    ).toBe(409);
    await platform().post(`/agreements/${v2.id}/publish`, { reason: 'Updated terms' });

    const view = await tenant(owner).get('/agreements');
    expect(hrms(view.body.data)).toMatchObject({
      status: 'pending',
      lastAcceptedVersion: v1.version,
      agreement: { version: v2.version },
    });
    const versions = await platform().get('/products/SUNTEK_MGT/agreements');
    const status = Object.fromEntries(versions.body.data.map((a) => [a.version, a.status]));
    expect(status[v2.version]).toBe('published');
    expect(status[v1.version]).toBe('retired');
    const old = await tenant(owner).post(`/agreements/${v1.id}/accept`, { version: v1.version });
    expect(old.status).toBe(409);
    expect(old.body.error.code).toBe('AGREEMENT_NOT_CURRENT');
    const stale = await tenant(owner).post(`/agreements/${v2.id}/accept`, { version: v1.version });
    expect(stale.body.error.code).toBe('AGREEMENT_VERSION_CHANGED');
    expect(
      (await tenant(owner).post(`/agreements/${v2.id}/accept`, { version: v2.version })).status,
    ).toBe(201);
    const after = await platform().get(`/organizations/${org.organization.id}/agreements`);
    expect(hrms(after.body.data)).toMatchObject({
      status: 'accepted',
      acceptance: { version: v2.version },
    });
  });

  it('owners cannot publish or edit agreements (platform token required)', async () => {
    const res = await request(app)
      .post('/api/v1/platform/products/SUNTEK_MGT/agreements')
      .set(bearer(owner))
      .send({ title: 'Self-written', body: TEXT });
    expect(res.status).toBe(401);
  });
});

describe('initial agreements (migration 23)', () => {
  it('each product starts with a simple, unpublished draft for Suntek to review', async () => {
    for (const code of ['SUNTEK_MGT', 'SUNTEK_OPS']) {
      const res = await platform().get(`/products/${code}/agreements`);
      const first = res.body.data.find((a) => a.version === 1);
      expect(first.body).toMatch(/^DRAFT FOR SUNTEK REVIEW/);
    }
  });
});
