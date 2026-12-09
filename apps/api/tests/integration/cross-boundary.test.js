import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addUser, bearer, createTenant, enableLoans, login, setupTestApp, sys } from './helpers.js';

/**
 * High-risk object routes across organization and branch boundaries (plan M1a, part 3).
 *
 * The module tests already check isolation, each through its root path. This file keeps one list
 * of the riskiest object routes (patients, bills, visits, employees, payroll runs, claim
 * attachments, users and role assignments) and runs each one through the root path AND its
 * /mgt or /ops alias, as a user of another organization (who holds every permission there) and
 * as a user of the same organization limited to another branch. After the product moves, the
 * alias paths are the ones that matter, so they must keep the same answers.
 *
 * Expected: another organization always gets 404, never 403 (the object does not exist for it),
 * and nothing changes. Fictional data only.
 */
const { app, db, sms } = setupTestApp();
let t;
let other;
let eastBranch;
let owner;
let outsider;
let eastStaff;
const ids = {};
let month = 0;

/** A new draft payroll run for the whole organization (one run per month, so a new month each). */
const draftRun = async () =>
  (
    await owner
      .post('/payroll/runs', { month: `2024-${String(++month).padStart(2, '0')}` })
      .expect(201)
  ).body.id;

const as = (token) => ({
  get: (url) => request(app).get(`/api/v1${url}`).set(bearer(token)),
  post: (url, body = {}) => request(app).post(`/api/v1${url}`).set(bearer(token)).send(body),
  patch: (url, body = {}) => request(app).patch(`/api/v1${url}`).set(bearer(token)).send(body),
  put: (url, body = {}) => request(app).put(`/api/v1${url}`).set(bearer(token)).send(body),
  del: (url) => request(app).delete(`/api/v1${url}`).set(bearer(token)),
});
const staffToken = async (orgId, roles, label) =>
  (await login(app, (await addUser(db, orgId, roles, label)).email)).token;

async function employeeToken(company, mobile) {
  await request(app).post('/api/v1/auth/employee/request-otp').send({ company, mobile });
  return (
    await request(app)
      .post('/api/v1/auth/employee/verify-otp')
      .send({ company, mobile, code: sms.lastCodeFor(`+91${mobile}`) })
  ).body.accessToken;
}

// prefix: the product alias the route also answers on ('' for shared routes).
const ROUTES = [
  { name: 'read a patient', prefix: '/ops', run: (c, p) => c.get(`${p}/patients/${ids.patient}`) },
  {
    name: 'change a patient',
    prefix: '/ops',
    run: (c, p) => c.patch(`${p}/patients/${ids.patient}`, { fullName: 'Changed Name' }),
  },
  { name: 'read a bill', prefix: '/ops', run: (c, p) => c.get(`${p}/billing/bills/${ids.bill}`) },
  {
    name: "list a patient's visits",
    prefix: '/ops',
    run: (c, p) => c.get(`${p}/queue/visits?patientId=${ids.patient}`),
  },
  {
    name: 'read an employee',
    prefix: '/mgt',
    run: (c, p) => c.get(`${p}/hr/employees/${ids.employee}`),
  },
  {
    name: 'change an employee',
    prefix: '/mgt',
    run: (c, p) => c.patch(`${p}/hr/employees/${ids.employee}`, { fullName: 'Changed Name' }),
  },
  {
    name: 'read a payroll run',
    prefix: '/mgt',
    run: (c, p) => c.get(`${p}/payroll/runs/${ids.run}`),
  },
  {
    name: 'delete a payroll run',
    prefix: '/mgt',
    run: async (c, p) => c.del(`${p}/payroll/runs/${await draftRun()}`),
  },
  {
    name: 'read a claim',
    prefix: '/mgt',
    run: (c, p) => c.get(`${p}/hr/claims/${ids.claim}`),
  },
  {
    name: 'download a claim attachment',
    prefix: '/mgt',
    run: (c, p) => c.get(`${p}/hr/claims/${ids.claim}/attachments/${ids.attachment}`),
  },
  {
    name: 'change a user',
    prefix: '',
    run: (c, p) => c.patch(`${p}/users/${ids.user}`, { fullName: 'Changed Name' }),
  },
  {
    name: "change a user's roles",
    prefix: '',
    run: (c, p) =>
      c.put(`${p}/users/${ids.user}/roles`, { roles: [{ role: 'organization_owner' }] }),
  },
];

beforeAll(async () => {
  t = await createTenant(db, 'xb');
  other = await createTenant(db, 'xbo');
  await enableLoans(db, t.organization.id);
  [eastBranch] = await sys(db, (x) =>
    x('branches')
      .insert({ organization_id: t.organization.id, name: 'East Wing', code: 'EAST' })
      .returning('*'),
  );
  owner = as((await login(app, t.owner.email)).token);
  outsider = as((await login(app, other.owner.email)).token);
  // Written straight to the database: the API now refuses an admin role limited to a branch, but a
  // row stored before that rule must grant nothing.
  eastStaff = as(
    await staffToken(
      t.organization.id,
      ['receptionist', 'hr_manager', 'payroll_manager', 'organization_admin'].map((role) => ({
        role,
        branchId: eastBranch.id,
      })),
      'east',
    ),
  );

  const notice = await owner.post('/privacy/notices', {
    version: '1',
    title: 'Notice for tests',
    content: 'Placeholder privacy notice text for tests only.',
  });
  await owner.post(`/privacy/notices/${notice.body.id}/publish`);
  ids.patient = (
    await owner
      .post('/patients', {
        fullName: 'Kiran Boundary',
        phone: '9811400001',
        dateOfBirth: '1991-02-03',
        branchId: t.branch.id,
        privacyNoticeAcknowledged: true,
      })
      .expect(201)
  ).body.id;
  ids.bill = (
    await owner
      .post('/billing/bills', { patientId: ids.patient, branchId: t.branch.id })
      .expect(201)
  ).body.id;
  ids.employee = (
    await owner
      .post('/hr/employees', {
        fullName: 'Ravi Boundary',
        mobile: '9671100001',
        branchId: t.branch.id,
        joiningDate: '2025-01-01',
      })
      .expect(201)
  ).body.id;
  ids.run = (await owner.post('/payroll/runs', { month: '2025-07' }).expect(201)).body.id;
  const worker = await employeeToken(t.organization.slug, '9671100001');
  ids.claim = (
    await as(worker)
      .post('/me/claims', { claimType: 'insurance', purpose: 'Hospital bill (fictional)' })
      .expect(201)
  ).body.id;
  const jpeg = Buffer.alloc(2000, 7);
  jpeg.set([0xff, 0xd8, 0xff, 0xe0]);
  ids.attachment = (
    await request(app)
      .post(`/api/v1/me/claims/${ids.claim}/attachments`)
      .set(bearer(worker))
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', 'bill.jpg')
      .send(jpeg)
      .expect(201)
  ).body.id;
  ids.user = (
    await addUser(db, t.organization.id, [{ role: 'receptionist', branchId: t.branch.id }], 'xbu')
  ).id;
});
afterAll(() => db.destroy());

const answer = async (client, route, prefix) => {
  const res = await route.run(client, prefix);
  if (res.body?.error?.code) return `${res.status} ${res.body.error.code}`;
  return Array.isArray(res.body?.data)
    ? `${res.status} n=${res.body.data.length}`
    : `${res.status}`;
};
const answers = async (client) => {
  const out = {};
  for (const r of ROUTES) {
    for (const p of r.prefix ? ['', r.prefix] : [''])
      out[`${r.name} (${p || 'root'})`] = await answer(client, r, p);
  }
  return out;
};
const expectAll = (byName) =>
  Object.fromEntries(
    ROUTES.flatMap((r) =>
      (r.prefix ? ['', r.prefix] : ['']).map((p) => [`${r.name} (${p || 'root'})`, byName[r.name]]),
    ),
  );

describe('high-risk object routes across boundaries', () => {
  it('another organization gets 404 on every route, by root path and alias, and changes nothing', async () => {
    const notFound = Object.fromEntries(ROUTES.map((r) => [r.name, '404 NOT_FOUND']));
    expect(await answers(outsider)).toEqual(
      expectAll({ ...notFound, "list a patient's visits": '200 n=0' }),
    );
    const [patient, employee, user, roles] = await sys(db, (x) =>
      Promise.all([
        x('patients').where({ id: ids.patient }).first('full_name'),
        x('employees').where({ id: ids.employee }).first('full_name'),
        x('users').where({ id: ids.user }).first('full_name'),
        x('user_role_assignments').where({ user_id: ids.user }).pluck('role_key'),
      ]),
    );
    expect(patient.full_name).toBe('Kiran Boundary');
    expect(employee.full_name).toBe('Ravi Boundary');
    expect(user.full_name).not.toBe('Changed Name');
    expect(roles).toEqual(['receptionist']);
    expect(
      await sys(db, (x) => x('payroll_runs').where({ id: ids.run }).first('id')),
    ).toBeDefined();
  });

  it('staff limited to another branch of the same organization get the recorded answers', async () => {
    expect(await answers(eastStaff)).toEqual(
      expectAll({
        // Decided: patients are visible to all branches of a hospital (PROJECT_CONTEXT).
        'read a patient': '200',
        'change a patient': '200',
        'read a bill': '404 NOT_FOUND',
        "list a patient's visits": '200 n=0',
        'read an employee': '404 NOT_FOUND',
        'change an employee': '404 NOT_FOUND',
        // Decided by the owner (2026-12-09): a payroll manager handles only their branches' runs,
        // never a run for the whole organization; an admin role covers the whole organization, so
        // one stored with a branch grants nothing until it is fixed.
        'read a payroll run': '404 NOT_FOUND',
        'delete a payroll run': '404 NOT_FOUND',
        'read a claim': '403 FORBIDDEN',
        'download a claim attachment': '403 FORBIDDEN',
        'change a user': '403 FORBIDDEN',
        "change a user's roles": '403 FORBIDDEN',
      }),
    );
  });
});
