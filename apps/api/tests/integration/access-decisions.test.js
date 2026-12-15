import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';

/**
 * The owner's access decisions of 2026-12-09:
 *
 * - The owner and admin roles cover the whole organization; one limited to a branch is refused,
 *   and one stored that way earlier grants nothing.
 * - A payroll manager is limited to branches and handles only those branches' payroll. Payroll for
 *   the whole organization and payroll configuration that applies to every branch (settings,
 *   components, policies, statutory rules) are for the owner and admin only. Other roles a person
 *   holds never widen their payroll scope.
 * - On the patient website, a hospital without Suntek-OPR is "not on our platform" for a visitor;
 *   a patient who already joined it still sees it and their history, but cannot book.
 *
 * Fictional data only.
 */
const { app, db, sms } = setupTestApp();
let t;
let owner;
let east;
let seq = 0;

const as = (token) => ({
  get: (url) => request(app).get(`/api/v1${url}`).set(bearer(token)),
  post: (url, body) => request(app).post(`/api/v1${url}`).set(bearer(token)).send(body),
  put: (url, body) => request(app).put(`/api/v1${url}`).set(bearer(token)).send(body),
});
const staff = async (roles, label) =>
  as((await login(app, (await addUser(db, t.organization.id, roles, label)).email)).token);
const shown = (res) => ({ code: res.body.error.code, message: res.body.error.message });
const email = (label) => `${label}-${Date.now()}-${++seq}@example.test`;

beforeAll(async () => {
  t = await createTenant(db, 'access');
  owner = as((await login(app, t.owner.email)).token);
  [east] = await sys(db, (x) =>
    x('branches')
      .insert({ organization_id: t.organization.id, name: 'East Wing', code: 'EAST' })
      .returning('*'),
  );
});
afterAll(() => db.destroy());

describe('role scope', () => {
  it('an admin role cannot be limited to a branch, a payroll manager must be', async () => {
    const admin = await owner.post('/users', {
      fullName: 'Asha Admin',
      email: email('adm'),
      roles: [{ role: 'organization_admin', branchId: t.branch.id }],
    });
    expect(admin.status).toBe(400);
    expect(admin.body.error.message).toMatch(/whole organization/);
    const payroll = await owner.post('/users', {
      fullName: 'Pavan Payroll',
      email: email('pay'),
      roles: [{ role: 'payroll_manager' }],
    });
    expect(payroll.status).toBe(400);
    expect(payroll.body.error.message).toMatch(/limited to one or more branches/);
    const ok = await owner.post('/users', {
      fullName: 'Pavan Payroll',
      email: email('pay'),
      roles: [{ role: 'payroll_manager', branchId: t.branch.id }, { role: 'organization_admin' }],
    });
    expect(ok.status).toBe(201);
  });

  it('replacing roles follows the same rules and leaves the stored roles unchanged', async () => {
    const user = await addUser(db, t.organization.id, ['receptionist'], 'rep');
    for (const roles of [
      [{ role: 'payroll_manager' }],
      [{ role: 'organization_owner', branchId: east.id }],
    ]) {
      const res = await owner.put(`/users/${user.id}/roles`, { roles });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    const stored = await sys(db, (x) =>
      x('user_role_assignments').where({ user_id: user.id }).pluck('role_key'),
    );
    expect(stored).toEqual(['receptionist']);
  });

  it('assignments stored with the wrong scope grant nothing', async () => {
    const branchAdmin = await staff([{ role: 'organization_admin', branchId: t.branch.id }], 'ba');
    expect((await branchAdmin.get('/users')).status).toBe(403);
    const orgPayroll = await staff(['payroll_manager'], 'op');
    expect((await orgPayroll.get('/payroll/runs')).status).toBe(403);
    const me = (await orgPayroll.get('/auth/me')).body;
    expect(me.permissions).toEqual([]);
  });
});

describe('payroll scope', () => {
  let mainPayroll;
  let runs;

  beforeAll(async () => {
    // HR for the whole organization and payroll for the main branch only: HR must not widen payroll.
    mainPayroll = await staff(
      ['hr_manager', { role: 'payroll_manager', branchId: t.branch.id }],
      'mix',
    );
    const make = async (body) => (await owner.post('/payroll/runs', body)).body;
    runs = {
      org: await make({ month: '2026-03' }),
      main: await make({ month: '2026-03', branchId: t.branch.id }),
      east: await make({ month: '2026-03', branchId: east.id }),
    };
    expect(Object.values(runs).every((r) => r.id)).toBe(true);
  });

  it("a payroll manager sees only their branches' runs, whatever other roles they hold", async () => {
    const listed = (await mainPayroll.get('/payroll/runs')).body.data.map((r) => r.id);
    expect(listed).toContain(runs.main.id);
    expect(listed).not.toContain(runs.org.id);
    expect(listed).not.toContain(runs.east.id);
    expect((await mainPayroll.get(`/payroll/runs/${runs.main.id}`)).status).toBe(200);
    for (const id of [runs.org.id, runs.east.id]) {
      expect((await mainPayroll.get(`/payroll/runs/${id}`)).status).toBe(404);
      expect((await mainPayroll.get(`/payroll/statutory/runs/${id}.csv`)).status).toBe(404);
    }
    // The owner sees every run.
    const all = (await owner.get('/payroll/runs')).body.data.map((r) => r.id);
    expect(all).toEqual(expect.arrayContaining(Object.values(runs).map((r) => r.id)));
  });

  it('HR reads the payroll of their own HR branches and changes none (owner decision D1, 2026-12-15)', async () => {
    const eastHr = await staff([{ role: 'hr_manager', branchId: east.id }], 'ehr');
    const listed = (await eastHr.get('/payroll/runs')).body.data.map((r) => r.id);
    expect(listed).toContain(runs.east.id);
    expect(listed).not.toContain(runs.main.id);
    expect(listed).not.toContain(runs.org.id);
    expect((await eastHr.get(`/payroll/runs/${runs.main.id}`)).status).toBe(404);
    expect(
      (await eastHr.post('/payroll/runs', { month: '2026-04', branchId: east.id })).status,
    ).toBe(403);
    expect((await eastHr.post(`/payroll/runs/${runs.east.id}/calculate`, {})).status).toBe(403);
    expect((await eastHr.post(`/payroll/runs/${runs.east.id}/approve`, {})).status).toBe(403);
    // HR for the whole organization reads every branch's payroll.
    const orgHr = await staff(['hr_manager'], 'ohr');
    const all = (await orgHr.get('/payroll/runs')).body.data.map((r) => r.id);
    expect(all).toEqual(expect.arrayContaining(Object.values(runs).map((r) => r.id)));
  });

  it('a payroll manager cannot create a run for the whole organization or another branch', async () => {
    const refused = [
      await mainPayroll.post('/payroll/runs', { month: '2026-04', branchId: null }),
      await mainPayroll.post('/payroll/runs', { month: '2026-04', branchId: east.id }),
    ];
    for (const res of refused) expect(res.status).toBe(403);
    const named = await mainPayroll.post('/payroll/runs', {
      month: '2026-04',
      branchId: t.branch.id,
    });
    expect(named.status).toBe(201);
    // With a single branch they need not name it: the run is for that branch.
    const unnamed = await mainPayroll.post('/payroll/runs', { month: '2026-05' });
    expect(unnamed.status).toBe(201);
    expect(unnamed.body.branchId).toBe(t.branch.id);
  });

  it('organization-wide payroll configuration is changed by the owner or admin only', async () => {
    const component = { name: 'Basic Pay', code: `B${Date.now()}`.slice(0, 10), kind: 'earning' };
    const refused = [
      await mainPayroll.put('/payroll/settings', { dayRateBasis: 'calendar_days' }),
      await mainPayroll.post('/payroll/components', component),
      await mainPayroll.post('/payroll/policies', { name: 'Canteen' }),
      await mainPayroll.post('/payroll/statutory/rules', { kind: 'epf' }),
    ];
    for (const res of refused) {
      expect(res.status).toBe(403);
      expect(res.body.error.message).toMatch(/owner or admin/);
    }
    // Reading the configuration stays open to them.
    expect((await mainPayroll.get('/payroll/settings')).status).toBe(200);
    const admin = await staff(['organization_admin'], 'adm');
    expect((await admin.post('/payroll/components', component)).status).toBe(201);
  });
});

describe('patient website for a hospital without Suntek-OPR', () => {
  let hospital;
  let member;
  const page = (slug) => `/api/v1/public/clinics/${slug}`;

  async function patientLogin(phone) {
    await request(app).post('/api/v1/patient-auth/otp/request').send({ phone }).expect(202);
    return (
      await request(app)
        .post('/api/v1/patient-auth/otp/verify')
        .send({ phone, code: sms.lastCodeFor(phone) })
    ).body.accessToken;
  }
  const setOps = (status) =>
    sys(db, async (x) => {
      const product = await x('products').where({ code: 'SUNTEK_OPS' }).first('id');
      await x('organization_subscriptions')
        .where({ organization_id: hospital.organization.id, product_id: product.id })
        .update({ status });
    });

  beforeAll(async () => {
    hospital = await createTenant(db, 'leaving');
    const hOwner = as((await login(app, hospital.owner.email)).token);
    const notice = await hOwner.post('/privacy/notices', {
      version: '1',
      title: 'Notice for tests',
      content: 'Placeholder privacy notice text for tests only.',
    });
    await hOwner.post(`/privacy/notices/${notice.body.id}/publish`, {});
    member = await patientLogin(`+91980${String(Date.now()).slice(-7)}`);
    await request(app)
      .post('/api/v1/patient/clinics')
      .set(bearer(member))
      .send({ code: hospital.organization.slug })
      .expect(201);
  });

  it('while active, everyone sees the page and services are open', async () => {
    const res = await request(app).get(page(hospital.organization.slug));
    expect(res.status).toBe(200);
    expect(res.body.servicesOpen).toBe(true);
  });

  it('read-only (suspended): the page shows, booking is closed', async () => {
    await setOps('suspended');
    try {
      const res = await request(app).get(page(hospital.organization.slug));
      expect(res.status).toBe(200);
      expect(res.body.servicesOpen).toBe(false);
    } finally {
      await setOps('active');
    }
  });

  it('cancelled: a visitor is told it is not on the platform, a member keeps their page', async () => {
    await setOps('cancelled');
    try {
      const visitor = await request(app).get(page(hospital.organization.slug));
      const unknown = await request(app).get(page('no-such-hospital-code'));
      expect(visitor.status).toBe(404);
      expect(visitor.body.error.message).toMatch(/not on our platform/);
      // Indistinguishable from a code that does not exist.
      expect(shown(visitor)).toEqual(shown(unknown));
      // A bad token is treated as a visitor, never as an error.
      const badToken = await request(app)
        .get(page(hospital.organization.slug))
        .set(bearer('not-a-token'));
      expect(badToken.status).toBe(404);
      // A signed-in patient who never joined is a visitor too, and cannot join now.
      const stranger = await patientLogin(`+91981${String(Date.now()).slice(-7)}`);
      expect(
        (await request(app).get(page(hospital.organization.slug)).set(bearer(stranger))).status,
      ).toBe(404);
      const join = await request(app)
        .post('/api/v1/patient/clinics')
        .set(bearer(stranger))
        .send({ code: hospital.organization.slug });
      expect(join.status).toBe(404);
      expect(shown(join)).toEqual(shown(unknown));

      const mine = await request(app).get(page(hospital.organization.slug)).set(bearer(member));
      expect(mine.status).toBe(200);
      expect(mine.body.servicesOpen).toBe(false);
      expect(
        (
          await request(app)
            .get(`${page(hospital.organization.slug)}/me`)
            .set(bearer(member))
        ).status,
      ).toBe(200);
    } finally {
      await setOps('active');
    }
  });
});
