import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addUser, bearer, createTenant, login, setupTestApp } from './helpers.js';
import {
  addDays,
  dayOfWeek,
  localParts,
} from '../../src/products/hrs/modules/hr-attendance/calc.js';

// Owner decision 2026-12-14: working days between an employee's joining date and the day their
// record was added are "not recorded" (unpaid), never "absent", because absences can carry
// penalties. Fictional data only.
const { app, db } = setupTestApp();
const TZ = 'Asia/Kolkata';
const today = localParts(Date.now(), TZ).date;
// A working day (Mon–Sat) at least two days back, in this month or the last.
let past = addDays(today, -2);
while (dayOfWeek(past) === 0) past = addDays(past, -1);
const month = past.slice(0, 7);

let hr;
let emp;

beforeAll(async () => {
  const t = await createTenant(db, 'notrec');
  const token = (
    await login(app, (await addUser(db, t.organization.id, ['hr_manager'], 'hr')).email)
  ).token;
  hr = {
    get: (url) => request(app).get(`/api/v1${url}`).set(bearer(token)),
    post: (url, body) => request(app).post(`/api/v1${url}`).set(bearer(token)).send(body),
  };
  emp = (
    await hr.post('/hr/employees', {
      fullName: 'Nita Newjoiner',
      mobile: '9100000071',
      branchId: t.branch.id,
      joiningDate: addDays(past, -3),
      weeklyOffDays: [],
    })
  ).body;
});

afterAll(() => db.destroy());

describe('days before an employee was added', () => {
  it('are "not recorded" in the month, not absences', async () => {
    const res = await hr.get(`/attendance/employees/${emp.id}/month?month=${month}`);
    expect(res.status).toBe(200);
    const day = res.body.days.find((d) => d.date === past);
    expect(day.status).toBe('not_recorded');
    expect(res.body.days.some((d) => d.date < today && d.status === 'absent')).toBe(false);
  });

  it('are "not recorded" in the daily register', async () => {
    const res = await hr.get(`/attendance/register?date=${past}`);
    expect(res.status).toBe(200);
    const row = res.body.data.find((r) => r.employee.id === emp.id);
    expect(row.day.status).toBe('not_recorded');
  });
});
