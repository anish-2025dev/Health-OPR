import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { listRoutes, recordMountPaths } from './route-inventory.js';

/**
 * S-6: every route of the running app has a named access check and a negative test.
 *
 * - Routes guarded by requirePermission / requireAnyPermission are checked for every staff role:
 *   a role without the permission must get 403, a role with it must not get 401/403.
 * - Routes that check access inside the handler must be listed in HANDLER_CHECKED with the check
 *   they perform and which roles may succeed; any other role must be refused.
 * - Public routes must be listed in PUBLIC with a reason. Everything else needs a token (401).
 * - Staff, patient and platform tokens are never accepted by each other's routes.
 * A new route that is not covered by one of these makes this test fail.
 */
recordMountPaths();
const { addUser, bearer, createTenant, login, setupTestApp, sys } = await import('./helpers.js');
const { BRANCH_ONLY_ROLES, ROLES } = await import('../../src/shared/staff-access/permissions.js');
const { app, db, sms, rateLimitStore } = setupTestApp();

const ID = '00000000-0000-4000-8000-000000000000';
const ANY = 'any signed-in staff user';

/** Open without a token, and why. */
const PUBLIC = {
  'GET /healthz': 'liveness probe',
  'GET /api/v1/health': 'liveness probe',
  'GET /api/v1/health/live': 'liveness probe',
  'GET /api/v1/health/ready': 'readiness probe (no infrastructure details)',
  'POST /api/v1/auth/login': 'staff sign-in (rate limited)',
  'POST /api/v1/auth/employee/request-otp': 'employee sign-in code (rate limited, no enumeration)',
  'POST /api/v1/auth/employee/verify-otp': 'employee sign-in (rate limited)',
  'GET /api/v1/auth/invite/:token': 'invite link (token is the secret)',
  'POST /api/v1/auth/invite/accept': 'invite link (token + CSRF header)',
  'POST /api/v1/auth/refresh': 'refresh cookie + CSRF header',
  'POST /api/v1/auth/logout': 'ends the cookie session (CSRF header)',
  'POST /api/v1/platform/auth/login': 'platform sign-in (rate limited)',
  'POST /api/v1/platform/auth/refresh': 'refresh cookie + CSRF header',
  'POST /api/v1/platform/auth/logout': 'ends the cookie session (CSRF header)',
  'POST /api/v1/patient-auth/otp/request': 'patient sign-in code (rate limited)',
  'POST /api/v1/patient-auth/otp/verify': 'patient sign-in (rate limited)',
  'POST /api/v1/patient-auth/refresh': 'refresh cookie + CSRF header',
  'POST /api/v1/patient-auth/logout': 'ends the cookie session (CSRF header)',
  'GET /api/v1/webhooks/whatsapp': 'Meta subscription handshake (verify token)',
  'POST /api/v1/webhooks/whatsapp': 'Meta webhook (HMAC signature)',
  'GET /api/v1/public/track/:code': 'queue tracking link (code is the secret)',
  'GET /api/v1/public/clinics/:slug': 'hospital landing page (name and privacy notice only)',
};

/**
 * Staff routes whose check is inside the handler: the check, the roles that may succeed, and
 * `employee: true` where an employee signed in with a code gets a list limited to their own reports
 * (empty for someone who manages nobody).
 */
const HANDLER_CHECKED = {
  'GET /api/v1/auth/me': { check: 'own account', open: ANY },
  'POST /api/v1/auth/change-password': { check: 'own account + current password', open: [] },
  'GET /api/v1/organizations/current': { check: 'own organization only', open: ANY },
  'GET /api/v1/me/profile': { check: 'own linked employee record only', open: [], employee: true },
  'POST /api/v1/agreements/:id/accept': { check: 'organization_owner role', open: [] },
  'GET /api/v1/hr/claims/loan-settings': { check: 'owner or claims.read', open: ['hr_manager'] },
  'PUT /api/v1/hr/claims/loan-settings': { check: 'organization_owner role', open: [] },
  'GET /api/v1/tasks': {
    check: 'tasks.read in branch scope, own reports, or own department (Q-11)',
    open: ['hr_manager', 'clinic_manager'],
  },
  'GET /api/v1/tasks/analytics': {
    check: 'tasks.read in branch scope, own reports, or own department (Q-11)',
    open: ['hr_manager', 'clinic_manager'],
  },
  'POST /api/v1/tasks': {
    check: 'tasks.manage, or manager of the assignee (assertCanAssign)',
    open: [],
  },
  'GET /api/v1/tasks/:id': { check: 'taskAccess: scope, assigner, assignee or manager', open: [] },
  'PATCH /api/v1/tasks/:id': { check: 'taskAccess manage', open: [] },
  'DELETE /api/v1/tasks/:id': { check: 'taskAccess manage', open: [] },
  'POST /api/v1/tasks/:id/review': {
    check: 'taskAccess manage (assigner, manager, own department or tasks.manage); never own task',
    open: [],
  },
  'POST /api/v1/tasks/:id/comments': { check: 'taskAccess view', open: [] },
  'GET /api/v1/shift-requests': {
    check: 'shift_requests.read, own reports, or own department (Q-11)',
    open: ['hr_manager', 'clinic_manager'],
  },
  'POST /api/v1/shift-requests/:id/decide': {
    check: 'shift_requests.manage or manager of the requester; never own',
    open: [],
  },
  'GET /api/v1/attendance/team': {
    check: 'own employee record; manager of the listed people',
    open: [],
    employee: true,
  },
  'GET /api/v1/attendance/employees/:id/month': {
    check: 'attendance.read in branch scope, or manager',
    open: [],
  },
  'GET /api/v1/attendance/regularizations': {
    check: 'attendance.manage in branch scope, or manager (own reports)',
    open: ['hr_manager'],
    employee: true,
  },
  'POST /api/v1/attendance/regularizations/:id/approve': {
    check: 'attendance.manage in scope or manager; never own',
    open: [],
  },
  'POST /api/v1/attendance/regularizations/:id/reject': {
    check: 'attendance.manage in scope or manager; never own',
    open: [],
  },
  'GET /api/v1/leave/types': { check: 'any staff (types are needed to request leave)', open: ANY },
  'GET /api/v1/leave/settings': { check: 'any staff (approval levels shown on forms)', open: ANY },
  'GET /api/v1/leave/requests': {
    check: 'leave.read/manage in branch scope, or manager',
    open: ['hr_manager', 'payroll_manager', 'clinic_manager'],
    employee: true,
  },
  'POST /api/v1/leave/requests/:id/approve': {
    check: "the leave type's approver: manager/TL or HR, HR only, or owner only; never own",
    open: [],
  },
  'POST /api/v1/leave/requests/:id/reject': {
    check: 'leave.manage in scope or manager at level 1; never own',
    open: [],
  },
  'POST /api/v1/leave/requests/:id/request-info': {
    check: "same as deciding (the leave type's approver); never own",
    open: [],
  },
  'GET /api/v1/leave/calendar': { check: 'leave.read in scope, or manager', open: [] },
  'GET /api/v1/messages/options': {
    check: 'employees.manage, payroll.manage or manager',
    open: ['hr_manager', 'payroll_manager'],
  },
  'POST /api/v1/messages': {
    check: 'employees.manage, payroll.manage or manager (own team only)',
    open: [],
  },
  'GET /api/v1/messages/sent': {
    check: 'employees.manage, payroll.manage or manager',
    open: ['hr_manager', 'payroll_manager'],
  },
  'GET /api/v1/messages/sent/:id/recipients': {
    check: 'the sender of that message, or employees.manage (others: 404)',
    open: [],
  },
  'GET /api/v1/analytics/workforce': {
    check: 'employees.read + attendance.read',
    open: ['hr_manager', 'payroll_manager'],
  },
  'GET /api/v1/analytics/owner': { check: 'organization.manage (owner/admin)', open: [] },
  'GET /api/v1/analytics/clinic': {
    check: 'appointments.read',
    open: ['receptionist', 'doctor', 'nurse', 'clinic_manager'],
  },
};
/** Self-service routes: requireEmployee (own employee record only; others' records look absent). */
const SELF = /^\/api\/v1\/me\//;

const productAlias = (path) => path.replace(/^\/api\/v1\/(mgt|ops)\//, '/api/v1/');
const key = (r) => `${r.method} ${productAlias(r.path)}`;
const urlOf = (path) => path.replace(/:[A-Za-z]+/g, ID).replace(/\*\w+/g, 'x');
const isPlatform = (p) => /^\/api\/v1\/platform\//.test(p);
const isPatient = (p) => /^\/api\/v1\/(patient\/|public\/clinics\/:slug\/)/.test(productAlias(p));

let routes;
const tokens = {};
let patientToken;
let employeeToken;

function call(r, token) {
  const agent = request(app);
  let q = agent[r.method.toLowerCase()](urlOf(r.path)).set('X-Requested-With', 'healthos-web');
  if (token) q = q.set(bearer(token));
  return r.method === 'GET' ? q : q.send({});
}

beforeAll(async () => {
  routes = listRoutes(app);
  const t = await createTenant(db, 'authz', { modules: ['nursing', 'clinical'] });
  const roles = Object.keys(ROLES).filter(
    (r) => !['organization_owner', 'organization_admin', 'employee'].includes(r),
  );
  for (const role of roles) {
    // A branch-only role (payroll manager) is stored with a branch; without one it grants nothing.
    const assignment = BRANCH_ONLY_ROLES.includes(role) ? { role, branchId: t.branch.id } : role;
    tokens[role] = (
      await login(app, (await addUser(db, t.organization.id, [assignment], role)).email)
    ).token;
  }
  // An employee signed in with a code (no staff role).
  const hr = tokens.hr_manager;
  await request(app)
    .post('/api/v1/hr/employees')
    .set(bearer(hr))
    .send({
      fullName: 'Matrix Employee',
      mobile: '9680000001',
      branchId: t.branch.id,
      joiningDate: '2025-01-01',
    })
    .expect(201);
  await request(app)
    .post('/api/v1/auth/employee/request-otp')
    .send({ company: t.organization.slug, mobile: '9680000001' });
  employeeToken = (
    await request(app)
      .post('/api/v1/auth/employee/verify-otp')
      .send({
        company: t.organization.slug,
        mobile: '9680000001',
        code: sms.lastCodeFor('+919680000001'),
      })
  ).body.accessToken;
  await request(app).post('/api/v1/patient-auth/otp/request').send({ phone: '+919680000099' });
  patientToken = (
    await request(app)
      .post('/api/v1/patient-auth/otp/verify')
      .send({ phone: '+919680000099', code: sms.lastCodeFor('+919680000099') })
  ).body.accessToken;
  expect(employeeToken && patientToken).toBeTruthy();
  await sys(db, () => null);
}, 60_000);
afterAll(() => db.destroy());

describe('route authorization (S-6)', () => {
  it('lists the routes of the running app', () => {
    expect(routes.length).toBeGreaterThan(250);
  });

  it('every non-public route refuses a request without a token; public ones are named', async () => {
    const problems = [];
    for (const r of routes) {
      rateLimitStore.reset();
      const res = await call(r);
      if (res.status >= 500) problems.push(`${key(r)} -> ${res.status}`);
      if (PUBLIC[key(r)]) continue;
      if (res.status !== 401)
        problems.push(`${key(r)} without a token -> ${res.status} (expected 401)`);
    }
    expect(problems).toEqual([]);
  }, 120_000);

  it('staff, patient and platform tokens are never accepted by each other', async () => {
    const problems = [];
    for (const r of routes) {
      if (PUBLIC[key(r)]) continue;
      const tries = isPlatform(r.path)
        ? [
            ['staff', tokens.hr_manager],
            ['patient', patientToken],
          ]
        : isPatient(r.path)
          ? [['staff', tokens.receptionist]]
          : [['patient', patientToken]];
      for (const [who, token] of tries) {
        const res = await call(r, token);
        if (res.status !== 401) problems.push(`${key(r)} with a ${who} token -> ${res.status}`);
      }
    }
    expect(problems).toEqual([]);
  }, 120_000);

  it('every staff route has a named check, and roles without it are refused', async () => {
    const problems = [];
    const staffRoutes = routes.filter(
      (r) => !PUBLIC[key(r)] && !isPlatform(r.path) && !isPatient(r.path),
    );
    for (const r of staffRoutes) {
      const perms = r.guards.flatMap((g) => (typeof g === 'string' && g.includes('.') ? [g] : []));
      const anyOf = r.anyOf ?? null;
      const handler = HANDLER_CHECKED[key(r)];
      const self = SELF.test(productAlias(r.path));
      if (!perms.length && !anyOf && !handler && !self) {
        problems.push(`${key(r)} has no named check (add requirePermission or HANDLER_CHECKED)`);
        continue;
      }
      for (const [role, token] of Object.entries(tokens)) {
        const granted = new Set(ROLES[role].permissions);
        const res = await call(r, token);
        const ok = res.status < 300;
        if (res.status >= 500) problems.push(`${key(r)} as ${role} -> ${res.status}`);
        else if (perms.length || anyOf) {
          // Organization-wide payroll configuration is for owner and admin only (owner decision
          // 2026-12-09), so a branch-limited payroll manager is refused despite the permission.
          const orgWideOnly =
            r.guards.includes('orgWidePayroll') && BRANCH_ONLY_ROLES.includes(role);
          const allowed =
            !orgWideOnly &&
            perms.every((p) => granted.has(p)) &&
            (!anyOf || anyOf.some((p) => granted.has(p)));
          if (!allowed && res.status !== 403)
            problems.push(`${key(r)} as ${role} -> ${res.status} (expected 403)`);
          if (allowed && [401, 403].includes(res.status) && !handler)
            problems.push(
              `${key(r)} as ${role} refused although it holds ${[...perms, ...(anyOf ?? [])].join('/')}`,
            );
        } else if (self) {
          // A staff login without an employee record has nothing of its own here.
          if (ok) problems.push(`${key(r)} as ${role} -> ${res.status} (no employee record)`);
        } else if (ok && handler.open !== ANY && !handler.open.includes(role)) {
          problems.push(`${key(r)} as ${role} -> ${res.status} (${handler.check})`);
        }
      }
      // An employee signed in with a code can only use self-service, open and own-reports routes,
      // and routes needing nothing beyond the employee role's own permissions.
      const res = await call(r, employeeToken);
      const employeePerms = new Set(ROLES.employee.permissions);
      const withinEmployeeRole =
        (perms.length || anyOf) && perms.every((p) => employeePerms.has(p)) && !anyOf;
      if (
        res.status < 300 &&
        !self &&
        handler?.open !== ANY &&
        !handler?.employee &&
        !withinEmployeeRole
      )
        problems.push(`${key(r)} as code-signed-in employee -> ${res.status}`);
    }
    expect(problems).toEqual([]);
  }, 240_000);

  it('HMS P2: IPD routes need ipd.*, encounters appointments.*; HR-side roles hold neither', () => {
    const guardOf = (prefix) =>
      routes
        .filter((r) => productAlias(r.path).startsWith(prefix))
        .map((r) => [key(r), r.guards.filter((g) => typeof g === 'string' && g.includes('.'))]);
    const ipd = guardOf('/api/v1/ipd/');
    const encounters = guardOf('/api/v1/encounters');
    expect(ipd.length).toBeGreaterThanOrEqual(9);
    expect(encounters.length).toBeGreaterThanOrEqual(3);
    for (const [, g] of ipd) expect(['ipd.read', 'ipd.manage']).toContain(g[0]);
    for (const [, g] of encounters)
      expect(['appointments.read', 'appointments.manage']).toContain(g[0]);
    for (const role of [
      'hr_manager',
      'payroll_manager',
      'finance_manager',
      'department_manager',
      'team_leader',
      'employee',
    ]) {
      expect(ROLES[role].permissions.filter((p) => p.startsWith('ipd.'))).toEqual([]);
    }
  });

  it('HMS P3: billing routes need billing.* or tax_rules.manage; tax rules are owner/admin only', () => {
    const billing = routes
      .filter((r) => productAlias(r.path).startsWith('/api/v1/billing/'))
      .map((r) => [key(r), r.guards.filter((g) => typeof g === 'string' && g.includes('.'))]);
    expect(billing.length).toBeGreaterThanOrEqual(13);
    for (const [route, g] of billing) {
      const expected = route.startsWith('GET ')
        ? ['billing.read']
        : route.includes('/tax-rules')
          ? ['tax_rules.manage']
          : route.endsWith('/refunds')
            ? ['billing.refund']
            : route.endsWith('/payments') || route.includes('/deposits')
              ? ['billing.pay']
              : ['billing.manage'];
      expect(g, route).toEqual(expected);
    }
    const holders = (p) =>
      Object.entries(ROLES)
        .filter(([, r]) => r.permissions.includes(p))
        .map(([k]) => k)
        .sort();
    expect(holders('tax_rules.manage')).toEqual(['organization_admin', 'organization_owner']);
    expect(holders('billing.pay')).toEqual([
      'clinic_manager',
      'organization_admin',
      'organization_owner',
      'receptionist',
    ]);
    expect(holders('billing.read')).toEqual([
      'clinic_manager',
      'doctor',
      'organization_admin',
      'organization_owner',
      'receptionist',
    ]);
  });

  it('HMS P4: pharmacy routes need pharmacy.*; pharmacists dispense, doctors and nurses read', () => {
    const pharmacy = routes
      .filter((r) => productAlias(r.path).startsWith('/api/v1/pharmacy/'))
      .map((r) => [key(r), r.guards.filter((g) => typeof g === 'string' && g.includes('.'))]);
    expect(pharmacy.length).toBeGreaterThanOrEqual(10);
    for (const [route, g] of pharmacy) {
      const expected = route.startsWith('GET ')
        ? ['pharmacy.read']
        : route === 'POST /api/v1/pharmacy/dispenses'
          ? ['pharmacy.dispense']
          : ['pharmacy.manage'];
      expect(g, route).toEqual(expected);
    }
    const holders = (p) =>
      Object.entries(ROLES)
        .filter(([, r]) => r.permissions.includes(p))
        .map(([k]) => k)
        .sort();
    const managers = ['clinic_manager', 'organization_admin', 'organization_owner', 'pharmacist'];
    expect(holders('pharmacy.dispense')).toEqual(managers);
    expect(holders('pharmacy.manage')).toEqual(managers);
    expect(holders('pharmacy.read')).toEqual([...managers, 'doctor', 'nurse'].sort());
    // A pharmacist looks patients up to dispense, and holds nothing of billing, clinic or HR.
    expect([...ROLES.pharmacist.permissions].sort()).toEqual(
      [
        'branches.read',
        'holidays.read',
        'patients.read',
        'pharmacy.dispense',
        'pharmacy.manage',
        'pharmacy.read',
        'prescriptions.read',
      ].sort(),
    );
  });

  it('HMS P5: lab routes need lab.*; front desk orders, lab technicians process and release', () => {
    const lab = routes
      .filter((r) => productAlias(r.path).startsWith('/api/v1/lab/'))
      .map((r) => [key(r), r.guards.filter((g) => typeof g === 'string' && g.includes('.'))]);
    expect(lab.length).toBeGreaterThanOrEqual(12);
    const expectedFor = (route) => {
      if (route.startsWith('GET ')) return ['lab.read'];
      if (route.includes('/lab/tests')) return ['lab.manage'];
      if (route === 'POST /api/v1/lab/orders' || route.endsWith('/cancel')) return ['lab.order'];
      if (route.endsWith('/release')) return ['lab.release'];
      return ['lab.process'];
    };
    for (const [route, g] of lab) expect(g, route).toEqual(expectedFor(route));
    const holders = (p) =>
      Object.entries(ROLES)
        .filter(([, r]) => r.permissions.includes(p))
        .map(([k]) => k)
        .sort();
    const managers = ['clinic_manager', 'organization_admin', 'organization_owner'];
    expect(holders('lab.manage')).toEqual(managers);
    expect(holders('lab.order')).toEqual([...managers, 'doctor', 'receptionist'].sort());
    expect(holders('lab.process')).toEqual([...managers, 'lab_technician'].sort());
    expect(holders('lab.release')).toEqual([...managers, 'lab_technician'].sort());
    // Result values are clinical: never the front desk.
    expect(holders('lab.results')).toEqual(
      [...managers, 'doctor', 'lab_technician', 'nurse'].sort(),
    );
    expect(holders('lab.read')).toEqual(
      [...managers, 'doctor', 'lab_technician', 'nurse', 'receptionist'].sort(),
    );
    expect([...ROLES.lab_technician.permissions].sort()).toEqual(
      [
        'branches.read',
        'holidays.read',
        'lab.process',
        'lab.read',
        'lab.release',
        'lab.results',
        'patients.read',
      ].sort(),
    );
  });

  it('HMS P6: nursing routes need nursing.*; nurses record, doctors read, reception never', () => {
    const nursing = routes
      .filter((r) => productAlias(r.path).startsWith('/api/v1/nursing/'))
      .map((r) => [key(r), r.guards.filter((g) => typeof g === 'string' && g.includes('.'))]);
    expect(nursing.length).toBeGreaterThanOrEqual(6);
    const expectedFor = (route) => {
      if (route.startsWith('GET ')) return ['nursing.read'];
      if (route === 'PUT /api/v1/nursing/ranges') return ['nursing.manage'];
      return ['nursing.record'];
    };
    for (const [route, g] of nursing) expect(g, route).toEqual(expectedFor(route));
    const holders = (p) =>
      Object.entries(ROLES)
        .filter(([, r]) => r.permissions.includes(p))
        .map(([k]) => k)
        .sort();
    const managers = ['clinic_manager', 'organization_admin', 'organization_owner'];
    expect(holders('nursing.manage')).toEqual(managers);
    expect(holders('nursing.record')).toEqual([...managers, 'nurse'].sort());
    // Readings and nursing notes are clinical: never the front desk, pharmacy, lab or HR.
    expect(holders('nursing.read')).toEqual([...managers, 'doctor', 'nurse'].sort());
  });

  it('HMS P7: clinical routes need clinical.*; only doctors write and sign; pharmacy reads prescriptions', () => {
    const clinical = routes
      .filter((r) => productAlias(r.path).startsWith('/api/v1/clinical/'))
      .map((r) => [key(r), r.guards.filter((g) => typeof g === 'string' && g.includes('.'))]);
    expect(clinical.length).toBeGreaterThanOrEqual(9);
    const expectedFor = (route) => {
      if (
        route === 'GET /api/v1/clinical/prescriptions' ||
        route === 'GET /api/v1/clinical/prescriptions/:id/pdf'
      ) {
        return ['prescriptions.read'];
      }
      if (route === 'GET /api/v1/clinical/patients/:id/timeline') return ['patients.read'];
      if (route === 'GET /api/v1/clinical/worklist') return ['clinical.write'];
      if (route.startsWith('GET ')) return ['clinical.read'];
      if (route.endsWith('/sign')) return ['clinical.sign'];
      return ['clinical.write'];
    };
    for (const [route, g] of clinical) expect(g, route).toEqual(expectedFor(route));
    const holders = (p) =>
      Object.entries(ROLES)
        .filter(([, r]) => r.permissions.includes(p))
        .map(([k]) => k)
        .sort();
    const managers = ['clinic_manager', 'organization_admin', 'organization_owner'];
    // Clinical authorship belongs to doctors: owners and admins read but never write or sign.
    expect(holders('clinical.write')).toEqual(['doctor']);
    expect(holders('clinical.sign')).toEqual(['doctor']);
    // Never the front desk, lab, pharmacy (note text) or HR.
    expect(holders('clinical.read')).toEqual([...managers, 'doctor', 'nurse'].sort());
    expect(holders('prescriptions.read')).toEqual(
      [...managers, 'doctor', 'nurse', 'pharmacist'].sort(),
    );
  });

  it('role analytics: each view needs its own read permission; the doctor view is clinical.write', () => {
    const guards = (path) =>
      routes
        .filter((r) => productAlias(r.path) === path)
        .map((r) => r.guards.filter((g) => typeof g === 'string' && g.includes('.')));
    const expected = {
      '/api/v1/analytics/role/clinic': ['intelligence.read'],
      '/api/v1/analytics/role/doctor': ['clinical.write'],
      '/api/v1/analytics/role/nursing': ['nursing.read'],
      '/api/v1/analytics/role/pharmacy': ['pharmacy.read'],
      '/api/v1/analytics/role/lab': ['lab.read'],
      '/api/v1/analytics/role/reception': ['appointments.read'],
      '/api/v1/analytics/role/hr': ['employees.read', 'attendance.read'],
    };
    for (const [path, perms] of Object.entries(expected)) {
      const found = guards(path);
      expect(found.length, path).toBeGreaterThanOrEqual(1);
      for (const g of found) expect(g, path).toEqual(perms);
    }
    // Hospital views only in the Suntek-OPR router, HR views only in Suntek-HRS.
    const mounted = (p) => routes.filter((r) => r.path === p).length;
    expect(mounted('/api/v1/mgt/analytics/role/clinic')).toBe(0);
    expect(mounted('/api/v1/ops/analytics/role/hr')).toBe(0);
    expect(mounted('/api/v1/ops/me/analytics')).toBe(0);
    // Self-service: requireEmployee in the handler (the SELF rule above refuses staff logins).
    expect(routes.some((r) => productAlias(r.path) === '/api/v1/me/analytics')).toBe(true);
  });

  it('HMS P8: the intelligence dashboard needs intelligence.read (owners, admins, clinic managers)', () => {
    const intel = routes
      .filter((r) => productAlias(r.path) === '/api/v1/analytics/intelligence')
      .map((r) => r.guards.filter((g) => typeof g === 'string' && g.includes('.')));
    expect(intel.length).toBeGreaterThanOrEqual(1);
    for (const g of intel) expect(g).toEqual(['intelligence.read']);
    const holders = Object.entries(ROLES)
      .filter(([, r]) => r.permissions.includes('intelligence.read'))
      .map(([k]) => k)
      .sort();
    expect(holders).toEqual(['clinic_manager', 'organization_admin', 'organization_owner']);
  });

  it('every listed handler check matches a mounted route (no stale entries)', () => {
    const mounted = new Set(routes.map(key));
    const stale = [...Object.keys(HANDLER_CHECKED), ...Object.keys(PUBLIC)].filter(
      (k) => !mounted.has(k),
    );
    expect(stale).toEqual([]);
  });
});
