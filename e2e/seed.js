#!/usr/bin/env node
/**
 * Prepares the E2E database: drops and recreates `healthos_e2e_test`, applies every migration, then
 * creates fictional hospitals through the real API (in-process), so every validation applies:
 * - "E2E Clinic" (e2e-clinic): one login per role, a manager and an employee, a doctor with hours,
 *   leave, attendance and payroll set-up, both products active.
 * - "Other Clinic" (e2e-other): a patient for cross-tenant checks; Suntek-HRS suspended (read-only).
 * - A platform console admin.
 * Ids the specs need are written to e2e/.state/seed.json.
 * Run by `npm run e2e` before Playwright starts the servers.
 */
import { mkdir, rm, writeFile } from 'node:fs/promises';
import knex from 'knex';
import Redis from 'ioredis';
import request from 'supertest';
import { E2E, STATE_FILE, apiEnv } from './env.js';

const url = new URL(E2E.databaseUrl);
const dbName = url.pathname.slice(1);
if (!/_test$/.test(dbName)) throw new Error(`Refusing to reset ${dbName}`);

const admin = knex({
  client: 'pg',
  connection: {
    connectionString: Object.assign(new URL(url), { pathname: '/postgres' }).toString(),
  },
});
await admin.raw(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
await admin.raw(`CREATE DATABASE ${dbName}`);
await admin.destroy();

Object.assign(process.env, apiEnv);
const { migrationsDir } = await import('../apps/api/tests/integration/test-db.js');
const migrator = knex({
  client: 'pg',
  connection: E2E.databaseUrl,
  migrations: { directory: migrationsDir, loadExtensions: ['.js'] },
});
await migrator.migrate.latest();
await migrator.destroy();

// Files uploaded by earlier runs.
await rm(new URL('./.uploads', import.meta.url), { recursive: true, force: true });

// Fresh rate-limit counters for this run.
const redis = new Redis(E2E.redisUrl);
await redis.flushdb();
await redis.quit();

const { loadConfig } = await import('../apps/api/src/config/env.js');
const { createApp } = await import('../apps/api/src/app.js');
const { createLogger } = await import('../apps/api/src/core/logger.js');
const { createDb, withSystem } = await import('../apps/api/src/core/db.js');
const { createMemoryStore } = await import('../apps/api/src/core/rate-limit.js');
const { createMemorySms } = await import('../apps/api/src/integrations/sms/index.js');
const { createMemoryWhatsApp } = await import('../apps/api/src/integrations/whatsapp/index.js');
const { createOrganizationWithOwner } =
  await import('../apps/api/src/modules/organizations/index.js');
const { hashPassword } = await import('../apps/api/src/modules/authentication/passwords.js');

const config = loadConfig();
const db = createDb(config);
const app = createApp({
  config,
  logger: createLogger(config),
  db,
  sms: createMemorySms(),
  whatsapp: createMemoryWhatsApp(),
  rateLimitStore: createMemoryStore(),
  checks: {},
});
const api = (token) => ({
  get: (u) => request(app).get(`/api/v1${u}`).set('Authorization', `Bearer ${token}`),
  post: (u, b) => request(app).post(`/api/v1${u}`).set('Authorization', `Bearer ${token}`).send(b),
  put: (u, b) => request(app).put(`/api/v1${u}`).set('Authorization', `Bearer ${token}`).send(b),
  patch: (u, b) =>
    request(app).patch(`/api/v1${u}`).set('Authorization', `Bearer ${token}`).send(b),
});
const must = (res, label) => {
  if (res.status >= 300) throw new Error(`${label}: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
};

const passwordHash = await hashPassword(E2E.password);
const { organization } = await createOrganizationWithOwner(db, {
  name: 'E2E Clinic',
  slug: E2E.org,
  owner: { email: E2E.owner, fullName: 'Olivia Owner' },
  branch: { name: 'Main', code: 'MAIN' },
  passwordHash,
});
await withSystem(db, async (trx) => {
  await trx('users').where({ email: E2E.owner }).update({ must_change_password: false });
  const products = await trx('products').whereIn('code', ['SUNTEK_MGT', 'SUNTEK_OPS']).select('id');
  await trx('organization_subscriptions').insert(
    products.map((p) => ({
      organization_id: organization.id,
      product_id: p.id,
      status: 'active',
      reason: 'E2E test organization',
    })),
  );
  const [hr] = await trx('users')
    .insert({
      organization_id: organization.id,
      email: E2E.hr,
      full_name: 'Harish HR',
      password_hash: passwordHash,
      must_change_password: false,
    })
    .returning('id');
  await trx('user_role_assignments').insert({
    organization_id: organization.id,
    user_id: hr.id,
    role_key: 'hr_manager',
  });
});

/** Adds a staff login with one role to an organization (fictional person). */
async function addStaff(organizationId, email, fullName, role, branchId = null) {
  return withSystem(db, async (trx) => {
    const [user] = await trx('users')
      .insert({
        organization_id: organizationId,
        email,
        full_name: fullName,
        password_hash: passwordHash,
        must_change_password: false,
      })
      .returning('id');
    await trx('user_role_assignments').insert({
      organization_id: organizationId,
      user_id: user.id,
      role_key: role,
      branch_id: branchId,
    });
    return user.id;
  });
}
const receptionUser = await addStaff(
  organization.id,
  E2E.reception,
  'Rekha Reception',
  'receptionist',
);
const doctorUser = await addStaff(organization.id, E2E.doctor, 'Dr. Asha Doctor', 'doctor');
await addStaff(organization.id, E2E.lockout, 'Lata Lockout', 'receptionist');
const managerUser = await addStaff(
  organization.id,
  E2E.manager,
  'Mohan Manager',
  'department_manager',
);
await withSystem(db, (trx) =>
  trx('platform_admins').insert({
    email: E2E.platformAdmin,
    full_name: 'Suresh Suntek',
    password_hash: passwordHash,
    must_change_password: false,
  }),
);

const login = must(
  await request(app).post('/api/v1/auth/login').send({ email: E2E.owner, password: E2E.password }),
  'owner login',
);
const owner = api(login.accessToken);
const branch = await withSystem(db, (trx) =>
  trx('branches').where({ organization_id: organization.id }).first('id'),
);
// A payroll manager is limited to branches (owner decision 2026-12-09).
await addStaff(organization.id, E2E.payroll, 'Pavan Payroll', 'payroll_manager', branch.id);
must(
  await owner.patch(`/branches/${branch.id}`, {
    location: E2E.branchLocation,
    geofenceRadiusM: 100,
  }),
  'branch location',
);
const department = must(await owner.post('/departments', { name: 'Front Office' }), 'department');
const designation = must(await owner.post('/designations', { name: 'Assistant' }), 'designation');
const shift = must(
  await owner.post('/shifts', {
    name: 'General',
    startTime: '09:00',
    endTime: '18:00',
    breakMinutes: 60,
  }),
  'shift',
);
const placement = {
  branchId: branch.id,
  departmentId: department.id,
  designationId: designation.id,
  shiftId: shift.id,
  weeklyOffDays: [0],
  joiningDate: '2025-01-01',
};
const manager = must(
  await owner.post('/hr/employees', {
    ...placement,
    fullName: 'Mohan Manager',
    mobile: E2E.managerMobile,
    userId: managerUser,
  }),
  'manager employee',
);
const employee = must(
  await owner.post('/hr/employees', {
    ...placement,
    fullName: 'Esha Employee',
    mobile: E2E.employeeMobile,
    reportingManagerId: manager.id,
  }),
  'employee',
);
must(
  await owner.post('/leave/types', {
    name: 'Casual Leave',
    code: 'CL',
    annualQuota: 12,
    approver: 'manager',
  }),
  'leave type',
);
const basic = must(
  await owner.post('/payroll/components', {
    name: 'Basic',
    code: 'BASIC',
    kind: 'earning',
    displayOrder: 1,
  }),
  'basic component',
);
for (const [person, amount] of [
  [employee, '18000'],
  [manager, '30000'],
]) {
  must(
    await owner.post('/payroll/structures', {
      employeeId: person.id,
      effectiveFrom: '2025-01-01',
      lines: [{ componentId: basic.id, amount }],
    }),
    'salary structure',
  );
}
// A doctor who sees patients every day, all day (so tests never depend on the time of day).
const doctor = must(
  await owner.post('/doctors', {
    displayName: 'Dr. Asha Doctor',
    specialization: 'General physician',
    branchId: branch.id,
    userId: doctorUser,
    consultationMinutes: 10,
  }),
  'doctor',
);
must(
  await owner.put(`/doctors/${doctor.id}/schedule`, {
    sessions: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
      dayOfWeek,
      startTime: '00:00',
      endTime: '23:59',
      slotMinutes: 15,
      patientsPerSlot: 3,
    })),
  }),
  'doctor schedule',
);
must(
  await owner.put('/hr/claims/loan-settings', {
    loans: { enabled: true, hrLimit: '5000000' },
    advances: { enabled: true, hrLimit: '2000000' },
  }),
  'loan settings',
);
const notice = must(
  await owner.post('/privacy/notices', {
    version: 'e2e-1',
    title: 'Privacy notice',
    content: 'Placeholder privacy notice for automated tests only.',
  }),
  'notice',
);
must(await owner.post(`/privacy/notices/${notice.id}/publish`), 'publish notice');

// ---- Hospital B: a patient for cross-tenant checks; Suntek-HRS suspended, so HR pages are read-only.
const other = await createOrganizationWithOwner(db, {
  name: 'Other Clinic',
  slug: E2E.otherOrg,
  owner: { email: E2E.otherOwner, fullName: 'Oscar Other' },
  branch: { name: 'Other Main', code: 'OMAIN' },
  passwordHash,
});
await withSystem(db, async (trx) => {
  await trx('users').where({ email: E2E.otherOwner }).update({ must_change_password: false });
  const products = await trx('products')
    .whereIn('code', ['SUNTEK_MGT', 'SUNTEK_OPS'])
    .select('id', 'code');
  await trx('organization_subscriptions').insert(
    products.map((p) => ({
      organization_id: other.organization.id,
      product_id: p.id,
      status: p.code === 'SUNTEK_OPS' ? 'active' : 'suspended',
      reason: 'E2E test organization',
    })),
  );
});
const otherOwner = api(
  must(
    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: E2E.otherOwner, password: E2E.password }),
    'other owner login',
  ).accessToken,
);
const otherNotice = must(
  await otherOwner.post('/privacy/notices', {
    version: 'e2e-other-1',
    title: 'Privacy notice',
    content: 'Placeholder privacy notice for automated tests only.',
  }),
  'other notice',
);
must(await otherOwner.post(`/privacy/notices/${otherNotice.id}/publish`), 'other publish');
const otherPatient = must(
  await otherOwner.post('/patients', {
    fullName: 'Bina Other',
    phone: '9000000301',
    dateOfBirth: '1985-02-03',
    gender: 'female',
    relationship: 'self',
    branchId: other.branch.id,
    privacyNoticeAcknowledged: true,
  }),
  'other patient',
);

await mkdir(new URL('.', STATE_FILE), { recursive: true });
await writeFile(
  STATE_FILE,
  JSON.stringify(
    {
      organizationId: organization.id,
      branchId: branch.id,
      doctorId: doctor.id,
      employeeId: employee.id,
      managerId: manager.id,
      receptionUserId: receptionUser,
      otherOrganizationId: other.organization.id,
      otherPatientId: otherPatient.patient?.id ?? otherPatient.id,
    },
    null,
    2,
  ),
);

await db.destroy();
process.stdout.write(`E2E database ready: ${dbName} (organization ${E2E.org})\n`);
