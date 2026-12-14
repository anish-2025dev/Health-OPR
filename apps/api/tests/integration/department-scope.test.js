import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';

// P7b / Q-11: department managers see tasks and shift requests of their own department only.
const { app, db, sms } = setupTestApp();
const api = (token) => ({
  get: (url) => request(app).get(`/api/v1${url}`).set(bearer(token)),
  post: (url, body = {}) => request(app).post(`/api/v1${url}`).set(bearer(token)).send(body),
});

let t;
let hr;
let deptManager;
let deptManagerToken;
let unlinkedManager;
let a1;
let b1;
let a1Token;
let b1Token;
let shift;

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

beforeAll(async () => {
  t = await createTenant(db, 'dept');
  hr = api(
    (await login(app, (await addUser(db, t.organization.id, ['hr_manager'], 'hr')).email)).token,
  );
  const depA = (await hr.post('/departments', { name: 'Nursing' })).body;
  const depB = (await hr.post('/departments', { name: 'Pharmacy' })).body;
  shift = (await hr.post('/shifts', { name: 'Day', startTime: '09:00', endTime: '17:00' })).body;
  const newEmp = async (fullName, mobile, departmentId) =>
    (
      await hr.post('/hr/employees', {
        fullName,
        mobile,
        departmentId,
        branchId: t.branch.id,
        joiningDate: '2025-01-01',
      })
    ).body;
  // The department manager's own employee record is in Nursing; nobody reports to them.
  const managerUser = await addUser(db, t.organization.id, ['department_manager'], 'dm');
  const managerEmp = await newEmp('Dina Deptmanager', '9700000001', depA.id);
  await sys(db, (x) =>
    x('employees').where({ id: managerEmp.id }).update({ user_id: managerUser.id }),
  );
  deptManagerToken = (await login(app, managerUser.email)).token;
  deptManager = api(deptManagerToken);
  unlinkedManager = api(
    (await login(app, (await addUser(db, t.organization.id, ['department_manager'], 'dm2')).email))
      .token,
  );
  a1 = await newEmp('Anil Nursing', '9700000002', depA.id);
  b1 = await newEmp('Bina Pharmacy', '9700000003', depB.id);
  a1Token = await employeeToken('9700000002');
  b1Token = await employeeToken('9700000003');
});
afterAll(() => db.destroy());

describe('tasks', () => {
  let taskA;
  let taskB;
  beforeAll(async () => {
    taskA = (await hr.post('/tasks', { title: 'Nursing task', assignedToEmployeeId: a1.id })).body;
    taskB = (await hr.post('/tasks', { title: 'Pharmacy task', assignedToEmployeeId: b1.id })).body;
  });

  it('lists only their own department, and the menu flag says so', async () => {
    const list = await deptManager.get('/tasks');
    expect(list.status).toBe(200);
    expect(list.body.data.map((x) => x.id)).toEqual([taskA.id]);
    const me = await deptManager.get('/auth/me');
    expect(me.body.departmentScope).toBeTruthy();
    const stats = await deptManager.get('/tasks/analytics');
    expect(stats.body.summary.total).toBe(1);
  });

  it("opens and updates their department's task; another department's looks absent", async () => {
    expect((await deptManager.get(`/tasks/${taskA.id}`)).status).toBe(200);
    expect((await deptManager.get(`/tasks/${taskB.id}`)).status).toBe(404);
    expect((await deptManager.post(`/tasks/${taskB.id}/comments`, { body: 'Hi' })).status).toBe(
      404,
    );
  });

  it('assigns work only inside their department', async () => {
    expect(
      (await deptManager.post('/tasks', { title: 'Check stock', assignedToEmployeeId: a1.id }))
        .status,
    ).toBe(201);
    expect(
      (await deptManager.post('/tasks', { title: 'Check stock', assignedToEmployeeId: b1.id }))
        .status,
    ).toBe(403);
  });

  it('a department manager with no linked employee record sees nothing', async () => {
    expect((await unlinkedManager.get('/tasks')).status).toBe(403);
    expect((await unlinkedManager.get('/shift-requests')).status).toBe(403);
  });
});

describe('shift requests', () => {
  let reqA;
  let reqB;
  beforeAll(async () => {
    const ask = (token) =>
      api(token).post('/me/shift-requests', {
        requestType: 'permanent',
        requestedShiftId: shift.id,
        reason: 'Prefer days',
      });
    reqA = (await ask(a1Token)).body;
    reqB = (await ask(b1Token)).body;
    expect(reqA.id && reqB.id).toBeTruthy();
  });

  it('lists and decides only their own department', async () => {
    const list = await deptManager.get('/shift-requests');
    expect(list.body.data.map((x) => x.id)).toEqual([reqA.id]);
    const other = await deptManager.post(`/shift-requests/${reqB.id}/decide`, {
      status: 'approved',
    });
    expect(other.status).toBe(403);
    const own = await deptManager.post(`/shift-requests/${reqA.id}/decide`, { status: 'approved' });
    expect(own.status).toBe(200);
  });

  it('HR still sees every department', async () => {
    const list = await hr.get('/shift-requests');
    expect(list.body.data.map((x) => x.id).sort()).toEqual([reqA.id, reqB.id].sort());
  });
});

describe('messages to a team or department, with priority and read status (Q-11, Q-12)', () => {
  let messageId;

  it('a department manager messages their own department, not another one', async () => {
    const options = await deptManager.get('/messages/options');
    expect(options.body.departments.map((d) => d.name)).toEqual(['Nursing']);
    const deps = await hr.get('/departments');
    const nursing = deps.body.data.find((d) => d.name === 'Nursing');
    const pharmacy = deps.body.data.find((d) => d.name === 'Pharmacy');
    const own = await deptManager.post('/messages', {
      category: 'general',
      title: 'Ward meeting',
      body: 'Ward meeting at 4 pm today.',
      audience: { type: 'department', departmentId: nursing.id },
      priority: 'important',
    });
    expect(own.status).toBe(201);
    messageId = own.body.id;
    const other = await deptManager.post('/messages', {
      category: 'general',
      title: 'Hello',
      body: 'Not my department.',
      audience: { type: 'department', departmentId: pharmacy.id },
    });
    expect(other.status).toBe(403);
    const payroll = await deptManager.post('/messages', {
      category: 'payroll',
      title: 'Salary',
      body: 'Payroll messages are for HR/Payroll only.',
      audience: { type: 'department', departmentId: nursing.id },
    });
    expect(payroll.status).toBe(403);
    const person = await deptManager.post('/messages', {
      category: 'general',
      title: 'Hello there',
      body: 'Direct message outside my department.',
      audience: { type: 'employees', employeeIds: [b1.id] },
    });
    expect(person.status).toBe(403);
  });

  it('important unread messages come first in the inbox', async () => {
    await hr.post('/messages', {
      category: 'general',
      title: 'Newer but normal',
      body: 'Canteen menu updated.',
      audience: { type: 'all' },
    });
    const inbox = await api(a1Token).get('/me/messages');
    expect(inbox.body.data[0]).toMatchObject({ title: 'Ward meeting', priority: 'important' });
    expect(inbox.body.data.map((m) => m.title)).not.toContain('Hello');
  });

  it('the sender sees who has read it; nobody else can', async () => {
    await api(a1Token).post(`/me/messages/${messageId}/read`);
    const res = await deptManager.get(`/messages/sent/${messageId}/recipients`);
    expect(res.status).toBe(200);
    const a1Row = res.body.data.find((r) => r.employee.id === a1.id);
    expect(a1Row.readAt).not.toBeNull();
    expect(res.body.data.some((r) => r.readAt === null)).toBe(true);
    // HR (employees.manage) may look; a sender who did not write it may not.
    expect((await hr.get(`/messages/sent/${messageId}/recipients`)).status).toBe(200);
    const pm = api(
      (
        await login(
          app,
          (
            await addUser(
              db,
              t.organization.id,
              [{ role: 'payroll_manager', branchId: t.branch.id }],
              'pm',
            )
          ).email,
        )
      ).token,
    );
    expect((await pm.get(`/messages/sent/${messageId}/recipients`)).status).toBe(404);
  });
});
