import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { PASSWORD, bearer, createTenant, addUser, login, setupTestApp, sys } from './helpers.js';
import { hashPassword } from '../../src/modules/authentication/passwords.js';

// GET /me/profile: an employee's own profile (roadmap 8b). Fictional data only.
const { app, db, sms, rateLimitStore } = setupTestApp();

let t;
let other;
let hr;
let mine;
let colleague;
let myToken;
let colleagueToken;
let otherTenantToken;

const get = (token, url = '/me/profile') => request(app).get(`/api/v1${url}`).set(bearer(token));

async function signInEmployee(slug, mobile) {
  rateLimitStore.reset();
  await request(app).post('/api/v1/auth/employee/request-otp').send({ company: slug, mobile });
  const res = await request(app)
    .post('/api/v1/auth/employee/verify-otp')
    .send({ company: slug, mobile, code: sms.lastCodeFor(`+91${mobile}`) });
  expect(res.status).toBe(200);
  return res.body.accessToken;
}

async function addEmployee(hrToken, body) {
  const res = await request(app).post('/api/v1/hr/employees').set(bearer(hrToken)).send(body);
  expect(res.status).toBe(201);
  return res.body;
}

beforeAll(async () => {
  t = await createTenant(db, 'selfprof');
  other = await createTenant(db, 'selfprof2');
  hr = (await login(app, (await addUser(db, t.organization.id, ['hr_manager'], 'hr')).email)).token;

  const shift = await request(app)
    .post('/api/v1/shifts')
    .set(bearer(hr))
    .send({ name: 'Morning', startTime: '08:00', endTime: '16:00', breakMinutes: 30 });
  const dept = await request(app)
    .post('/api/v1/departments')
    .set(bearer(hr))
    .send({ name: 'Front Office' });
  const manager = await addEmployee(hr, {
    fullName: 'Mala Manager',
    mobile: '9611000001',
    branchId: t.branch.id,
    joiningDate: '2024-01-01',
  });
  mine = await addEmployee(hr, {
    fullName: 'Pooja Profile',
    mobile: '9611000002',
    email: 'pooja@example.test',
    branchId: t.branch.id,
    departmentId: dept.body.id,
    shiftId: shift.body.id,
    reportingManagerId: manager.id,
    weeklyOffDays: [0, 6],
    employmentType: 'contract',
    joiningDate: '2025-02-03',
    emergencyContactName: 'Ravi Profile',
    emergencyContactPhone: '9611000099',
  });
  colleague = await addEmployee(hr, {
    fullName: 'Chetan Colleague',
    mobile: '9611000003',
    email: 'chetan@example.test',
    branchId: t.branch.id,
    joiningDate: '2025-03-01',
  });
  myToken = await signInEmployee(t.organization.slug, '9611000002');
  colleagueToken = await signInEmployee(t.organization.slug, '9611000003');

  const otherHr = (
    await login(app, (await addUser(db, other.organization.id, ['hr_manager'], 'hr2')).email)
  ).token;
  await addEmployee(otherHr, {
    fullName: 'Olga Elsewhere',
    mobile: '9611000002',
    branchId: other.branch.id,
    joiningDate: '2025-01-01',
  });
  otherTenantToken = await signInEmployee(other.organization.slug, '9611000002');
}, 60_000);
afterAll(() => db.destroy());

describe('GET /me/profile', () => {
  it('returns the employee their own profile, unmasked, without pay or statutory data', async () => {
    const res = await get(myToken);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: mine.id,
      employeeNumber: mine.employeeNumber,
      fullName: 'Pooja Profile',
      mobile: '+919611000002',
      email: 'pooja@example.test',
      emergencyContactName: 'Ravi Profile',
      emergencyContactPhone: '+919611000099',
      branch: { id: t.branch.id, name: 'Main' },
      department: { name: 'Front Office' },
      designation: null,
      shift: { name: 'Morning', startTime: '08:00:00', endTime: '16:00:00' },
      reportingManager: { name: 'Mala Manager' },
      weeklyOffDays: [0, 6],
      employmentType: 'contract',
      employmentStatus: 'active',
      joiningDate: '2025-02-03',
      exitDate: null,
    });
    const text = JSON.stringify(res.body).toLowerCase();
    for (const word of ['salary', 'bank', 'pan', 'aadhaar', 'uan', 'ifsc', 'account'])
      expect(text).not.toContain(word);
  });

  it('never returns another employee: ids in the query or path are ignored', async () => {
    const res = await get(myToken, `/me/profile?employeeId=${colleague.id}`);
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(mine.id);
    expect((await get(myToken, `/me/profile/${colleague.id}`)).status).toBe(404);
    const theirs = await get(colleagueToken);
    expect(theirs.body).toMatchObject({ id: colleague.id, fullName: 'Chetan Colleague' });
    expect(JSON.stringify(theirs.body)).not.toContain('Pooja');
  });

  it('a login without a linked employee gets 404', async () => {
    const res = await get(hr);
    expect(res.status).toBe(404);
  });

  it('the same mobile in another organization sees only that organization’s record', async () => {
    const res = await get(otherTenantToken);
    expect(res.status).toBe(200);
    expect(res.body.fullName).toBe('Olga Elsewhere');
    expect(res.body.id).not.toBe(mine.id);
    expect(JSON.stringify(res.body)).not.toContain('Pooja');
  });

  it('patient and platform tokens are refused', async () => {
    rateLimitStore.reset();
    await request(app).post('/api/v1/patient-auth/otp/request').send({ phone: '+919611000077' });
    const patient = (
      await request(app)
        .post('/api/v1/patient-auth/otp/verify')
        .send({ phone: '+919611000077', code: sms.lastCodeFor('+919611000077') })
    ).body.accessToken;
    expect(patient).toBeTruthy();
    expect((await get(patient)).status).toBe(401);

    const email = `selfprof-${randomUUID().slice(0, 6)}@platform.test`;
    await sys(db, async (x) =>
      x('platform_admins').insert({
        email,
        full_name: 'Ops Person',
        password_hash: await hashPassword(PASSWORD),
        must_change_password: false,
      }),
    );
    const platform = (
      await request(app).post('/api/v1/platform/auth/login').send({ email, password: PASSWORD })
    ).body.accessToken;
    expect(platform).toBeTruthy();
    expect((await get(platform)).status).toBe(401);
  });

  it('is hidden when the organization cancelled SUNTEK_MGT', async () => {
    const setStatus = (status) =>
      sys(db, async (x) => {
        const product = await x('products').where({ code: 'SUNTEK_MGT' }).first('id');
        await x('organization_subscriptions')
          .where({ organization_id: t.organization.id, product_id: product.id })
          .update({ status });
      });
    await setStatus('cancelled');
    try {
      expect((await get(myToken)).status).toBe(404);
    } finally {
      await setStatus('active');
    }
    expect((await get(myToken)).status).toBe(200);
  });
});
