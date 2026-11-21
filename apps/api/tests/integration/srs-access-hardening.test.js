import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addUser, bearer, createTenant, enableLoans, login, setupTestApp, sys } from './helpers.js';

/**
 * Object-level authorization and data checks for tasks, claims, shift and profile requests,
 * devices and the owner dashboard (prevents IDOR and cross-tenant references).
 */
const { app, db, sms } = setupTestApp();

const api = (token) => ({
  get: (url) => request(app).get(`/api/v1${url}`).set(bearer(token)),
  post: (url, body = {}) => request(app).post(`/api/v1${url}`).set(bearer(token)).send(body),
  patch: (url, body = {}) => request(app).patch(`/api/v1${url}`).set(bearer(token)).send(body),
  delete: (url) => request(app).delete(`/api/v1${url}`).set(bearer(token)),
});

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
let hr;
let owner;
let otherOwner;
let mgrA;
let mgrB;
let workerA;
let workerB;
let tokens;
let otherShift;
let dayShift;

const newEmployee = (body) =>
  hr.post('/hr/employees', { branchId: t.branch.id, joiningDate: '2026-01-01', ...body });

beforeAll(async () => {
  t = await createTenant(db, 'hard');
  await enableLoans(db, t.organization.id);
  other = await createTenant(db, 'hardb');

  hr = api(
    (await login(app, (await addUser(db, t.organization.id, ['hr_manager'], 'hr')).email)).token,
  );
  owner = api(
    (await login(app, (await addUser(db, t.organization.id, ['organization_owner'], 'own')).email))
      .token,
  );
  const otherHr = api(
    (await login(app, (await addUser(db, other.organization.id, ['hr_manager'], 'ohr')).email))
      .token,
  );
  otherOwner = api(
    (
      await login(
        app,
        (await addUser(db, other.organization.id, ['organization_owner'], 'oown')).email,
      )
    ).token,
  );

  dayShift = (await hr.post('/shifts', { name: 'Day', startTime: '09:00', endTime: '17:00' })).body;
  otherShift = (
    await otherHr.post('/shifts', { name: 'Other Night', startTime: '20:00', endTime: '08:00' })
  ).body;

  mgrA = (await newEmployee({ fullName: 'Asha Lead', mobile: '9610000001' })).body;
  mgrB = (await newEmployee({ fullName: 'Bala Lead', mobile: '9610000002' })).body;
  workerA = (
    await newEmployee({
      fullName: 'Arun Worker',
      mobile: '9610000003',
      reportingManagerId: mgrA.id,
    })
  ).body;
  workerB = (
    await newEmployee({
      fullName: 'Bina Worker',
      mobile: '9610000004',
      reportingManagerId: mgrB.id,
    })
  ).body;
  await newEmployee({ fullName: 'Chetan Other', mobile: '9610000005' });

  const slug = t.organization.slug;
  tokens = {
    mgrA: await employeeToken(slug, '9610000001'),
    mgrB: await employeeToken(slug, '9610000002'),
    workerA: await employeeToken(slug, '9610000003'),
    bystander: await employeeToken(slug, '9610000005'),
  };
});

afterAll(async () => {
  await db.destroy();
});

describe('Tasks: object-level access', () => {
  let taskA;

  it('a manager can assign only to their own team', async () => {
    const ok = await api(tokens.mgrA).post('/tasks', {
      title: 'Restock ward B',
      assignedToEmployeeId: workerA.id,
    });
    expect(ok.status).toBe(201);
    taskA = ok.body;

    const notMine = await api(tokens.mgrA).post('/tasks', {
      title: 'Not my team',
      assignedToEmployeeId: workerB.id,
    });
    expect(notMine.status).toBe(403);
  });

  it('a task can be read only by people involved or with tasks.read', async () => {
    expect((await api(tokens.workerA).get(`/tasks/${taskA.id}`)).status).toBe(200);
    expect((await api(tokens.mgrA).get(`/tasks/${taskA.id}`)).body.canManage).toBe(true);
    expect((await hr.get(`/tasks/${taskA.id}`)).status).toBe(200);
    // Not the assignee, not their manager, no tasks.read: looks like it does not exist.
    expect((await api(tokens.bystander).get(`/tasks/${taskA.id}`)).status).toBe(404);
    expect((await api(tokens.mgrB).get(`/tasks/${taskA.id}`)).status).toBe(404);
  });

  it("another team's manager cannot edit, archive or comment on the task", async () => {
    const b = api(tokens.mgrB);
    expect((await b.patch(`/tasks/${taskA.id}`, { title: 'Hijacked' })).status).toBe(404);
    expect((await b.delete(`/tasks/${taskA.id}`)).status).toBe(404);
    expect((await b.post(`/tasks/${taskA.id}/comments`, { body: 'hi' })).status).toBe(404);
  });

  it('only the assignee can comment through /me/tasks', async () => {
    const byOther = await api(tokens.bystander).post(`/me/tasks/${taskA.id}/comments`, {
      body: 'Not mine',
    });
    expect(byOther.status).toBe(404);
    const byAssignee = await api(tokens.workerA).post(`/me/tasks/${taskA.id}/comments`, {
      body: 'On it',
    });
    expect(byAssignee.status).toBe(201);
  });

  it('a manager cannot reassign a team task outside their team', async () => {
    const res = await api(tokens.mgrA).patch(`/tasks/${taskA.id}`, {
      assignedToEmployeeId: workerB.id,
    });
    expect(res.status).toBe(403);
  });

  it('a cancelled task can no longer be updated by the employee', async () => {
    expect(
      (await api(tokens.mgrA).patch(`/tasks/${taskA.id}`, { status: 'cancelled' })).status,
    ).toBe(200);
    const res = await api(tokens.workerA).patch(`/me/tasks/${taskA.id}/status`, {
      status: 'in_progress',
    });
    expect(res.status).toBe(409);
  });

  it("rejects another organization's branch or department", async () => {
    const res = await hr.post('/tasks', { title: 'Cross tenant', branchId: other.branch.id });
    expect(res.status).toBe(404);
  });
});

describe('Claims: repayments', () => {
  let loanId;
  let insuranceId;

  it('refuses repayments above the outstanding amount and for insurance', async () => {
    const w = api(tokens.workerA);
    loanId = (
      await w.post('/me/claims', {
        claimType: 'loan',
        requestedAmount: '500000',
        purpose: 'Rent',
        durationMonths: 5,
      })
    ).body.id;
    insuranceId = (
      await w.post('/me/claims', {
        claimType: 'insurance',
        requestedAmount: '100000',
        purpose: 'Hospital bill',
      })
    ).body.id;
    expect((await hr.post(`/hr/claims/${loanId}/decide`, { status: 'approved' })).status).toBe(200);
    expect((await hr.post(`/hr/claims/${insuranceId}/decide`, { status: 'approved' })).status).toBe(
      200,
    );

    // Paid out (Finance step, covered in loans-finance.test.js), so repayments can be recorded.
    await sys(db, (x) =>
      x('employee_claims')
        .where({ id: loanId })
        .update({ payment_status: 'paid', paid_on: '2026-01-05', repayment_start: '2026-02-01' }),
    );
    const over = await hr.post(`/hr/claims/${loanId}/repay`, { amount: '500001' });
    expect(over.status).toBe(400);
    expect(over.body.error.code).toBe('REPAYMENT_EXCEEDS_OUTSTANDING');

    const full = await hr.post(`/hr/claims/${loanId}/repay`, { amount: '500000' });
    expect(full.body.repaymentComplete).toBe(true);
    expect((await hr.post(`/hr/claims/${loanId}/repay`, { amount: '1' })).status).toBe(409);

    const ins = await hr.post(`/hr/claims/${insuranceId}/repay`, { amount: '100' });
    expect(ins.status).toBe(400);
    expect(ins.body.error.code).toBe('NOT_REPAYABLE');
  });

  it('employees cannot reach the HR claims list', async () => {
    expect((await api(tokens.workerA).get('/hr/claims')).status).toBe(403);
  });
});

describe('Shift requests: options and references', () => {
  it('lists active shifts and same-branch colleagues, never the employee themself', async () => {
    const res = await api(tokens.workerA).get('/me/shift-requests/options');
    expect(res.status).toBe(200);
    expect(res.body.shifts.map((s) => s.id)).toContain(dayShift.id);
    expect(res.body.shifts.map((s) => s.id)).not.toContain(otherShift.id);
    const ids = res.body.colleagues.map((c) => c.id);
    expect(ids).toContain(workerB.id);
    expect(ids).not.toContain(workerA.id);
    expect(Object.keys(res.body.colleagues[0]).sort()).toEqual(
      ['employeeNumber', 'fullName', 'id', 'shiftName'].sort(),
    );
  });

  it("rejects another organization's shift and swapping with oneself", async () => {
    const w = api(tokens.workerA);
    const cross = await w.post('/me/shift-requests', {
      requestType: 'permanent',
      requestedShiftId: otherShift.id,
      reason: 'Cross tenant',
    });
    expect(cross.status).toBe(404);
    const self = await w.post('/me/shift-requests', {
      requestType: 'swap',
      swapWithEmployeeId: workerA.id,
      reason: 'Swap with me',
    });
    expect(self.status).toBe(409);
  });

  it("a manager cannot decide another team's request", async () => {
    const created = await api(tokens.workerA).post('/me/shift-requests', {
      requestType: 'permanent',
      requestedShiftId: dayShift.id,
      reason: 'Prefer days',
    });
    expect(created.status).toBe(201);
    const res = await api(tokens.mgrB).post(`/shift-requests/${created.body.id}/decide`, {
      status: 'approved',
    });
    expect(res.status).toBe(403);
    const ok = await api(tokens.mgrA).post(`/shift-requests/${created.body.id}/decide`, {
      status: 'approved',
    });
    expect(ok.status).toBe(200);
  });
});

describe('Profile requests: allowed fields only', () => {
  it('rejects unknown fields and invalid values', async () => {
    const w = api(tokens.workerA);
    expect(
      (await w.post('/me/profile-requests', { changes: { salary: '9999999' }, reason: 'More pay' }))
        .status,
    ).toBe(400);
    expect(
      (await w.post('/me/profile-requests', { changes: { email: 'nope' }, reason: 'Fix email' }))
        .status,
    ).toBe(400);
    const ok = await w.post('/me/profile-requests', {
      changes: { email: 'Arun@Example.test', other: 'New mobile 9000000000' },
      reason: 'Updated contact details',
    });
    expect(ok.status).toBe(201);
    expect(ok.body.changes.email).toBe('arun@example.test');
  });

  it('normalizes an emergency phone so HR approval can apply it', async () => {
    const sent = await api(tokens.workerA).post('/me/profile-requests', {
      changes: { emergencyContactPhone: '+91 98765 43210' },
      reason: 'New number for my brother',
    });
    expect(sent.status).toBe(201);
    expect(sent.body.changes.emergencyContactPhone).toBe('+919876543210');
    const approved = await hr.post(`/hr/profile-requests/${sent.body.id}/decide`, {
      status: 'approved',
    });
    expect(approved.status).toBe(200);
    expect((await hr.get(`/hr/employees/${workerA.id}`)).body.emergencyContactPhone).toBe(
      '+919876543210',
    );
  });

  it('refuses to apply an older stored request with invalid values (422, not 500)', async () => {
    const [row] = await sys(db, (x) =>
      x('profile_update_requests')
        .insert({
          organization_id: t.organization.id,
          employee_id: workerA.id,
          changes: JSON.stringify({ emergencyContactPhone: 'not a phone' }),
          reason: 'Stored before validation',
          status: 'pending',
        })
        .returning('id'),
    );
    const res = await hr.post(`/hr/profile-requests/${row.id}/decide`, { status: 'approved' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INVALID_REQUESTED_CHANGES');
  });
});

describe('Device: HR view', () => {
  it('never returns the device fingerprint', async () => {
    await sys(db, (x) =>
      x('otp_challenges').update({ created_at: x.raw("created_at - interval '1 minute'") }),
    );
    await request(app)
      .post('/api/v1/auth/employee/request-otp')
      .send({ company: t.organization.slug, mobile: '9610000004' });
    await request(app)
      .post('/api/v1/auth/employee/verify-otp')
      .send({
        company: t.organization.slug,
        mobile: '9610000004',
        code: sms.lastCodeFor('+919610000004'),
        deviceFingerprint: 'secret-device-id',
        deviceLabel: 'Test phone',
      });
    const res = await hr.get(`/hr/employees/${workerB.id}/device`);
    expect(res.status).toBe(200);
    expect(res.body.device.deviceLabel).toBe('Test phone');
    expect(JSON.stringify(res.body)).not.toContain('secret-device-id');
  });
});

describe('Owner dashboard', () => {
  it('returns organization statistics to the owner only, per tenant', async () => {
    const res = await owner.get('/analytics/owner');
    expect(res.status).toBe(200);
    expect(res.body.employeeStats.total).toBe(5);
    expect(res.body.payrollAnalytics).toMatchObject({ runsCount: 0, totalNetPaise: '0' });
    expect(res.body.financialAnalytics.approvedLoansCount).toBe(1);

    const theirs = await otherOwner.get('/analytics/owner');
    expect(theirs.body.employeeStats.total).toBe(0);
    expect(theirs.body.financialAnalytics.totalClaims).toBe(0);

    expect((await hr.get('/analytics/owner')).status).toBe(403);
    expect((await api(tokens.workerA).get('/analytics/owner')).status).toBe(403);
  });
});

describe('Owner decisions and audit fixes (2026-11-22)', () => {
  /** A staff login (password) linked to an employee record, as the API resolves `req.auth.employee`. */
  async function staffEmployee(roles, label, body) {
    const user = await addUser(db, t.organization.id, roles, label);
    const emp = (await newEmployee(body)).body;
    await sys(db, (x) =>
      x('employees')
        .where({ organization_id: t.organization.id, id: emp.id })
        .update({ user_id: user.id }),
    );
    return { emp, client: api((await login(app, user.email)).token) };
  }

  let hrEmp;
  let hrSelf;
  let tl;
  let tlReport;

  beforeAll(async () => {
    ({ emp: hrEmp, client: hrSelf } = await staffEmployee(['hr_manager'], 'hrself', {
      fullName: 'Hema HR',
      mobile: '9620000001',
    }));
    ({ client: tl } = await staffEmployee(['team_leader'], 'tl', {
      fullName: 'Tanvi Lead',
      mobile: '9620000002',
    }));
    const tlRow = await sys(db, (x) =>
      x('employees')
        .where({ organization_id: t.organization.id, mobile_e164: '+919620000002' })
        .first('id'),
    );
    tlReport = (
      await newEmployee({
        fullName: 'Rohan Report',
        mobile: '9620000003',
        reportingManagerId: tlRow.id,
      })
    ).body;
  });

  it('S-1: claim document links must be https', async () => {
    const w = api(tokens.workerA);
    for (const bad of [
      'javascript:alert(1)',
      'javascript://%0aalert(1)',
      'data:text/html,<b>x</b>',
      'http://example.test/a.pdf',
    ]) {
      const res = await w.post('/me/claims', {
        claimType: 'insurance',
        purpose: 'Bill',
        supportingDocumentUrl: bad,
      });
      expect(res.status, bad).toBe(400);
    }
    const ok = await w.post('/me/claims', {
      claimType: 'insurance',
      purpose: 'Bill',
      supportingDocumentUrl: 'https://files.example.test/bill.pdf',
    });
    expect(ok.status).toBe(201);
  });

  it('S-13: HR cannot decide or record repayment on their own loan; another HR user can', async () => {
    const mine = await hrSelf.post('/me/claims', {
      claimType: 'loan',
      requestedAmount: '100000',
      purpose: 'Own loan',
      durationMonths: 2,
    });
    expect(mine.status).toBe(201);
    const self = await hrSelf.post(`/hr/claims/${mine.body.id}/decide`, { status: 'approved' });
    expect(self.status).toBe(403);
    expect(
      (await hr.post(`/hr/claims/${mine.body.id}/decide`, { status: 'approved' })).status,
    ).toBe(200);
    expect((await hrSelf.post(`/hr/claims/${mine.body.id}/repay`, { amount: '100' })).status).toBe(
      403,
    );
    // The decision record names the other HR user.
    const after = await hr.get(`/hr/claims/${mine.body.id}`);
    expect(after.body.decidedBy.id).not.toBeNull();
    expect(after.body.employee.id).toBe(hrEmp.id);
  });

  it('S-13: nobody decides their own shift or profile request', async () => {
    const shift = await hrSelf.post('/me/shift-requests', {
      requestType: 'permanent',
      requestedShiftId: dayShift.id,
      reason: 'Prefer days',
    });
    expect(shift.status).toBe(201);
    expect(
      (await hrSelf.post(`/shift-requests/${shift.body.id}/decide`, { status: 'approved' })).status,
    ).toBe(403);
    const profile = await hrSelf.post('/me/profile-requests', {
      changes: { fullName: 'Hema H R' },
      reason: 'Spelling',
    });
    expect(profile.status).toBe(201);
    expect(
      (await hrSelf.post(`/hr/profile-requests/${profile.body.id}/decide`, { status: 'approved' }))
        .status,
    ).toBe(403);
    expect(
      (await hr.post(`/hr/profile-requests/${profile.body.id}/decide`, { status: 'approved' }))
        .status,
    ).toBe(200);
  });

  it('Owner decision: a team leader sees and assigns only within their own team', async () => {
    const own = await hr.post('/tasks', { title: 'Team task', assignedToEmployeeId: tlReport.id });
    const others = await hr.post('/tasks', {
      title: 'Other team task',
      assignedToEmployeeId: workerB.id,
    });
    expect(own.status).toBe(201);
    expect(others.status).toBe(201);

    const list = await tl.get('/tasks?limit=200');
    expect(list.status).toBe(200);
    const ids = list.body.data.map((x) => x.id);
    expect(ids).toContain(own.body.id);
    expect(ids).not.toContain(others.body.id);
    expect((await tl.get(`/tasks/${others.body.id}`)).status).toBe(404);
    expect(
      (await tl.post('/tasks', { title: 'Not my team', assignedToEmployeeId: workerB.id })).status,
    ).toBe(403);
    expect(
      (await tl.post('/tasks', { title: 'My team task', assignedToEmployeeId: tlReport.id }))
        .status,
    ).toBe(201);

    const shifts = await tl.get('/shift-requests?status=all');
    expect(shifts.status).toBe(200);
    expect(shifts.body.data.every((r) => r.employee.id === tlReport.id)).toBe(true);
  });

  it('S-3: the database refuses rows that point at another organization', async () => {
    const insert = (table, row) =>
      sys(db, (x) => x(table).insert({ organization_id: t.organization.id, ...row }));
    // Task in organization A placed in organization B's branch.
    await expect(
      insert('tasks', {
        title: 'Cross',
        status: 'pending',
        priority: 'low',
        branch_id: other.branch.id,
      }),
    ).rejects.toMatchObject({ code: '23503' });
    // Shift request in organization A asking for organization B's shift.
    await expect(
      insert('shift_change_requests', {
        employee_id: workerA.id,
        request_type: 'permanent',
        requested_shift_id: otherShift.id,
        reason: 'Cross tenant',
        status: 'pending',
      }),
    ).rejects.toMatchObject({ code: '23503' });
    // The same rows inside one organization are accepted.
    await expect(
      insert('shift_change_requests', {
        employee_id: workerA.id,
        request_type: 'permanent',
        requested_shift_id: dayShift.id,
        reason: 'Same tenant',
        status: 'pending',
      }),
    ).resolves.toBeDefined();
  });

  it('migration 18: deleting a department clears only the doctor link', async () => {
    const result = await sys(db, async (x) => {
      const [dept] = await x('departments')
        .insert({ organization_id: t.organization.id, name: 'Temp dept for doctor' })
        .returning('id');
      const [doc] = await x('doctors')
        .insert({
          organization_id: t.organization.id,
          branch_id: t.branch.id,
          display_name: 'Dr Temp',
          department_id: dept.id,
        })
        .returning('id');
      await x('departments').where({ id: dept.id }).delete();
      return x('doctors').where({ id: doc.id }).first('organization_id', 'department_id');
    });
    expect(result).toEqual({ organization_id: t.organization.id, department_id: null });
  });
});
