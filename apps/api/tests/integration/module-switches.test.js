import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { PASSWORD, addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';
import { hashPassword } from '../../src/modules/authentication/passwords.js';
import { withTenant } from '../../src/core/db.js';

// Owner decision D1 (2026-12-07): nursing records (HMS P6) and consultation notes with
// prescriptions (HMS P7) are off for every hospital until Suntek switches them on after the
// legal/DPDP review. Fictional data only.
const { app, db } = setupTestApp();
const s = randomUUID().slice(0, 6);
const adminEmail = `modules-${s}@platform.test`;

const api = (token) => ({
  get: (url) => request(app).get(`/api/v1${url}`).set(bearer(token)),
  put: (url, body = {}) => request(app).put(`/api/v1${url}`).set(bearer(token)).send(body),
});
const as = async (orgId, roles, label) =>
  api((await login(app, (await addUser(db, orgId, roles, label)).email)).token);

let A;
let B;
let platform;
let nurseA;
let doctorA;
let nurseB;
let ownerA;

const switchModule = (orgId, code, body) =>
  platform.put(`/platform/organizations/${orgId}/modules/${code}`, body);
const auditCount = (orgId, action) =>
  sys(db, (x) =>
    x('audit_logs')
      .where({ organization_id: orgId, action })
      .count({ n: '*' })
      .first()
      .then((r) => Number(r.n)),
  );

beforeAll(async () => {
  A = await createTenant(db, 'modsa');
  B = await createTenant(db, 'modsb');
  await sys(db, async (x) =>
    x('platform_admins').insert({
      email: adminEmail,
      full_name: 'Suntek Reviewer',
      password_hash: await hashPassword(PASSWORD),
      must_change_password: false,
    }),
  );
  const res = await request(app)
    .post('/api/v1/platform/auth/login')
    .send({ email: adminEmail, password: PASSWORD });
  platform = api(res.body.accessToken);
  nurseA = await as(A.organization.id, ['nurse'], 'nursea');
  doctorA = await as(A.organization.id, ['doctor'], 'doctora');
  nurseB = await as(B.organization.id, ['nurse'], 'nurseb');
  ownerA = api((await login(app, A.owner.email)).token);
});
afterAll(() => db.destroy());

describe('a new hospital (no switch yet)', () => {
  it('has nursing and clinical off: no permissions, no routes, no nursing dashboard', async () => {
    const me = await nurseA.get('/auth/me');
    expect(me.body.modules).toEqual({ nursing: false, clinical: false });
    expect(me.body.permissions).not.toContain('nursing.read');
    expect(me.body.permissions).not.toContain('clinical.read');
    expect(me.body.permissions).not.toContain('prescriptions.read');

    const nursing = await nurseA.get('/nursing/patients');
    expect(nursing.status).toBe(403);
    expect(nursing.body.error.code).toBe('MODULE_DISABLED');
    const clinical = await doctorA.get('/clinical/prescriptions');
    expect(clinical.status).toBe(403);
    expect(clinical.body.error.code).toBe('MODULE_DISABLED');
    expect((await nurseA.get('/analytics/role/nursing')).status).toBe(403);

    // The rest of the hospital product works as before.
    expect((await nurseA.get('/auth/me')).status).toBe(200);
    expect((await ownerA.get('/ipd/wards')).status).toBe(200);
  });

  it('the owner does not get the module permissions either', async () => {
    const me = await ownerA.get('/auth/me');
    expect(me.body.permissions).not.toContain('nursing.read');
    expect(me.body.permissions).not.toContain('clinical.read');
    expect(me.body.permissions).toContain('ipd.read');
  });
});

describe('Suntek switches a module on for one hospital', () => {
  it('lists the switches, both off', async () => {
    const res = await platform.get(`/platform/organizations/${A.organization.id}/modules`);
    expect(res.status).toBe(200);
    expect(res.body.data.map((m) => [m.code, m.enabled])).toEqual([
      ['nursing', false],
      ['clinical', false],
    ]);
  });

  it('needs a reason and a known module and hospital', async () => {
    expect(
      (await switchModule(A.organization.id, 'nursing', { enabled: true, reason: 'ok' })).status,
    ).toBe(400);
    expect(
      (await switchModule(A.organization.id, 'billing', { enabled: true, reason: 'Reviewed' }))
        .status,
    ).toBe(404);
    expect(
      (await switchModule(randomUUID(), 'nursing', { enabled: true, reason: 'Reviewed' })).status,
    ).toBe(404);
    expect((await platform.get('/platform/organizations/not-a-uuid/modules')).status).toBe(404);
  });

  it('turns nursing on for hospital A only, audited in both logs', async () => {
    const res = await switchModule(A.organization.id, 'nursing', {
      enabled: true,
      reason: 'Legal and DPDP review passed (fictional)',
    });
    expect(res.status).toBe(200);
    expect(res.body.data.find((m) => m.code === 'nursing').enabled).toBe(true);

    expect((await nurseA.get('/nursing/patients')).status).toBe(200);
    expect((await nurseA.get('/auth/me')).body.modules).toEqual({
      nursing: true,
      clinical: false,
    });
    // Clinical stays off, and hospital B is not affected.
    expect((await doctorA.get('/clinical/prescriptions')).status).toBe(403);
    const other = await nurseB.get('/nursing/patients');
    expect(other.status).toBe(403);
    expect(other.body.error.code).toBe('MODULE_DISABLED');

    expect(await auditCount(A.organization.id, 'module.switched_on')).toBe(1);
    const platformRows = await sys(db, (x) =>
      x('platform_audit_logs').where({
        organization_id: A.organization.id,
        action: 'platform.module_switched',
      }),
    );
    expect(platformRows).toHaveLength(1);
    expect(platformRows[0].metadata).toEqual({ module: 'nursing', enabled: true });
  });

  it('repeating the same change changes nothing and is not audited again', async () => {
    const again = await switchModule(A.organization.id, 'nursing', {
      enabled: true,
      reason: 'Sent twice by mistake',
    });
    expect(again.status).toBe(200);
    expect(await auditCount(A.organization.id, 'module.switched_on')).toBe(1);
  });

  it("hospital B cannot see hospital A's switch rows (RLS)", async () => {
    const rows = await withTenant(db, B.organization.id, (trx) =>
      trx('organization_module_switches').select('organization_id'),
    );
    expect(rows).toEqual([]);
  });

  it('switching it off again removes the module at once', async () => {
    const res = await switchModule(A.organization.id, 'nursing', {
      enabled: false,
      reason: 'Review withdrawn (fictional)',
    });
    expect(res.status).toBe(200);
    expect((await nurseA.get('/nursing/patients')).status).toBe(403);
    expect(await auditCount(A.organization.id, 'module.switched_off')).toBe(1);
  });
});

describe('only Suntek can switch modules', () => {
  it('a hospital owner cannot reach the platform route', async () => {
    const res = await ownerA.put(`/platform/organizations/${A.organization.id}/modules/nursing`, {
      enabled: true,
      reason: 'I want it on',
    });
    expect(res.status).toBe(401);
  });
});
