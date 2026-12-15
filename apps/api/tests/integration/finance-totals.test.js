import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addUser, bearer, createTenant, login, setupTestApp } from './helpers.js';

/**
 * Owner decision D2 (2026-12-15): Finance sees money totals read-only (hospital collections and
 * outstanding bills, payroll per month) for its branches. Totals only: no patient names, no one's
 * salary. Fictional data only.
 */
const { app, db } = setupTestApp();
let t;
const as = async (roles, label) => {
  const { token } = await login(app, (await addUser(db, t.organization.id, roles, label)).email);
  return (url) => request(app).get(`/api/v1${url}`).set(bearer(token));
};

beforeAll(async () => {
  t = await createTenant(db, 'fintot');
});
afterAll(() => db.destroy());

describe('finance money totals', () => {
  it('Finance reads hospital and payroll totals, with no patient or person detail', async () => {
    const finance = await as(['finance_manager'], 'fin');
    const hospital = await finance('/analytics/money/hospital');
    expect(hospital.status).toBe(200);
    expect(Object.keys(hospital.body).sort()).toEqual([
      'collected',
      'generatedAt',
      'outstandingBills',
      'outstandingPaise',
      'period',
    ]);
    expect(hospital.body.collected.todayPaise).toMatch(/^\d+$/);
    const payroll = await finance('/analytics/money/payroll');
    expect(payroll.status).toBe(200);
    expect(payroll.body.months).toHaveLength(6);
    expect(Object.keys(payroll.body.months[0]).sort()).toEqual([
      'awaitingApprovalNetPaise',
      'employees',
      'grossPaise',
      'month',
      'netPaise',
    ]);
    // Still read-only: Finance opens no bill list and no payroll run.
    expect((await finance('/billing/bills')).status).toBe(403);
    expect((await finance('/payroll/runs')).status).toBe(403);
  });

  it('other staff roles are refused; the owner may read them', async () => {
    for (const role of ['receptionist', 'hr_manager', 'payroll_manager']) {
      const roles = role === 'payroll_manager' ? [{ role, branchId: t.branch.id }] : [role];
      const get = await as(roles, `no-${role}`);
      expect((await get('/analytics/money/hospital')).status).toBe(403);
      expect((await get('/analytics/money/payroll')).status).toBe(403);
    }
    const { token } = await login(app, t.owner.email);
    const owner = (url) => request(app).get(`/api/v1${url}`).set(bearer(token));
    expect((await owner('/analytics/money/hospital')).status).toBe(200);
    expect((await owner('/analytics/money/payroll?x=1')).status).toBe(400);
  });
});
