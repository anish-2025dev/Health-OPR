import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';
import {
  addDays,
  dayOfWeek,
  localParts,
  zonedToUtc,
} from '../../src/products/hrs/modules/hr-attendance/calc.js';
import {
  effectiveShift,
  getPolicy,
  loadEmployee,
  recomputeDay,
} from '../../src/products/hrs/modules/hr-attendance/service.js';

// P7e: approved temporary shift changes apply to attendance. Fictional data only.
const { app, db, sms } = setupTestApp();
const api = (token) => ({
  get: (url) => request(app).get(`/api/v1${url}`).set(bearer(token)),
  post: (url, body = {}) => request(app).post(`/api/v1${url}`).set(bearer(token)).send(body),
});
const TZ = 'Asia/Kolkata';
const today = localParts(Date.now(), TZ).date;
const weekday = (d) => (dayOfWeek(d) === 0 ? addDays(d, -1) : d);

let t;
let hr;
let worker;
let workerApi;
let day;
let evening;
let pastDate;

async function employeeToken(mobile) {
  await request(app)
    .post('/api/v1/auth/employee/request-otp')
    .send({ company: t.organization.slug, mobile });
  return (
    await request(app)
      .post('/api/v1/auth/employee/verify-otp')
      .send({ company: t.organization.slug, mobile, code: sms.lastCodeFor(`+91${mobile}`) })
  ).body.accessToken;
}
const hhmm = (v) => (v ? String(v).slice(0, 5) : v);
const dayRow = async () => {
  const row = await sys(db, (x) =>
    x('attendance_days').where({ employee_id: worker.id, work_date: pastDate }).first(),
  );
  return { ...row, shift_start: hhmm(row.shift_start), shift_end: hhmm(row.shift_end) };
};

beforeAll(async () => {
  t = await createTenant(db, 'tshift');
  hr = api(
    (await login(app, (await addUser(db, t.organization.id, ['hr_manager'], 'hr')).email)).token,
  );
  day = (await hr.post('/shifts', { name: 'Day', startTime: '09:00', endTime: '17:00' })).body;
  evening = (await hr.post('/shifts', { name: 'Evening', startTime: '14:00', endTime: '22:00' }))
    .body;
  worker = (
    await hr.post('/hr/employees', {
      fullName: 'Esha Evening',
      mobile: '9730000001',
      branchId: t.branch.id,
      joiningDate: '2025-01-01',
      shiftId: day.id,
      weeklyOffDays: [],
    })
  ).body;
  expect(worker.id).toBeTruthy();
  workerApi = api(await employeeToken('9730000001'));

  // A past working day on which the employee came in at 14:05 and left at 22:00.
  pastDate = weekday(addDays(today, -3));
  await sys(db, (x) =>
    x('attendance_punches').insert([
      {
        organization_id: t.organization.id,
        employee_id: worker.id,
        branch_id: t.branch.id,
        work_date: pastDate,
        punched_at: zonedToUtc(pastDate, '14:05', TZ),
        punch_type: 'in',
        source: 'manual',
        reason: 'Test data',
      },
      {
        organization_id: t.organization.id,
        employee_id: worker.id,
        branch_id: t.branch.id,
        work_date: pastDate,
        punched_at: zonedToUtc(pastDate, '22:00', TZ),
        punch_type: 'out',
        source: 'manual',
        reason: 'Test data',
      },
    ]),
  );
  await sys(db, async (x) => {
    const emp = await loadEmployee(x, t.organization.id, worker.id);
    await recomputeDay(x, {
      organizationId: t.organization.id,
      emp,
      workDate: pastDate,
      policy: await getPolicy(x, t.organization.id),
    });
  });
});
afterAll(() => db.destroy());

describe('temporary shift changes', () => {
  it('before approval the day is judged against the normal Day shift (late)', async () => {
    const row = await dayRow();
    expect(row).toMatchObject({ shift_start: '09:00', is_late: true });
  });

  it('approving a temporary Evening shift recalculates that day: 5 minutes after 14:00 is within the grace period, so not late', async () => {
    const req = await workerApi.post('/me/shift-requests', {
      requestType: 'temporary',
      requestedShiftId: evening.id,
      effectiveFrom: pastDate,
      effectiveTo: pastDate,
      reason: 'Covering the evening clinic',
    });
    expect(req.status).toBe(201);
    await hr.post(`/shift-requests/${req.body.id}/decide`, { status: 'approved' }).expect(200);
    const row = await dayRow();
    expect(row).toMatchObject({
      shift_start: '14:00',
      shift_end: '22:00',
      is_late: false,
      late_minutes: 5,
    });
  });

  it('only inside the window: the day after uses the normal shift again', async () => {
    const shiftOn = (date) =>
      sys(db, async (x) =>
        effectiveShift(
          x,
          t.organization.id,
          await loadEmployee(x, t.organization.id, worker.id),
          date,
        ),
      );
    expect((await shiftOn(pastDate)).name).toBe('Evening');
    expect((await shiftOn(addDays(pastDate, 1))).name).toBe('Day');
  });

  it("today's screen shows a temporary shift that covers today", async () => {
    const req = await workerApi.post('/me/shift-requests', {
      requestType: 'temporary',
      requestedShiftId: evening.id,
      effectiveFrom: today,
      reason: 'Evening today',
    });
    expect((await workerApi.get('/me/attendance/today')).body.shift.name).toBe('Day');
    await hr.post(`/shift-requests/${req.body.id}/decide`, { status: 'approved' }).expect(200);
    const res = await workerApi.get('/me/attendance/today');
    expect(res.body.shift).toMatchObject({ name: 'Evening', temporary: true });
  });

  it('a rejected temporary change has no effect; payroll-locked days are not touched', async () => {
    const locked = weekday(addDays(pastDate, -2));
    await sys(db, (x) =>
      x('attendance_days').insert({
        organization_id: t.organization.id,
        employee_id: worker.id,
        branch_id: t.branch.id,
        work_date: locked,
        shift_start: '09:00',
        shift_end: '17:00',
        status: 'present',
        status_source: 'computed',
        locked_at: new Date(),
      }),
    );
    const rejected = await workerApi.post('/me/shift-requests', {
      requestType: 'temporary',
      requestedShiftId: evening.id,
      effectiveFrom: locked,
      effectiveTo: locked,
      reason: 'Please',
    });
    await hr
      .post(`/shift-requests/${rejected.body.id}/decide`, {
        status: 'rejected',
        decisionComment: 'No cover needed',
      })
      .expect(200);
    const approved = await workerApi.post('/me/shift-requests', {
      requestType: 'temporary',
      requestedShiftId: evening.id,
      effectiveFrom: locked,
      effectiveTo: locked,
      reason: 'Covering',
    });
    await hr.post(`/shift-requests/${approved.body.id}/decide`, { status: 'approved' }).expect(200);
    const row = await sys(db, (x) =>
      x('attendance_days').where({ employee_id: worker.id, work_date: locked }).first(),
    );
    expect(hhmm(row.shift_start)).toBe('09:00'); // locked day unchanged
  });
});
