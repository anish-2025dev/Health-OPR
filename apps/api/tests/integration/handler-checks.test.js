import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';
import { addDays, dayOfWeek } from '../../src/products/hrs/modules/hr-attendance/calc.js';

/**
 * S-6, part 2: handler-checked routes that validate the body before checking access. With a VALID
 * body and a REAL record, a role without the right must still be refused and nothing may change.
 * (route-authorization.test.js covers every route with placeholder IDs.)
 */
const { app, db, sms } = setupTestApp();
const api = (token) => ({
  get: (url) => request(app).get(`/api/v1${url}`).set(bearer(token)),
  post: (url, body = {}) => request(app).post(`/api/v1${url}`).set(bearer(token)).send(body),
});
const today = new Date().toISOString().slice(0, 10);
const workday = (d) => (dayOfWeek(d) === 0 ? addDays(d, 1) : d);

let hr;
const outsiders = {};
let task;
let regularization;
let leave;

beforeAll(async () => {
  const t = await createTenant(db, 'hchk');
  const staff = async (role) =>
    api((await login(app, (await addUser(db, t.organization.id, [role], role)).email)).token);
  hr = await staff('hr_manager');
  for (const role of ['finance_manager', 'receptionist', 'doctor'])
    outsiders[role] = await staff(role);

  const worker = (
    await hr.post('/hr/employees', {
      fullName: 'Hari Handler',
      mobile: '9690000001',
      branchId: t.branch.id,
      joiningDate: '2025-01-01',
    })
  ).body;
  await request(app)
    .post('/api/v1/auth/employee/request-otp')
    .send({ company: t.organization.slug, mobile: '9690000001' });
  const me = api(
    (
      await request(app)
        .post('/api/v1/auth/employee/verify-otp')
        .send({
          company: t.organization.slug,
          mobile: '9690000001',
          code: sms.lastCodeFor('+919690000001'),
        })
    ).body.accessToken,
  );

  task = (await hr.post('/tasks', { title: 'Restock ward', assignedToEmployeeId: worker.id })).body;
  regularization = (
    await me.post('/me/attendance/regularizations', {
      date: addDays(today, -2),
      checkIn: '09:00',
      checkOut: '18:00',
      reason: 'Forgot to mark attendance',
    })
  ).body;
  const cl = (await hr.post('/leave/types', { name: 'Casual', code: 'cl', annualQuota: 12 })).body;
  const start = workday(addDays(today, 12));
  leave = (
    await me.post('/me/leave/requests', {
      leaveTypeId: cl.id,
      startDate: start,
      endDate: start,
      reason: 'Family function',
    })
  ).body;
  expect(task.id && regularization.id && leave.id).toBeTruthy();
});
afterAll(() => db.destroy());

const refused = (status) => [403, 404].includes(status);

describe('valid requests on real records are still refused for the wrong role', () => {
  it('commenting on a task', async () => {
    for (const [role, a] of Object.entries(outsiders)) {
      const res = await a.post(`/tasks/${task.id}/comments`, { body: 'Done already?' });
      expect(refused(res.status), role).toBe(true);
    }
    const comments = await sys(db, (x) => x('task_comments').where({ task_id: task.id }));
    expect(comments).toHaveLength(0);
  });

  it('rejecting an attendance correction', async () => {
    for (const [role, a] of Object.entries(outsiders)) {
      const res = await a.post(`/attendance/regularizations/${regularization.id}/reject`, {
        comment: 'Not allowed',
      });
      expect(refused(res.status), role).toBe(true);
    }
    const row = await sys(db, (x) =>
      x('attendance_regularizations').where({ id: regularization.id }).first('status'),
    );
    expect(row.status).toBe('pending');
  });

  it('rejecting a leave request', async () => {
    for (const [role, a] of Object.entries(outsiders)) {
      const res = await a.post(`/leave/requests/${leave.id}/reject`, { comment: 'Not allowed' });
      expect(refused(res.status), role).toBe(true);
    }
    const row = await sys(db, (x) => x('leave_requests').where({ id: leave.id }).first('status'));
    expect(row.status).toBe('pending');
  });

  it('reading the leave calendar', async () => {
    for (const [role, a] of Object.entries(outsiders)) {
      const res = await a.get(`/leave/calendar?month=${leave.startDate.slice(0, 7)}`);
      expect(res.status, role).toBe(403);
    }
    // HR (leave.read) does see it, so the request itself is valid.
    const ok = await hr.get(`/leave/calendar?month=${leave.startDate.slice(0, 7)}`);
    expect(ok.body.data.some((r) => r.id === leave.id)).toBe(true);
  });

  it('sending a message to everyone', async () => {
    for (const [role, a] of Object.entries(outsiders)) {
      const res = await a.post('/messages', {
        category: 'general',
        title: 'Hello',
        body: 'A message nobody should be able to send.',
        audience: { type: 'all' },
      });
      expect(res.status, role).toBe(403);
    }
  });
});
