// Phase 0a regression tests for V-01, V-02, V-03 (final blueprint §3).
// Expected to FAIL on main f4c738e; they pass once backlog P0A-01..P0A-03 are fixed.
// Owner decision Q-3 default assumed: branch-scoped payroll users never see org-wide runs.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';

const { app, db } = setupTestApp();
let t;
let otherBranch;
let branchPayroll;
let orgRunId;
let otherBranchRunId;

beforeAll(async () => {
  t = await createTenant(db, 'payscope');
  [otherBranch] = await sys(db, (trx) =>
    trx('branches')
      .insert({ organization_id: t.organization.id, name: 'Second', code: 'SEC' })
      .returning('*'),
  );
  const user = await addUser(
    db,
    t.organization.id,
    [{ role: 'payroll_manager', branchId: t.branch.id }],
    'branch-payroll',
  );
  branchPayroll = (await login(app, user.email)).token;
  const [orgRun] = await sys(db, (trx) =>
    trx('payroll_runs')
      .insert({
        organization_id: t.organization.id,
        branch_id: null,
        period_start: '2026-10-01',
        period_end: '2026-10-31',
      })
      .returning('id'),
  );
  orgRunId = orgRun.id;
  const [brRun] = await sys(db, (trx) =>
    trx('payroll_runs')
      .insert({
        organization_id: t.organization.id,
        branch_id: otherBranch.id,
        period_start: '2026-09-01',
        period_end: '2026-09-30',
      })
      .returning('id'),
  );
  otherBranchRunId = brRun.id;
});

afterAll(() => db.destroy());

const get = (url) => request(app).get(`/api/v1${url}`).set(bearer(branchPayroll));

describe('V-01 branch-scoped payroll users and org-wide runs', () => {
  it('does not list org-wide runs', async () => {
    const res = await get('/payroll/runs');
    expect(res.status).toBe(200);
    const ids = (res.body.data ?? res.body.runs ?? res.body).map((r) => r.id);
    expect(ids).not.toContain(orgRunId);
  });
  it.each(['', '/export.csv', '/payslips.zip'])('hides org-wide run detail %s', async (suffix) => {
    const res = await get(`/payroll/runs/${orgRunId}${suffix}`);
    expect(res.status).toBe(404);
  });
});

describe('V-02 statutory CSV branch scope', () => {
  it('refuses the org-wide run', async () => {
    expect((await get(`/payroll/statutory/runs/${orgRunId}.csv`)).status).toBe(404);
  });
  it("refuses another branch's run", async () => {
    expect((await get(`/payroll/statutory/runs/${otherBranchRunId}.csv`)).status).toBe(404);
  });
});

describe('V-03 overlapping payroll runs for one month', () => {
  it('refuses a branch run when an org-wide run exists for the same month', async () => {
    const owner = (await login(app, t.owner.email)).token;
    const res = await request(app)
      .post('/api/v1/payroll/runs')
      .set(bearer(owner))
      .send({ month: '2026-10', branchId: t.branch.id });
    expect(res.status).toBe(409);
  });
});
