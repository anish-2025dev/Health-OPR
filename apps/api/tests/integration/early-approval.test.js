import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createTenant, bearer, login, setupTestApp } from './helpers.js';
import {
  addDays,
  localParts,
  monthEnd,
} from '../../src/products/hrs/modules/hr-attendance/calc.js';

// Owner decision 2026-12-14: payroll approved before its period ends locks only the days before the
// approval date; later days are still recorded, and those that turn out unpaid are listed on the
// next month's run for HR (nothing is deducted automatically). Fictional data only.
const { app, db } = setupTestApp();
const TZ = 'Asia/Kolkata';
const today = localParts(Date.now(), TZ).date;
const month = today.slice(0, 7);
const nextMonth = addDays(monthEnd(month), 1).slice(0, 7);

let owner;
let worker;
let runId;

beforeAll(async () => {
  const t = await createTenant(db, 'earlyap');
  const token = (await login(app, t.owner.email)).token;
  const call = (method) => (url, body) =>
    request(app)[method](`/api/v1${url}`).set(bearer(token)).send(body);
  owner = { get: call('get'), post: call('post'), put: call('put') };
  worker = (
    await owner.post('/hr/employees', {
      fullName: 'Esha Early',
      mobile: '9750000001',
      branchId: t.branch.id,
      joiningDate: '2025-01-01',
    })
  ).body;
  const basic = (
    await owner.post('/payroll/components', { name: 'Basic', code: 'basic', kind: 'earning' })
  ).body;
  expect(
    (
      await owner.post('/payroll/structures', {
        employeeId: worker.id,
        effectiveFrom: '2025-01-01',
        lines: [{ componentId: basic.id, amount: '31000' }],
      })
    ).status,
  ).toBe(201);
  runId = (await owner.post('/payroll/runs', { month, branchId: t.branch.id })).body.id;
  expect((await owner.post(`/payroll/runs/${runId}/calculate`)).status).toBe(200);
  const approved = await owner.post(`/payroll/runs/${runId}/approve`, { confirm: true });
  expect(approved.body.status).toBe('approved');
});
afterAll(() => db.destroy());

const markDay = (date, status) =>
  owner.put(`/attendance/employees/${worker.id}/days/${date}`, { status, reason: 'Test data' });

describe('payroll approved before the period ends', () => {
  it('locks the days before the approval date only', async () => {
    if (today > `${month}-01`) {
      const before = await markDay(addDays(today, -1), 'present');
      expect(before.status).toBe(409);
      expect(before.body.error.code).toBe('PAYROLL_LOCKED');
    }
    expect((await markDay(today, 'absent')).status).toBe(200);
  });

  it("lists next month the days that turned out unpaid; it doesn't deduct them", async () => {
    const t2 = await owner.post('/payroll/runs', { month: nextMonth, branchId: worker.branchId });
    expect(t2.status).toBe(201);
    const calc = await owner.post(`/payroll/runs/${t2.body.id}/calculate`);
    expect(calc.status).toBe(200);
    const run = (await owner.get(`/payroll/runs/${t2.body.id}`)).body;
    const warning = run.warnings.find((w) => w.code === 'UNPAID_AFTER_APPROVAL');
    expect(warning?.message).toContain(`${today} absent`);
    const item = run.items.find((i) => i.employee.id === worker.id);
    expect(item.metrics.lopDays).toBe(0); // the next month itself has no absences yet
  });
});
