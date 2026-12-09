import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';
import {
  addDays,
  dayOfWeek,
  localParts,
} from '../../src/products/hrs/modules/hr-attendance/calc.js';

// P7c: leave approver per leave type and "request more information". Fictional data only.
const { app, db, sms } = setupTestApp();
const today = localParts(Date.now(), 'Asia/Kolkata').date;
const workday = (d) => (dayOfWeek(d) === 0 ? addDays(d, 1) : d);
const api = (token) => ({
  get: (url) => request(app).get(`/api/v1${url}`).set(bearer(token)),
  post: (url, body = {}) => request(app).post(`/api/v1${url}`).set(bearer(token)).send(body),
  patch: (url, body = {}) => request(app).patch(`/api/v1${url}`).set(bearer(token)).send(body),
});

let t;
let hr;
let owner;
let managerApi;
let workerApi;
let types = {};
let offset = 10;

async function employeeToken(mobile) {
  await sys(db, (x) =>
    x('otp_challenges').update({ created_at: x.raw("created_at - interval '1 minute'") }),
  );
  await request(app)
    .post('/api/v1/auth/employee/request-otp')
    .send({ company: t.organization.slug, mobile });
  return (
    await request(app)
      .post('/api/v1/auth/employee/verify-otp')
      .send({ company: t.organization.slug, mobile, code: sms.lastCodeFor(`+91${mobile}`) })
  ).body.accessToken;
}
/** A one-day request of `type` on a fresh working day. */
async function ask(type) {
  offset += 2;
  const day = workday(addDays(today, offset));
  const res = await workerApi.post('/me/leave/requests', {
    leaveTypeId: types[type].id,
    startDate: day,
    endDate: day,
    reason: 'Family function',
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body;
}

beforeAll(async () => {
  t = await createTenant(db, 'lvap');
  hr = api(
    (await login(app, (await addUser(db, t.organization.id, ['hr_manager'], 'hr')).email)).token,
  );
  owner = api((await login(app, t.owner.email)).token);
  const manager = (
    await hr.post('/hr/employees', {
      fullName: 'Tara Teamlead',
      mobile: '9710000001',
      branchId: t.branch.id,
      joiningDate: '2025-01-01',
    })
  ).body;
  await hr
    .post('/hr/employees', {
      fullName: 'Wasim Worker',
      mobile: '9710000002',
      branchId: t.branch.id,
      joiningDate: '2025-01-01',
      reportingManagerId: manager.id,
    })
    .expect(201);
  managerApi = api(await employeeToken('9710000001'));
  workerApi = api(await employeeToken('9710000002'));
  for (const [code, approver] of [
    ['MGR', 'manager'],
    ['TWO', 'manager_then_hr'],
    ['HRO', 'hr'],
    ['OWN', 'owner'],
  ]) {
    const res = await hr.post('/leave/types', {
      name: `Leave ${code}`,
      code,
      annualQuota: 20,
      approver,
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      approver,
      approvalLevels: approver === 'manager_then_hr' ? 2 : 1,
    });
    types[code] = res.body;
  }
});
afterAll(() => db.destroy());

describe('approver per leave type', () => {
  it('manager: the team leader approves in one step', async () => {
    const r = await ask('MGR');
    const res = await managerApi.post(`/leave/requests/${r.id}/approve`);
    expect(res.body.status).toBe('approved');
  });

  it('manager then HR: the team leader approves level 1, only HR approves level 2', async () => {
    const r = await ask('TWO');
    const first = await managerApi.post(`/leave/requests/${r.id}/approve`);
    expect(first.body).toMatchObject({ status: 'pending', approvalLevel: 2 });
    expect((await managerApi.post(`/leave/requests/${r.id}/approve`)).status).toBe(404);
    expect((await hr.post(`/leave/requests/${r.id}/approve`)).body.status).toBe('approved');
  });

  it('HR only: the team leader cannot decide', async () => {
    const r = await ask('HRO');
    expect((await managerApi.post(`/leave/requests/${r.id}/approve`)).status).toBe(404);
    expect((await hr.post(`/leave/requests/${r.id}/approve`)).body.status).toBe('approved');
  });

  it('owner only: neither the team leader nor HR can decide; the owner can', async () => {
    const r = await ask('OWN');
    expect((await managerApi.post(`/leave/requests/${r.id}/approve`)).status).toBe(404);
    expect((await hr.post(`/leave/requests/${r.id}/approve`)).status).toBe(404);
    const list = await hr.get('/leave/requests?status=pending');
    expect(list.body.data.find((x) => x.id === r.id)?.canDecide).toBe(false);
    expect((await owner.post(`/leave/requests/${r.id}/approve`)).body.status).toBe('approved');
  });

  it('an older client sending approvalLevels still works and keeps both fields in step', async () => {
    const res = await hr.patch(`/leave/types/${types.MGR.id}`, { approvalLevels: 2 });
    expect(res.body).toMatchObject({ approver: 'manager_then_hr', approvalLevels: 2 });
    await hr.patch(`/leave/types/${types.MGR.id}`, { approver: 'manager' });
  });
});

describe('editing a leave type', () => {
  it('changes only the fields sent (a PATCH never resets quota or other settings)', async () => {
    const created = (
      await hr.post('/leave/types', {
        name: 'Study leave',
        code: 'STU',
        annualQuota: 6,
        isPaid: false,
        minNoticeDays: 7,
        maxConsecutiveDays: 3,
        approver: 'hr',
      })
    ).body;
    const res = await hr.patch(`/leave/types/${created.id}`, { name: 'Exam leave' });
    expect(res.body).toMatchObject({
      name: 'Exam leave',
      annualQuota: 6,
      isPaid: false,
      minNoticeDays: 7,
      maxConsecutiveDays: 3,
      approver: 'hr',
    });
  });
});

describe('request more information', () => {
  let r;
  beforeAll(async () => {
    r = await ask('MGR');
  });

  it('the approver asks; the employee is told in the app; approval waits for the answer', async () => {
    const asked = await managerApi.post(`/leave/requests/${r.id}/request-info`, {
      question: 'Is this for the whole day?',
    });
    expect(asked.status).toBe(200);
    expect(asked.body.info).toMatchObject({
      question: 'Is this for the whole day?',
      waitingForEmployee: true,
    });
    const inbox = await workerApi.get('/me/messages');
    expect(inbox.body.data[0]).toMatchObject({ category: 'leave', priority: 'important' });
    expect(inbox.body.data[0].body).not.toMatch(/Family function/); // no request details beyond the question
    const early = await managerApi.post(`/leave/requests/${r.id}/approve`);
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('WAITING_FOR_EMPLOYEE');
  });

  it('only the employee answers, once; then it can be approved', async () => {
    expect(
      (await managerApi.post(`/me/leave/requests/${r.id}/answer`, { answer: 'x' })).status,
    ).toBe(404);
    const answered = await workerApi.post(`/me/leave/requests/${r.id}/answer`, {
      answer: 'Yes, the whole day.',
    });
    expect(answered.body.info).toMatchObject({
      answer: 'Yes, the whole day.',
      waitingForEmployee: false,
    });
    expect(
      (await workerApi.post(`/me/leave/requests/${r.id}/answer`, { answer: 'again' })).status,
    ).toBe(409);
    expect((await managerApi.post(`/leave/requests/${r.id}/approve`)).body.status).toBe('approved');
  });

  it('someone who cannot decide cannot ask either', async () => {
    const other = await ask('HRO');
    const res = await managerApi.post(`/leave/requests/${other.id}/request-info`, {
      question: 'Why?',
    });
    expect(res.status).toBe(404);
    // A request waiting for an answer can still be rejected.
    await hr
      .post(`/leave/requests/${other.id}/request-info`, { question: 'Which event?' })
      .expect(200);
    const rejected = await hr.post(`/leave/requests/${other.id}/reject`, {
      comment: 'Team on duty',
    });
    expect(rejected.body.status).toBe('rejected');
  });
});
