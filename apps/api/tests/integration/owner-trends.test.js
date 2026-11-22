import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';

// P7f: owner dashboard trends and payroll by department. Fictional data only; fixed past months.
const { app, db } = setupTestApp();
let t;
let other;
let owner;

beforeAll(async () => {
  t = await createTenant(db, 'trend');
  other = await createTenant(db, 'trendb');
  owner = (await login(app, t.owner.email)).token;
  const hr = (await login(app, (await addUser(db, t.organization.id, ['hr_manager'], 'hr')).email))
    .token;
  const post = (url, body) => request(app).post(`/api/v1${url}`).set(bearer(hr)).send(body);
  const nursing = (await post('/departments', { name: 'Nursing' })).body;
  const pharmacy = (await post('/departments', { name: 'Pharmacy' })).body;
  const emp = async (fullName, mobile, departmentId, joiningDate) =>
    (
      await post('/hr/employees', {
        fullName,
        mobile,
        departmentId,
        branchId: t.branch.id,
        joiningDate,
      })
    ).body;
  const a = await emp('Asha Nurse', '9740000001', nursing.id, '2025-01-10');
  const b = await emp('Bala Nurse', '9740000002', nursing.id, '2025-05-02');
  const c = await emp('Chetan Pharm', '9740000003', pharmacy.id, '2025-04-15');
  await sys(db, async (x) => {
    await x('employees')
      .where({ id: c.id })
      .update({ exit_date: '2025-05-20', employment_status: 'exited' });
    const day = (employee, date, status, late = false) => ({
      organization_id: t.organization.id,
      employee_id: employee.id,
      branch_id: t.branch.id,
      work_date: date,
      status,
      status_source: 'computed',
      is_late: late,
    });
    await x('attendance_days').insert([
      day(a, '2025-05-05', 'present'),
      day(a, '2025-05-06', 'present', true),
      day(b, '2025-05-06', 'half_day'),
      day(a, '2025-06-02', 'present'),
      day(b, '2025-06-02', 'absent'),
    ]);
    const [run] = await x('payroll_runs')
      .insert({
        organization_id: t.organization.id,
        period_start: '2025-05-01',
        period_end: '2025-05-31',
        status: 'calculated',
      })
      .returning('id');
    const item = (employee, gross, net) => ({
      organization_id: t.organization.id,
      payroll_run_id: run.id,
      employee_id: employee.id,
      gross_earnings: gross,
      total_deductions: (Number(gross) - Number(net)).toFixed(2),
      net_pay: net,
      calculation_snapshot: {},
    });
    await x('payroll_items').insert([
      item(a, '30000.00', '27000.50'),
      item(b, '25000.00', '22500.25'),
      item(c, '20000.00', '19000.10'),
    ]);
    // Approved afterwards: approved payroll is immutable, so items cannot be added once approved.
    await x('payroll_runs')
      .where({ id: run.id })
      .update({ status: 'approved', approved_at: new Date() });
  });
});
afterAll(() => db.destroy());

describe('owner dashboard trends', () => {
  it('six months ending with the chosen month, with exact numbers', async () => {
    const res = await request(app).get('/api/v1/analytics/owner?month=2025-06').set(bearer(owner));
    expect(res.status).toBe(200);
    expect(res.body.trends.map((m) => m.month)).toEqual([
      '2025-01',
      '2025-02',
      '2025-03',
      '2025-04',
      '2025-05',
      '2025-06',
    ]);
    const may = res.body.trends.find((m) => m.month === '2025-05');
    expect(may).toMatchObject({
      headcount: 2, // Asha and Bala at month end; Chetan left on the 20th
      joined: 1,
      exited: 1,
      presentDays: 3,
      lateDays: 1,
      netPayPaise: '6850085', // 27000.50 + 22500.25 + 19000.10 rupees
    });
    const june = res.body.trends.find((m) => m.month === '2025-06');
    expect(june).toMatchObject({ headcount: 2, presentDays: 1, netPayPaise: '0' });
    expect(res.body.trends.find((m) => m.month === '2025-01')).toMatchObject({
      headcount: 1,
      joined: 1,
    });
  });

  it('payroll by department for the chosen month', async () => {
    const res = await request(app).get('/api/v1/analytics/owner?month=2025-05').set(bearer(owner));
    expect(res.body.payrollAnalytics.byDepartment).toEqual([
      { department: 'Nursing', employees: 2, grossPaise: '5500000', netPaise: '4950075' },
      { department: 'Pharmacy', employees: 1, grossPaise: '2000000', netPaise: '1900010' },
    ]);
  });

  it("another organization's dashboard shows none of it", async () => {
    const theirs = (await login(app, other.owner.email)).token;
    const res = await request(app).get('/api/v1/analytics/owner?month=2025-05').set(bearer(theirs));
    expect(res.body.payrollAnalytics.byDepartment).toEqual([]);
    expect(res.body.trends.every((m) => m.headcount === 0 && m.netPayPaise === '0')).toBe(true);
  });
});
