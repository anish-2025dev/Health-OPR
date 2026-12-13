import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';

/**
 * Plan M5 (decisions 3 and 32): employee mobile-code sign-in is an HRS sign-in method.
 * - It is offered only while the organization uses HRS. An organization that cancelled HRS gets the
 *   same status and body as an unknown company or number, and no code is issued.
 * - Read-only HRS (suspended, expired) still signs in, as the staff gate still allows reads.
 * - Only a process that serves HRS answers `/auth/employee/*`.
 * Fictional numbers only.
 */
const { app, db, sms } = setupTestApp();
const opsOnly = setupTestApp({ PRODUCT_MODE: 'ops' });
const mgtOnly = setupTestApp({ PRODUCT_MODE: 'mgt' });

const MOBILE = '9631100001';
let t;

const hrsStatus = (orgId, status) =>
  sys(db, async (x) =>
    x('organization_subscriptions')
      .where({
        organization_id: orgId,
        product_id: x('products').select('id').where({ code: 'SUNTEK_MGT' }),
      })
      .update({ status }),
  );
const codesIssued = (orgId) =>
  sys(db, (x) =>
    x('otp_challenges').where({ organization_id: orgId }).count({ n: '*' }).first(),
  ).then((r) => Number(r.n));
const stepPastCooldown = () =>
  sys(db, (x) =>
    x('otp_challenges').update({ created_at: x.raw("created_at - interval '1 minute'") }),
  );
const requestCode = (company, mobile = MOBILE, target = app) =>
  request(target).post('/api/v1/auth/employee/request-otp').send({ company, mobile });
const verify = (company, code, mobile = MOBILE) =>
  request(app).post('/api/v1/auth/employee/verify-otp').send({ company, mobile, code });

beforeAll(async () => {
  t = await createTenant(db, 'm5emp');
  const hr = (await login(app, (await addUser(db, t.organization.id, ['hr_manager'], 'hr')).email))
    .token;
  await request(app)
    .post('/api/v1/hr/employees')
    .set(bearer(hr))
    .send({
      fullName: 'M5 Employee',
      mobile: MOBILE,
      branchId: t.branch.id,
      joiningDate: '2026-01-01',
    })
    .expect(201);
});
afterAll(() => Promise.all([db.destroy(), opsOnly.db.destroy(), mgtOnly.db.destroy()]));

describe('employee sign-in needs HRS (M5)', () => {
  it('an organization that uses HRS gets a code and signs in', async () => {
    await hrsStatus(t.organization.id, 'active');
    await stepPastCooldown();
    const res = await requestCode(t.organization.slug);
    expect(res.status).toBe(202);
    const signedIn = await verify(t.organization.slug, sms.lastCodeFor(`+91${MOBILE}`));
    expect(signedIn.status).toBe(200);
    expect(signedIn.body.accessToken).toBeTruthy();
  });

  it('read-only HRS (suspended) still gets a code', async () => {
    await hrsStatus(t.organization.id, 'suspended');
    await stepPastCooldown();
    const before = await codesIssued(t.organization.id);
    expect((await requestCode(t.organization.slug)).status).toBe(202);
    expect(await codesIssued(t.organization.id)).toBe(before + 1);
    await hrsStatus(t.organization.id, 'active');
  });

  it('without HRS: same answer as an unknown company or number, and no code is issued', async () => {
    const unknownCompany = await requestCode('no-such-company-m5');
    const unknownNumber = await requestCode(t.organization.slug, '9631199999');

    await hrsStatus(t.organization.id, 'cancelled');
    await stepPastCooldown();
    const before = await codesIssued(t.organization.id);
    const noHrs = await requestCode(t.organization.slug);
    expect(await codesIssued(t.organization.id)).toBe(before);

    for (const r of [unknownCompany, unknownNumber]) {
      expect(noHrs.status).toBe(r.status);
      expect(noHrs.body).toEqual(r.body);
    }
    expect(noHrs.status).toBe(202);

    const verifyNoHrs = await verify(t.organization.slug, '123456');
    const verifyUnknown = await verify('no-such-company-m5', '123456');
    expect(verifyNoHrs.status).toBe(400);
    expect(verifyNoHrs.body.error.code).toBe('OTP_INVALID');
    expect(verifyNoHrs.body.error.message).toBe(verifyUnknown.body.error.message);
    expect(verifyNoHrs.body.error.code).toBe(verifyUnknown.body.error.code);

    await hrsStatus(t.organization.id, 'active');
  });

  it('a process that does not serve HRS has no employee sign-in; one that does, has it', async () => {
    expect((await requestCode(t.organization.slug, MOBILE, opsOnly.app)).status).toBe(404);
    const verifyOps = await request(opsOnly.app)
      .post('/api/v1/auth/employee/verify-otp')
      .send({ company: t.organization.slug, mobile: MOBILE, code: '123456' });
    expect(verifyOps.status).toBe(404);

    await stepPastCooldown();
    expect((await requestCode(t.organization.slug, MOBILE, mgtOnly.app)).status).toBe(202);
  });
});
