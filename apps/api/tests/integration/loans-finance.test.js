import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';

// P5: loans and salary advances (owner decisions 2026-11-21). Fictional people and amounts only.
const { app, db, sms } = setupTestApp();

const api = (token) => ({
  get: (url) => request(app).get(`/api/v1${url}`).set(bearer(token)),
  post: (url, body = {}) => request(app).post(`/api/v1${url}`).set(bearer(token)).send(body),
  put: (url, body) => request(app).put(`/api/v1${url}`).set(bearer(token)).send(body),
});
const staff = async (orgId, roles, label) =>
  api((await login(app, (await addUser(db, orgId, roles, label)).email)).token);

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

let t;
let other;
let owner;
let orgAdmin;
let hr;
let hrFinance; // holds both HR and Finance roles
let finance;
let otherFinance;
let payroll;
let worker;
let workerApi;

const SETTINGS = {
  loans: { enabled: true, hrLimit: '2000000' }, // ₹20,000
  advances: { enabled: true, hrLimit: '500000' }, // ₹5,000
};
const submitLoan = (body = {}) =>
  workerApi.post('/me/claims', {
    claimType: 'loan',
    requestedAmount: '1000000',
    purpose: 'Home repair',
    durationMonths: 3,
    ...body,
  });
const claimRow = (id) => sys(db, (x) => x('employee_claims').where({ id }).first());

beforeAll(async () => {
  t = await createTenant(db, 'loan');
  other = await createTenant(db, 'loanb');
  owner = api((await login(app, t.owner.email)).token);
  orgAdmin = await staff(t.organization.id, ['organization_admin'], 'adm');
  hr = await staff(t.organization.id, ['hr_manager'], 'hr');
  hrFinance = await staff(t.organization.id, ['hr_manager', 'finance_manager'], 'hrfin');
  finance = await staff(t.organization.id, ['finance_manager'], 'fin');
  otherFinance = await staff(other.organization.id, ['finance_manager'], 'ofin');
  payroll = await staff(
    t.organization.id,
    [{ role: 'payroll_manager', branchId: t.branch.id }],
    'pm',
  );
  worker = (
    await hr.post('/hr/employees', {
      fullName: 'Lata Loanee',
      mobile: '9630000001',
      branchId: t.branch.id,
      joiningDate: '2025-01-01',
    })
  ).body;
  workerApi = api(await employeeToken(t.organization.slug, '9630000001'));
});
afterAll(() => db.destroy());

describe('owner switches loans and advances on or off', () => {
  it('nothing can be requested while switched off (the default)', async () => {
    expect((await workerApi.get('/me/claims/options')).body).toEqual({
      loansEnabled: false,
      advancesEnabled: false,
      uploadsAvailable: true,
    });
    const loan = await submitLoan();
    expect(loan.status).toBe(403);
    expect(loan.body.error.code).toBe('LOANS_DISABLED');
    const advance = await workerApi.post('/me/claims', {
      claimType: 'salary_advance',
      requestedAmount: '100000',
      purpose: 'Festival',
      durationMonths: 1,
    });
    expect(advance.body.error.code).toBe('ADVANCES_DISABLED');
    // Other request types are not affected.
    expect(
      (await workerApi.post('/me/claims', { claimType: 'insurance', purpose: 'Bill' })).status,
    ).toBe(201);
  });

  it('only the owner changes the settings; a limit is required to switch an option on', async () => {
    expect((await orgAdmin.put('/hr/claims/loan-settings', SETTINGS)).status).toBe(403);
    expect((await hr.put('/hr/claims/loan-settings', SETTINGS)).status).toBe(403);
    const noLimit = await owner.put('/hr/claims/loan-settings', {
      ...SETTINGS,
      loans: { enabled: true, hrLimit: null },
    });
    expect(noLimit.status).toBe(400);
    const ok = await owner.put('/hr/claims/loan-settings', {
      ...SETTINGS,
      advances: { enabled: false, hrLimit: '500000' },
    });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({
      loans: { enabled: true, hrLimit: '2000000' },
      canChange: true,
    });
    // Separate switches: loans on, advances still off.
    expect((await workerApi.get('/me/claims/options')).body).toEqual({
      loansEnabled: true,
      advancesEnabled: false,
      uploadsAvailable: true,
    });
    expect((await hr.get('/hr/claims/loan-settings')).body.canChange).toBe(false);
    await owner.put('/hr/claims/loan-settings', SETTINGS).expect(200);
    const audit = await sys(db, (x) =>
      x('audit_logs').where({
        organization_id: t.organization.id,
        action: 'loan_settings.changed',
      }),
    );
    expect(audit.length).toBe(2);
  });
});

describe('HR approves up to the limit; the owner above it', () => {
  it('an admin cannot decide a loan; the owner can approve any amount, above the HR limit too', async () => {
    const loan = (await submitLoan()).body;
    const byAdmin = await orgAdmin.post(`/hr/claims/${loan.id}/decide`, { status: 'approved' });
    expect(byAdmin.status).toBe(403);
    expect(byAdmin.body.error.code).toBe('HR_ONLY');
    expect((await claimRow(loan.id)).status).toBe('pending');
    const big = (await submitLoan({ requestedAmount: '3000000' })).body;
    const byOwner = await owner.post(`/hr/claims/${big.id}/decide`, {
      status: 'approved',
      approvedMonths: 3,
    });
    expect(byOwner.status).toBe(200);
    expect(byOwner.body).toMatchObject({ approvedAmount: '3000000', instalmentAmount: '1000000' });
  });

  it('HR cannot approve above the limit, but can approve a lower amount', async () => {
    const big = (await submitLoan({ requestedAmount: '3000000' })).body;
    const over = await hr.post(`/hr/claims/${big.id}/decide`, { status: 'approved' });
    expect(over.status).toBe(403);
    expect(over.body.error.code).toBe('ABOVE_APPROVAL_LIMIT');
    const lower = await hr.post(`/hr/claims/${big.id}/decide`, {
      status: 'approved',
      approvedAmount: '2000000',
      approvedMonths: 4,
    });
    expect(lower.status).toBe(200);
    expect(lower.body).toMatchObject({
      approvedAmount: '2000000',
      approvedMonths: 4,
      instalmentAmount: '500000',
      payment: { status: 'awaiting_payment' },
    });
  });

  it('the terms are fixed at approval: a later settings change does not alter them', async () => {
    const loan = (await submitLoan({ requestedAmount: '1000000', durationMonths: 3 })).body;
    await hr.post(`/hr/claims/${loan.id}/decide`, { status: 'approved' }).expect(200);
    await owner
      .put('/hr/claims/loan-settings', { ...SETTINGS, loans: { enabled: true, hrLimit: '100000' } })
      .expect(200);
    const row = await claimRow(loan.id);
    expect(row).toMatchObject({
      approved_amount: '1000000',
      approved_months: 3,
      instalment_amount: '333333',
      approval_limit: '2000000',
    });
    await owner.put('/hr/claims/loan-settings', SETTINGS).expect(200);
  });
});

describe('Finance records the payout', () => {
  let loanId;
  let pendingId;

  beforeAll(async () => {
    loanId = (await submitLoan()).body.id;
    pendingId = (await submitLoan({ purpose: 'Still pending' })).body.id;
  });

  it('Finance sees only approved loans and advances, with minimum fields, and cannot decide', async () => {
    await hrFinance.post(`/hr/claims/${loanId}/decide`, { status: 'approved' }).expect(200);
    const list = await finance.get('/hr/claims/payouts');
    expect(list.status).toBe(200);
    const ids = list.body.data.map((r) => r.id);
    expect(ids).toContain(loanId);
    expect(ids).not.toContain(pendingId);
    const row = list.body.data.find((r) => r.id === loanId);
    expect(Object.keys(row.employee)).toEqual(['fullName', 'employeeNumber']);
    expect(row).not.toHaveProperty('purpose');
    expect((await finance.get('/hr/claims')).status).toBe(403);
    expect((await finance.get(`/hr/claims/${loanId}`)).status).toBe(403);
    expect(
      (await finance.post(`/hr/claims/${pendingId}/decide`, { status: 'approved' })).status,
    ).toBe(403);
    // Unapproved requests look like they do not exist.
    expect(
      (await finance.post(`/hr/claims/${pendingId}/payout`, { expectedPaymentDate: '2026-12-01' }))
        .status,
    ).toBe(404);
  });

  it('HR cannot record a payout, and the approver cannot record it even with the Finance role', async () => {
    expect(
      (await hr.post(`/hr/claims/${loanId}/payout`, { expectedPaymentDate: '2026-12-01' })).status,
    ).toBe(403);
    const self = await hrFinance.post(`/hr/claims/${loanId}/payout`, {
      expectedPaymentDate: '2026-12-01',
    });
    expect(self.status).toBe(403);
    expect(self.body.error.code).toBe('SEPARATION_OF_DUTIES');
  });

  it('expected date, then paid date and reference; repayment starts next month; then fixed', async () => {
    const scheduled = await finance.post(`/hr/claims/${loanId}/payout`, {
      expectedPaymentDate: '2026-01-15',
    });
    expect(scheduled.body).toMatchObject({
      status: 'scheduled',
      expectedPaymentDate: '2026-01-15',
    });
    const paid = await finance.post(`/hr/claims/${loanId}/payout`, {
      paidOn: '2026-01-20',
      reference: 'UTR-FAKE-0001',
    });
    expect(paid.body).toMatchObject({
      status: 'paid',
      paidOn: '2026-01-20',
      reference: 'UTR-FAKE-0001',
      repaymentStartsOn: '2026-02-01',
    });
    const again = await finance.post(`/hr/claims/${loanId}/payout`, {
      paidOn: '2026-01-21',
      reference: 'UTR-FAKE-0002',
    });
    expect(again.status).toBe(409);
    // The employee sees the payout on their own request.
    const mine = await workerApi.get(`/me/claims/${loanId}`);
    expect(mine.body.payment).toMatchObject({ status: 'paid', repaymentStartsOn: '2026-02-01' });
    // The bank reference is not copied into the audit log.
    const audit = await sys(db, (x) =>
      x('audit_logs').where({ entity_id: loanId, action: 'claim.payout_recorded' }).first(),
    );
    expect(JSON.stringify(audit.metadata)).not.toContain('UTR-FAKE');
  });

  it('another organization cannot see or pay it', async () => {
    expect((await otherFinance.get('/hr/claims/payouts')).body.data).toEqual([]);
    expect(
      (
        await otherFinance.post(`/hr/claims/${loanId}/payout`, {
          expectedPaymentDate: '2026-12-01',
        })
      ).status,
    ).toBe(404);
  });
});

describe('repayment is deducted in payroll automatically', () => {
  let loanId;
  const runFor = async (month) => {
    const run = await payroll.post('/payroll/runs', { month, branchId: t.branch.id });
    expect(run.status).toBe(201);
    expect((await payroll.post(`/payroll/runs/${run.body.id}/calculate`)).status).toBe(200);
    return run.body.id;
  };
  const loanLine = async (runId) =>
    (await payroll.get(`/payroll/runs/${runId}`)).body.items
      .find((i) => i.employee?.id === worker.id || i.employeeId === worker.id)
      ?.lines.find((l) => l.code === 'LOAN');
  const approve = (runId) => owner.post(`/payroll/runs/${runId}/approve`, { confirm: true });

  beforeAll(async () => {
    // A salary for the worker, and no other open loans for a clean balance.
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
    await sys(db, (x) =>
      x('employee_claims')
        .where({ employee_id: worker.id, status: 'pending' })
        .update({ status: 'rejected' }),
    );
    await sys(db, (x) =>
      x('employee_claims')
        .where({ employee_id: worker.id, status: 'approved' })
        .update({ payment_status: 'awaiting_payment', paid_on: null, repayment_start: null }),
    );
    loanId = (await submitLoan({ requestedAmount: '1000000', durationMonths: 3 })).body.id;
    await hr.post(`/hr/claims/${loanId}/decide`, { status: 'approved' }).expect(200);
    await finance
      .post(`/hr/claims/${loanId}/payout`, { paidOn: '2025-06-10', reference: 'UTR-FAKE-0100' })
      .expect(200);
  });

  it('no deduction before the month after the payout', async () => {
    const june = await runFor('2025-06');
    expect(await loanLine(june)).toBeUndefined();
  });

  it('deducts the fixed instalment and records it only when payroll is approved', async () => {
    const july = await runFor('2025-07');
    expect(await loanLine(july)).toMatchObject({ amount: '3333.33', label: 'Loan repayment' });
    expect((await claimRow(loanId)).repaid_amount).toBe('0');
    expect((await approve(july)).status).toBe(200);
    expect((await claimRow(loanId)).repaid_amount).toBe('333333');
    const rows = await sys(db, (x) => x('claim_repayments').where({ claim_id: loanId }));
    expect(rows).toMatchObject([
      { source: 'payroll', amount: '333333', period_start: '2025-07-01' },
    ]);
  });

  it('refuses approval if the balance changed after calculation; recalculating fixes it', async () => {
    const aug = await runFor('2025-08');
    expect((await loanLine(aug)).amount).toBe('3333.33');
    // HR records a manual repayment of everything but ₹10 after the run was calculated.
    await hr.post(`/hr/claims/${loanId}/repay`, { amount: '665667' }).expect(200);
    const refused = await approve(aug);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('LOAN_BALANCE_CHANGED');
    expect((await claimRow(loanId)).repaid_amount).toBe('999000');
    await payroll.post(`/payroll/runs/${aug}/calculate`).expect(200);
    expect((await loanLine(aug)).amount).toBe('10.00'); // the remainder, not a full instalment
    expect((await approve(aug)).status).toBe(200);
    expect(await claimRow(loanId)).toMatchObject({
      repaid_amount: '1000000',
      repayment_complete: true,
    });
  });

  it('a completed loan is no longer deducted', async () => {
    const sep = await runFor('2025-09');
    expect(await loanLine(sep)).toBeUndefined();
  });

  it('repayment records cannot be edited or deleted', async () => {
    await expect(
      sys(db, (x) => x('claim_repayments').where({ claim_id: loanId }).update({ amount: 1 })),
    ).rejects.toThrow(/append-only/);
    await expect(
      sys(db, (x) => x('claim_repayments').where({ claim_id: loanId }).delete()),
    ).rejects.toThrow(/append-only/);
  });
});

describe('owner analytics', () => {
  it('shows loans and advances: awaiting payout, paid out, outstanding and recovered', async () => {
    const res = await owner.get('/analytics/owner?month=2025-08');
    expect(res.status).toBe(200);
    const f = res.body.financialAnalytics;
    expect(f.loans).toMatchObject({ awaitingPayout: expect.any(Number) });
    expect(BigInt(f.loans.paidOutAmount)).toBeGreaterThanOrEqual(1000000n);
    expect(f.advances).toMatchObject({ paidOutAmount: '0' });
    expect(f.recoveredThisMonth).toEqual({ payroll: '1000', manual: '0' }); // ₹10 in August 2025
    expect((await hr.get('/analytics/owner')).status).toBe(403);
  });
});
