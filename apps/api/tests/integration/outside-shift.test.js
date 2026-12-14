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
  getPolicy,
  loadEmployee,
  recomputeDay,
} from '../../src/products/hrs/modules/hr-attendance/service.js';

// Owner decision 2026-12-14: a check-in more than 2 hours before the shift starts is allowed, but
// the day is flagged "outside shift" for HR. Fictional data only.
const { app, db } = setupTestApp();
const TZ = 'Asia/Kolkata';
const today = localParts(Date.now(), TZ).date;
let pastDate = addDays(today, -2);
while (dayOfWeek(pastDate) === 0) pastDate = addDays(pastDate, -1);

let t;
let hr;
const people = {};

async function checkIn(emp, hhmm) {
  await sys(db, async (x) => {
    await x('attendance_punches').insert({
      organization_id: t.organization.id,
      employee_id: emp.id,
      branch_id: t.branch.id,
      work_date: pastDate,
      punched_at: zonedToUtc(pastDate, hhmm, TZ),
      punch_type: 'in',
      source: 'manual',
      reason: 'Test data',
    });
    await recomputeDay(x, {
      organizationId: t.organization.id,
      emp: await loadEmployee(x, t.organization.id, emp.id),
      workDate: pastDate,
      policy: await getPolicy(x, t.organization.id),
    });
  });
}

beforeAll(async () => {
  t = await createTenant(db, 'outshift');
  const token = (
    await login(app, (await addUser(db, t.organization.id, ['hr_manager'], 'hr')).email)
  ).token;
  hr = {
    get: (url) => request(app).get(`/api/v1${url}`).set(bearer(token)),
    post: (url, body) => request(app).post(`/api/v1${url}`).set(bearer(token)).send(body),
  };
  const night = (await hr.post('/shifts', { name: 'Night', startTime: '22:00', endTime: '06:00' }))
    .body;
  const day = (await hr.post('/shifts', { name: 'Day', startTime: '09:00', endTime: '17:00' }))
    .body;
  const add = async (fullName, mobile, shiftId) =>
    (
      await hr.post('/hr/employees', {
        fullName,
        mobile,
        branchId: t.branch.id,
        joiningDate: '2025-01-01',
        shiftId,
        weeklyOffDays: [],
      })
    ).body;
  people.nina = await add('Nina Night', '9740000001', night.id);
  people.dev = await add('Dev Day', '9740000002', day.id);
  await checkIn(people.nina, '13:48'); // 8 h 12 min before 22:00
  await checkIn(people.dev, '08:15'); // 45 min early: normal
});
afterAll(() => db.destroy());

describe('check-in far before the shift', () => {
  it('is flagged "outside shift" in the daily register', async () => {
    const res = await hr.get(`/attendance/register?date=${pastDate}`);
    expect(res.status).toBe(200);
    const dayOf = (emp) => res.body.data.find((r) => r.employee.id === emp.id).day;
    expect(dayOf(people.nina)).toMatchObject({ outsideShift: true, earlyMinutes: 492 });
    expect(dayOf(people.dev)).toMatchObject({ outsideShift: false, earlyMinutes: 45 });
  });

  it('is flagged in the employee month', async () => {
    const res = await hr.get(
      `/attendance/employees/${people.nina.id}/month?month=${pastDate.slice(0, 7)}`,
    );
    expect(res.status).toBe(200);
    expect(res.body.days.find((d) => d.date === pastDate)).toMatchObject({ outsideShift: true });
  });
});
