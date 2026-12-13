import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';
import {
  addDays,
  dayOfWeek,
  localParts,
} from '../../src/products/hrs/modules/hr-attendance/calc.js';
import { localDate } from '../../src/products/opr/modules/clinic/calc.js';

// QA Q5: requests that race. Real PostgreSQL, real API, many requests fired at once with
// Promise.all. Each test states what must hold however the requests interleave. Fictional people only.
const { app, db, sms } = setupTestApp();

const api = (token) => ({
  get: (url) => request(app).get(`/api/v1${url}`).set(bearer(token)),
  post: (url, body = {}, headers = {}) =>
    request(app).post(`/api/v1${url}`).set(bearer(token)).set(headers).send(body),
  put: (url, body) => request(app).put(`/api/v1${url}`).set(bearer(token)).send(body),
});

// Queue tests use "today": run the clinic in a timezone where it is currently daytime (as clinic.test.js).
const ZONES = ['Asia/Kolkata', 'Europe/London', 'America/New_York', 'Asia/Tokyo'];
const localHour = (zone) =>
  Number(
    new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }).format(
      new Date(),
    ),
  );
const clinicZone = ZONES.find((z) => localHour(z) >= 3 && localHour(z) <= 20) ?? 'Asia/Kolkata';
const allDay = [0, 1, 2, 3, 4, 5, 6].map((d) => ({
  dayOfWeek: d,
  startTime: '00:00',
  endTime: '23:55',
  slotMinutes: 5,
  patientsPerSlot: 1,
}));

let t;
let owner;
let reception;
let hr;
let doctor;
let patients;
let workerApi;
let managerApi;
let finance;
let payroll;
let worker;

async function employeeToken(company, mobile) {
  await sys(db, (x) =>
    x('otp_challenges').update({ created_at: x.raw("created_at - interval '1 minute'") }),
  );
  await request(app).post('/api/v1/auth/employee/request-otp').send({ company, mobile });
  const res = await request(app)
    .post('/api/v1/auth/employee/verify-otp')
    .send({ company, mobile, code: sms.lastCodeFor(`+91${mobile}`) });
  return res.body.accessToken;
}

beforeAll(async () => {
  t = await createTenant(db, 'race');
  await sys(db, (x) => x('branches').where({ id: t.branch.id }).update({ timezone: clinicZone }));
  owner = api((await login(app, t.owner.email)).token);
  reception = api(
    (await login(app, (await addUser(db, t.organization.id, ['receptionist'], 'rec')).email)).token,
  );
  hr = api(
    (await login(app, (await addUser(db, t.organization.id, ['hr_manager'], 'hr')).email)).token,
  );
  doctor = (await owner.post('/doctors', { displayName: 'Dr. Race Test', branchId: t.branch.id }))
    .body;
  await owner.put(`/doctors/${doctor.id}/schedule`, { sessions: allDay });
  patients = await sys(db, (x) =>
    x('patients')
      .insert(
        Array.from({ length: 12 }, (_, i) => ({
          organization_id: t.organization.id,
          patient_number: `R-${randomUUID().slice(0, 8).toUpperCase()}`,
          full_name: `Race Patient ${i + 1}`,
          registration_source: 'reception',
        })),
      )
      .returning('*'),
  );
  const year = Number(localParts(Date.now(), 'Asia/Kolkata').date.slice(0, 4));
  const manager = (
    await hr.post('/hr/employees', {
      fullName: 'Rhea Manager',
      mobile: '9300000101',
      branchId: t.branch.id,
      joiningDate: `${year - 1}-01-01`,
    })
  ).body;
  worker = (
    await hr.post('/hr/employees', {
      fullName: 'Ravi Worker',
      mobile: '9300000102',
      branchId: t.branch.id,
      joiningDate: `${year - 1}-01-01`,
      reportingManagerId: manager.id,
    })
  ).body;
  workerApi = api(await employeeToken(t.organization.slug, '9300000102'));
  managerApi = api(await employeeToken(t.organization.slug, '9300000101'));
  const staff = async (roles, label) =>
    api((await login(app, (await addUser(db, t.organization.id, roles, label)).email)).token);
  finance = await staff(['finance_manager'], 'fin');
  payroll = await staff([{ role: 'payroll_manager', branchId: t.branch.id }], 'pay');
});
afterAll(() => db.destroy());

describe('clinic: bookings and tokens under concurrency', () => {
  it('the same booking sent five times at once with one idempotency key books once', async () => {
    const tomorrow = addDays(localDate(clinicZone), 1);
    const slot = (
      await reception.get(`/doctors/${doctor.id}/slots?date=${tomorrow}`)
    ).body.slots.find((s) => s.available);
    const body = { patientId: patients[0].id, doctorId: doctor.id, slotStart: slot.start };
    const headers = { 'Idempotency-Key': 'race-booking-0001' };
    const results = await Promise.all(
      Array.from({ length: 5 }, () => reception.post('/appointments', body, headers)),
    );
    for (const r of results) expect([200, 201]).toContain(r.status);
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    const stored = await sys(db, (x) =>
      x('appointments').where({ organization_id: t.organization.id, patient_id: patients[0].id }),
    );
    expect(stored).toHaveLength(1);
  });

  it('eight walk-ins registered at once get eight different, consecutive tokens', async () => {
    const results = await Promise.all(
      patients
        .slice(2, 10)
        .map((p) => reception.post('/queue/walk-ins', { patientId: p.id, doctorId: doctor.id })),
    );
    for (const r of results) expect(r.status).toBe(201);
    const tokens = results.map((r) => r.body.token).sort((a, b) => a - b);
    expect(new Set(tokens).size).toBe(8);
    expect(tokens.at(-1) - tokens[0]).toBe(7);
  });

  it('the same patient added to the queue twice at once is queued once', async () => {
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        reception.post('/queue/walk-ins', { patientId: patients[10].id, doctorId: doctor.id }),
      ),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    for (const r of results.filter((x) => x.status !== 201)) {
      expect(r.status).toBeLessThan(500);
      expect(r.body.error.code).toBe('ALREADY_BOOKED');
    }
  });
});

describe('leave: the balance can never be overdrawn by parallel requests', () => {
  it('four one-day requests at once against a quota of two: exactly two are accepted', async () => {
    const type = (
      await hr.post('/leave/types', {
        name: 'Race Leave',
        code: 'RL',
        annualQuota: 2,
        accrual: 'yearly_upfront',
      })
    ).body;
    // Four working days (Sunday is the week off) in one leave year, well after any notice period.
    const today = localParts(Date.now(), 'Asia/Kolkata').date;
    let d = addDays(today, 14);
    if (d.slice(0, 4) !== addDays(d, 10).slice(0, 4)) d = `${Number(d.slice(0, 4)) + 1}-01-12`;
    const days = [];
    while (days.length < 4) {
      if (dayOfWeek(d) !== 0) days.push(d);
      d = addDays(d, 1);
    }
    const results = await Promise.all(
      days.map((day, i) =>
        workerApi.post('/me/leave/requests', {
          leaveTypeId: type.id,
          startDate: day,
          endDate: day,
          reason: `Race request ${i + 1}`,
        }),
      ),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(2);
    for (const r of results.filter((x) => x.status !== 201)) {
      expect(r.body.error.code).toBe('INSUFFICIENT_BALANCE');
    }
    // Read the leave year the requests fall in: near the end of December they are moved to January,
    // while the balances default to the current year.
    const year = days[0].slice(0, 4);
    const balances = (await workerApi.get(`/me/leave/balances?year=${year}`)).body.balances;
    const rl = balances.find((b) => b.type.code === 'RL');
    expect(rl.pending).toBe(2);
    expect(rl.available).toBe(0);
  });
});

describe('financial requests: idempotency under concurrency', () => {
  it('the same claim sent five times at once with one idempotency key is stored once', async () => {
    const body = {
      claimType: 'insurance',
      requestedAmount: '1500000',
      purpose: 'Race test insurance claim (fictional)',
      idempotencyKey: 'race-claim-0001',
    };
    const results = await Promise.all(
      Array.from({ length: 5 }, () => workerApi.post('/me/claims', body)),
    );
    for (const r of results) expect(r.status).toBeLessThan(500);
    const stored = await sys(db, (x) =>
      x('employee_claims').where({
        organization_id: t.organization.id,
        idempotency_key: 'race-claim-0001',
      }),
    );
    expect(stored).toHaveLength(1);
    const ok = results.filter((r) => r.status === 201);
    expect(ok.length).toBeGreaterThan(0);
    for (const r of ok) expect(r.body.id).toBe(stored[0].id);
  });
});

describe('financial requests: a request key belongs to the employee who used it', () => {
  it('another employee reusing the key gets a conflict, never the first employee’s claim', async () => {
    const res = await managerApi.post('/me/claims', {
      claimType: 'insurance',
      purpose: 'Different employee, same key',
      idempotencyKey: 'race-claim-0001',
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(JSON.stringify(res.body)).not.toContain('Ravi');
  });
});

describe('loans: parallel repayments and a payroll approved twice at once', () => {
  const claimRow = (id) => sys(db, (x) => x('employee_claims').where({ id }).first());
  const payrollRepayments = (runId) =>
    sys(db, (x) => x('claim_repayments').where({ payroll_run_id: runId, source: 'payroll' }));
  // A paid-out loan for the worker: amounts in paise, fictional bank references.
  const paidLoan = async (amount, months, paidOn) => {
    const loan = (
      await workerApi.post('/me/claims', {
        claimType: 'loan',
        requestedAmount: amount,
        purpose: `Race test loan ${paidOn} (fictional)`,
        durationMonths: months,
      })
    ).body;
    await hr.post(`/hr/claims/${loan.id}/decide`, { status: 'approved' }).expect(200);
    await finance
      .post(`/hr/claims/${loan.id}/payout`, { paidOn, reference: `UTR-FAKE-${paidOn}` })
      .expect(200);
    return loan.id;
  };
  let firstLoan;
  let secondLoan;

  beforeAll(async () => {
    await owner
      .put('/hr/claims/loan-settings', {
        loans: { enabled: true, hrLimit: '2000000' },
        advances: { enabled: false, hrLimit: '500000' },
      })
      .expect(200);
    firstLoan = await paidLoan('1000000', 4, '2025-06-10'); // ₹10,000
    secondLoan = await paidLoan('1200000', 3, '2025-06-20'); // ₹12,000, ₹4,000 a month
    const basic = (
      await owner.post('/payroll/components', { name: 'Basic', code: 'basic', kind: 'earning' })
    ).body;
    await payroll
      .post('/payroll/structures', {
        employeeId: worker.id,
        effectiveFrom: '2025-01-01',
        lines: [{ componentId: basic.id, amount: '30000' }],
      })
      .expect(201);
  });

  it('five repayments of ₹3,000 at once against ₹10,000: three are accepted, never more', async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        hr.post(`/hr/claims/${firstLoan}/repay`, { amount: '300000' }),
      ),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(3);
    for (const r of results.filter((x) => x.status !== 200)) {
      expect(r.body.error.code).toBe('REPAYMENT_EXCEEDS_OUTSTANDING');
    }
    expect(await claimRow(firstLoan)).toMatchObject({
      repaid_amount: '900000',
      repayment_complete: false,
    });
    const rows = await sys(db, (x) => x('claim_repayments').where({ claim_id: firstLoan }));
    expect(rows.map((r) => r.amount)).toEqual(['300000', '300000', '300000']);
  });

  it('an approval refused half-way leaves nothing behind: no repayment, audit or message', async () => {
    const run = (await payroll.post('/payroll/runs', { month: '2025-07', branchId: t.branch.id }))
      .body;
    await payroll.post(`/payroll/runs/${run.id}/calculate`).expect(200);
    // Both loans are deducted; the second (paid out later) is posted after the first.
    const item = (await payroll.get(`/payroll/runs/${run.id}`)).body.items.find(
      (i) => i.employee?.id === worker.id || i.employeeId === worker.id,
    );
    expect(item.lines.filter((l) => l.code === 'LOAN')).toHaveLength(2);
    // The second loan's balance changes after calculation, so its posting fails after the first
    // loan's repayment was already written in the same transaction.
    await hr.post(`/hr/claims/${secondLoan}/repay`, { amount: '1000000' }).expect(200);
    const refused = await owner.post(`/payroll/runs/${run.id}/approve`, { confirm: true });
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('LOAN_BALANCE_CHANGED');

    expect((await sys(db, (x) => x('payroll_runs').where({ id: run.id }).first())).status).toBe(
      'calculated',
    );
    expect((await claimRow(firstLoan)).repaid_amount).toBe('900000');
    expect((await claimRow(secondLoan)).repaid_amount).toBe('1000000');
    expect(await payrollRepayments(run.id)).toEqual([]);
    const audit = await sys(db, (x) =>
      x('audit_logs').where({ entity_id: run.id, action: 'payroll.run_approved' }),
    );
    expect(audit).toEqual([]);
    const messages = await sys(db, (x) =>
      x('employee_messages').where({ organization_id: t.organization.id, category: 'payroll' }),
    );
    expect(messages).toEqual([]);
  });

  it('three approvals of the same payroll at once: approved once, each loan deducted once', async () => {
    const run = await sys(db, (x) =>
      x('payroll_runs')
        .where({ organization_id: t.organization.id, period_start: '2025-07-01' })
        .first(),
    );
    await payroll.post(`/payroll/runs/${run.id}/calculate`).expect(200);
    const results = await Promise.all(
      Array.from({ length: 3 }, () =>
        owner.post(`/payroll/runs/${run.id}/approve`, { confirm: true }),
      ),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    for (const r of results.filter((x) => x.status !== 200)) {
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('PAYROLL_APPROVED');
    }
    // Each loan's remaining balance is deducted once: ₹1,000 on the first, ₹2,000 on the second.
    expect(await claimRow(firstLoan)).toMatchObject({
      repaid_amount: '1000000',
      repayment_complete: true,
    });
    const rows = await payrollRepayments(run.id);
    expect(rows.map((r) => [r.claim_id, r.amount]).sort()).toEqual(
      [
        [firstLoan, '100000'],
        [secondLoan, '200000'],
      ].sort(),
    );
    expect(await claimRow(secondLoan)).toMatchObject({
      repaid_amount: '1200000',
      repayment_complete: true,
    });
    const audit = await sys(db, (x) =>
      x('audit_logs').where({ entity_id: run.id, action: 'payroll.run_approved' }),
    );
    expect(audit).toHaveLength(1);
    const messages = await sys(db, (x) =>
      x('employee_messages').where({ organization_id: t.organization.id, category: 'payroll' }),
    );
    expect(messages).toHaveLength(1);
  });
});
