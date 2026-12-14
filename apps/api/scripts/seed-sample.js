#!/usr/bin/env node
/**
 * Creates a complete sample hospital with fictional data, so every screen can be tried locally and
 * on staging.
 *
 *   npm run seed:sample                 # organization code "sunrise"
 *   npm run seed:sample -- --slug other # another sample organization
 *
 * - Development by default. On a deployed server (staging/production) it runs only with
 *   --allow-deployed, for a pilot demo hospital with fictional data. Never mix it with real data.
 * - Every person, phone number and record is made up. Phone numbers use the +91 90000 00xxx range.
 * - Prints the staff logins with a freshly generated password (nothing is hardcoded).
 * - The privacy notice is placeholder text, clearly marked; it is not legal wording.
 *
 * It runs the real API in-process and calls it over HTTP, so every validation and permission
 * check applies, then adds some past visits and attendance directly for the analytics screens.
 */
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { loadConfig } from '../src/config/env.js';
import { createApp } from '../src/app.js';
import { createLogger } from '../src/core/logger.js';
import { createDb, withSystem, withTenant } from '../src/core/db.js';
import { createMemoryStore } from '../src/core/rate-limit.js';
import { createMemorySms } from '../src/integrations/sms/index.js';
import { createMemoryWhatsApp } from '../src/integrations/whatsapp/index.js';
import { createOrganizationWithOwner } from '../src/shared/organizations/index.js';
import { generateTemporaryPassword, hashPassword } from '../src/shared/authentication/passwords.js';
import { addDays, dayOfWeek } from '../src/products/hrs/modules/hr-attendance/calc.js';
import { localDate } from '../src/products/opr/modules/clinic/calc.js';
import { DEMO_SEED_COMPLETED, DEMO_SEED_VERSION } from '../src/demo/daily-reset.js';
import { leaveEnd, seedMore } from './sample-seed-more.js';

const { values } = parseArgs({
  options: {
    slug: { type: 'string', default: 'sunrise' },
    'allow-deployed': { type: 'boolean', default: false },
  },
});
const slug = values.slug;
if (!/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(slug)) {
  console.error('--slug must be lowercase letters, digits and dashes');
  process.exit(1);
}

const config = loadConfig();
const deployed = !['development', 'test'].includes(config.APP_ENV);
if (deployed && !values['allow-deployed']) {
  console.error(
    `APP_ENV is ${config.APP_ENV}. To create a separate DEMO hospital with fictional data on this server, run again with --allow-deployed.`,
  );
  process.exit(1);
}
const db = createDb(config);

const exists = await withSystem(db, (trx) => trx('organizations').where({ slug }).first('id'));
if (exists) {
  console.error(
    `An organization with code "${slug}" already exists. Use --slug to choose another.`,
  );
  await db.destroy();
  process.exit(1);
}

// DEMO_PASSWORD (set in the server's .env) avoids printing a password in logs.
const passwordFromEnv = process.env.DEMO_PASSWORD;
if (passwordFromEnv !== undefined && passwordFromEnv.length < 12) {
  console.error('DEMO_PASSWORD must be at least 12 characters.');
  await db.destroy();
  process.exit(1);
}
const password = passwordFromEnv || generateTemporaryPassword();
const passwordHash = await hashPassword(password);
const domain = `${slug}.test`;
const created = await createOrganizationWithOwner(db, {
  name: 'Sunrise Hospital',
  slug,
  owner: { email: `owner@${domain}`, fullName: 'Hospital Owner' },
  branch: { name: 'Main Branch', code: 'MAIN' },
  passwordHash,
});
const org = created.organization.id;
await withSystem(db, (trx) =>
  trx('users').where({ id: created.owner.id }).update({ must_change_password: false }),
);
// ---- platform-console logins for the operator's team (not part of any hospital). Created FIRST, so
// a later failure in this script can never leave the demo without them (that showed as a 401 on
// /platform when the seed stopped part-way).
const platformEmail = `platform@${domain}`;
const platformEmail2 = `platform2@${domain}`;
await withSystem(db, async (trx) => {
  for (const [email, name] of [
    [platformEmail, 'Platform Admin'],
    [platformEmail2, 'Platform Admin Two'],
  ]) {
    await trx('platform_admins')
      .insert({ email, full_name: name, password_hash: passwordHash, must_change_password: false })
      .onConflict(trx.raw('(lower(email))'))
      .merge([
        'password_hash',
        'must_change_password',
        'status',
        'failed_login_count',
        'locked_until',
      ]);
  }
});
// The demo organization uses both products (a real organization gets them from a platform admin).
await withSystem(db, async (trx) => {
  const products = await trx('products').whereIn('code', ['SUNTEK_MGT', 'SUNTEK_OPS']).select('id');
  await trx('organization_subscriptions').insert(
    products.map((p) => ({
      organization_id: org,
      product_id: p.id,
      status: 'active',
      reason: 'Annual plan',
    })),
  );
});

// The fictional sample hospital shows every module. A real hospital gets nursing and clinical notes
// only after Suntek's review (owner decision D1; platform console, "Modules that need a review").
await withSystem(db, (trx) =>
  trx('organization_module_switches').insert(
    ['nursing', 'clinical'].map((code) => ({
      organization_id: org,
      product_id: trx('products').select('id').where({ code: 'SUNTEK_OPS' }),
      module_code: code,
      enabled: true,
      reason: 'Fictional sample hospital (development or staging only)',
    })),
  ),
);

// ---- run the API in-process (SMS is captured in memory, never sent)
const memorySms = createMemorySms();
const app = createApp({
  config,
  logger: createLogger({ ...config, LOG_LEVEL: 'silent' }),
  db,
  sms: memorySms,
  whatsapp: createMemoryWhatsApp(),
  rateLimitStore: createMemoryStore(),
  checks: {},
});
const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const BASE = `http://127.0.0.1:${server.address().port}/api/v1`;
const H = { 'content-type': 'application/json', 'x-requested-with': 'healthos-web' };
let token;
async function call(method, path, body, headers = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { ...H, ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = res.status === 204 ? null : await res.json();
  if (!res.ok)
    throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(data?.error ?? data)}`);
  return data;
}
token = (await call('POST', '/auth/login', { email: `owner@${domain}`, password })).accessToken;

try {
  const branchId = created.branch.id;
  // Example coordinates (central Bengaluru). Change them under Branches to your real location.
  await call('PATCH', `/branches/${branchId}`, {
    address: '14 Residency Road, Bengaluru',
    location: { latitude: 12.9716, longitude: 77.5946 },
    geofenceRadiusM: 100,
  });

  // ---- staff logins
  const staff = {};
  for (const [key, name, role] of [
    // A second owner (partner) and two admins: every role has at least two logins.
    ['owner2', 'Hospital Owner Two', 'organization_owner'],
    ['admin', 'Hospital Admin', 'organization_admin'],
    ['admin2', 'Hospital Admin Two', 'organization_admin'],
    ['clinic', 'Clinic Manager', 'clinic_manager'],
    ['clinic2', 'Clinic Manager Two', 'clinic_manager'],
    ['reception', 'Receptionist', 'receptionist'],
    ['reception2', 'Receptionist Two', 'receptionist'],
    ['doctor', 'Dr. Kavya Iyer', 'doctor'],
    ['doctor2', 'Dr. Arjun Menon', 'doctor'],
    ['doctor3', 'Dr. Meera Pillai', 'doctor'],
    ['doctor4', 'Dr. Rahul Verma', 'doctor'],
    ['nurse', 'Nisha Thomas', 'nurse'],
    ['nurse2', 'Pooja Shetty', 'nurse'],
    ['hr', 'HR Manager', 'hr_manager'],
    ['hr2', 'HR Manager Two', 'hr_manager'],
    ['payroll', 'Payroll Manager', 'payroll_manager'],
    ['payroll2', 'Payroll Manager Two', 'payroll_manager'],
    ['manager', 'Meena Kulkarni', 'department_manager'],
    ['manager2', 'Vikram Reddy', 'department_manager'],
    // Team leaders see only the people who report to them (Suresh: lab, Farhan: pharmacy).
    ['teamlead', 'Suresh Naidu', 'team_leader'],
    ['teamlead2', 'Farhan Qureshi', 'team_leader'],
    // Finance records payouts of approved claims and salary advances.
    ['finance', 'Finance Officer', 'finance_manager'],
    ['finance2', 'Finance Officer Two', 'finance_manager'],
    // Pharmacists keep the medicine stock and dispense to patients (HMS P4).
    ['pharmacy', 'Deepa Varghese', 'pharmacist'],
    ['pharmacy2', 'Rahim Siddiqui', 'pharmacist'],
    // Lab technicians collect samples, enter and release results (HMS P5).
    ['lab', 'Joseph Mathew', 'lab_technician'],
    ['lab2', 'Lakshmi Das', 'lab_technician'],
  ]) {
    const [u] = await withTenant(db, org, (trx) =>
      trx('users')
        .insert({
          organization_id: org,
          email: `${key}@${domain}`,
          full_name: name,
          password_hash: passwordHash,
        })
        .returning('id'),
    );
    await withTenant(db, org, (trx) =>
      trx('user_role_assignments').insert({
        organization_id: org,
        user_id: u.id,
        role_key: role,
        // A payroll manager is limited to branches; owner and admin cover the whole organization.
        branch_id: role === 'payroll_manager' ? branchId : null,
      }),
    );
    staff[key] = u.id;
  }

  // ---- organisation structure
  const dept = {};
  for (const name of ['Clinical', 'Nursing', 'Front Office', 'Pharmacy', 'Laboratory'])
    dept[name] = (await call('POST', '/departments', { name })).id;
  const desig = {};
  for (const name of [
    'Doctor',
    'Staff Nurse',
    'Receptionist',
    'Manager',
    'Pharmacist',
    'Lab Technician',
  ])
    desig[name] = (await call('POST', '/designations', { name })).id;
  const shift = await call('POST', '/shifts', {
    name: 'General 9–6',
    startTime: '09:00',
    endTime: '18:00',
    breakMinutes: 60,
  });
  const today = localDate('Asia/Kolkata');
  const holiday = addDays(today, 10);
  await call('POST', '/holidays', { date: holiday, name: 'Festival holiday' });
  // The first working day on or after `date` (demo employees have Sunday off), so leave requests
  // never fall entirely on week-offs or the holiday, whatever day the seed runs.
  const workday = (date) => {
    let d = date;
    while (dayOfWeek(d) === 0 || d === holiday) d = addDays(d, 1);
    return d;
  };

  // ---- employees (fictional; mobiles in the +91 90000 00xxx range)
  // [name, mobile, designation, department, reports to, staff login key or null]
  const people = [
    ['Meena Kulkarni', '9000000101', 'Manager', 'Front Office', null, 'manager'],
    ['Vikram Reddy', '9000000109', 'Manager', 'Nursing', null, 'manager2'],
    ['Kavya Iyer', '9000000105', 'Doctor', 'Clinical', null, 'doctor'],
    ['Arjun Menon', '9000000112', 'Doctor', 'Clinical', null, 'doctor2'],
    ['Nisha Thomas', '9000000110', 'Staff Nurse', 'Nursing', 'Vikram Reddy', 'nurse'],
    ['Pooja Shetty', '9000000111', 'Staff Nurse', 'Nursing', 'Vikram Reddy', 'nurse2'],
    // Employees who sign in with company code + mobile + code:
    ['Ravi Kumar', '9000000102', 'Staff Nurse', 'Nursing', 'Vikram Reddy', null],
    ['Sara George', '9000000103', 'Staff Nurse', 'Nursing', 'Vikram Reddy', null],
    ['Divya Nair', '9000000108', 'Staff Nurse', 'Nursing', 'Vikram Reddy', null],
    ['Imran Sheikh', '9000000104', 'Receptionist', 'Front Office', 'Meena Kulkarni', null],
    ['Leela Joshi', '9000000106', 'Receptionist', 'Front Office', 'Meena Kulkarni', null],
    ['Kiran Patil', '9000000107', 'Receptionist', 'Front Office', 'Meena Kulkarni', null],
    ['Farhan Qureshi', '9000000113', 'Pharmacist', 'Pharmacy', 'Meena Kulkarni', 'teamlead2'],
    ['Anita Fernandes', '9000000114', 'Pharmacist', 'Pharmacy', 'Farhan Qureshi', null],
    ['Suresh Naidu', '9000000115', 'Lab Technician', 'Laboratory', 'Vikram Reddy', 'teamlead'],
    ['Rekha Hegde', '9000000116', 'Lab Technician', 'Laboratory', 'Suresh Naidu', null],
  ];
  const emp = {};
  for (const [name, mobile, d, dp, manager, login] of people) {
    emp[name] = (
      await call('POST', '/hr/employees', {
        fullName: name,
        mobile,
        branchId,
        departmentId: dept[dp],
        designationId: desig[d],
        shiftId: shift.id,
        weeklyOffDays: [0],
        joiningDate: addDays(today, -400),
        reportingManagerId: manager ? emp[manager].id : null,
        // Doctors, nurses and managers also have email logins.
        userId: login ? staff[login] : null,
      })
    ).id;
    emp[name] = { id: emp[name] };
  }
  // The sample staff have worked here since joining, so their record dates from then: days without
  // attendance are absences, not "not recorded" days (owner decision 2026-12-14).
  await withTenant(db, org, (trx) =>
    trx('employees')
      .where({ organization_id: org })
      .update({ created_at: trx.ref('joining_date') }),
  );

  // ---- leave types
  await call('POST', '/leave/types', {
    name: 'Casual Leave',
    code: 'CL',
    annualQuota: 12,
    accrual: 'monthly',
  });
  await call('POST', '/leave/types', { name: 'Sick Leave', code: 'SL', annualQuota: 7 });

  // ---- attendance for the last two weeks (Mon–Sat), with some late and half days
  const pattern = [
    ['09:02', '18:10'],
    ['09:25', '18:30'],
    ['09:05', '14:30'],
    ['08:58', '19:45'],
    ['09:40', '18:05'],
    ['08:55', '18:00'],
  ];
  let k = 0;
  for (let back = 14; back >= 1; back--) {
    const date = addDays(today, -back);
    if (dayOfWeek(date) === 0) continue;
    for (const name of Object.keys(emp)) {
      const [checkIn, checkOut] = pattern[k++ % pattern.length];
      await call('PUT', `/attendance/employees/${emp[name].id}/days/${date}`, {
        checkIn,
        checkOut,
        reason: 'Attendance register entry',
      });
    }
  }

  // ---- doctors and hours
  const doctorA = await call('POST', '/doctors', {
    displayName: 'Dr. Kavya Iyer',
    specialization: 'General physician',
    branchId,
    userId: staff.doctor,
    consultationMinutes: 10,
  });
  const doctorB = await call('POST', '/doctors', {
    displayName: 'Dr. Arjun Menon',
    specialization: 'Paediatrics',
    branchId,
    userId: staff.doctor2,
    consultationMinutes: 12,
  });
  const doctorC = await call('POST', '/doctors', {
    displayName: 'Dr. Meera Pillai',
    specialization: 'Gynaecology',
    branchId,
    userId: staff.doctor3,
    consultationMinutes: 15,
  });
  const doctorD = await call('POST', '/doctors', {
    displayName: 'Dr. Rahul Verma',
    specialization: 'Orthopaedics',
    branchId,
    userId: staff.doctor4,
    consultationMinutes: 15,
  });
  const week = [1, 2, 3, 4, 5, 6];
  await call('PUT', `/doctors/${doctorA.id}/schedule`, {
    sessions: week.flatMap((d) => [
      { dayOfWeek: d, startTime: '09:00', endTime: '13:00', slotMinutes: 10, patientsPerSlot: 1 },
      { dayOfWeek: d, startTime: '17:00', endTime: '20:00', slotMinutes: 10, patientsPerSlot: 1 },
    ]),
  });
  await call('PUT', `/doctors/${doctorB.id}/schedule`, {
    sessions: week.map((d) => ({
      dayOfWeek: d,
      startTime: '10:00',
      endTime: '14:00',
      slotMinutes: 15,
      patientsPerSlot: 2,
    })),
  });

  // Dr. Meera: mornings Mon/Wed/Fri. Dr. Rahul: evenings Tue/Thu/Sat (different schedules to show).
  await call('PUT', `/doctors/${doctorC.id}/schedule`, {
    sessions: [1, 3, 5].map((d) => ({
      dayOfWeek: d,
      startTime: '09:30',
      endTime: '13:30',
      slotMinutes: 15,
      patientsPerSlot: 1,
    })),
  });
  await call('PUT', `/doctors/${doctorD.id}/schedule`, {
    sessions: [2, 4, 6].map((d) => ({
      dayOfWeek: d,
      startTime: '16:00',
      endTime: '20:00',
      slotMinutes: 20,
      patientsPerSlot: 1,
    })),
  });

  // ---- privacy notice (placeholder)
  const notice = await call('POST', '/privacy/notices', {
    version: 'v1',
    title: 'How we use your information (placeholder)',
    content:
      'PLACEHOLDER — NOT LEGAL TEXT.\n\nReplace this with a privacy notice written with your legal adviser. It should explain what personal data you collect, why, how long you keep it, who you share it with, and how patients can access, correct or erase their data or raise a grievance.',
  });
  await call('POST', `/privacy/notices/${notice.id}/publish`);

  // ---- patients (one family sharing a phone, plus others)
  const patients = {};
  const register = async (
    fullName,
    dateOfBirth,
    phone,
    relationship = 'self',
    gender = null,
    consents = { whatsappService: true, smsService: true, marketing: false },
  ) => {
    const p = await call('POST', '/patients', {
      fullName,
      dateOfBirth,
      gender,
      phone,
      relationship,
      branchId,
      privacyNoticeAcknowledged: true,
      consents,
      confirmNotDuplicate: true,
    });
    patients[fullName] = p.id;
  };
  await register('Asha Rao', '1988-04-12', '9000000201', 'self', 'female');
  await register('Kabir Rao', '2016-09-01', '9000000201', 'child', 'male');
  await register('Rohit Sharma', '1979-01-23', '9000000202', 'self', 'male');
  await register('Fatima Khan', '1995-07-30', '9000000203', 'self', 'female');
  await register('Gopal Krishnan', '1950-11-05', '9000000204', 'self', 'male');
  await register('Lata Rao', '1960-02-14', '9000000201', 'parent', 'female');
  await register('Priya Sharma', '1983-06-21', '9000000202', 'spouse', 'female');
  await register('Neha Gupta', '1993-08-19', '9000000205', 'self', 'female');
  await register('Arun Mishra', '1971-12-02', '9000000206', 'self', 'male');
  // More patients: every age group, a third family, and different message consents.
  const smsOnly = { whatsappService: false, smsService: true, marketing: false };
  const noMessages = { whatsappService: false, smsService: false, marketing: false };
  const allConsents = { whatsappService: true, smsService: true, marketing: true };
  await register('Zoya Ansari', '2023-03-15', '9000000207', 'self', 'female', smsOnly);
  await register('Manoj Patel', '1985-10-09', '9000000208', 'self', 'male', allConsents);
  await register('Sunita Patel', '1987-01-30', '9000000208', 'spouse', 'female', allConsents);
  await register('Aarav Patel', '2012-06-18', '9000000208', 'child', 'male', allConsents);
  await register('Harish Bhat', '1945-04-25', '9000000210', 'self', 'male', noMessages);
  await register('Meenal Desai', '2001-09-12', '9000000211', 'self', 'female', smsOnly);
  await register('Tanvi Chopra', '1998-12-05', '9000000212', 'self', 'female');
  // Lata was added "online" by her daughter: she waits for the hospital's check (Patient privacy).
  await withTenant(db, org, (trx) =>
    trx('contact_patient_links')
      .where({ organization_id: org, patient_id: patients['Lata Rao'] })
      .update({
        authorization_status: 'pending',
        authorized_at: null,
        authorized_by_user_id: null,
        created_via: 'portal',
      }),
  );
  // A look-alike registration for the duplicate review list (never merged automatically).
  await register('Aasha Rao', '1988-04-12', '9000000209', 'self', 'female');

  // ---- today's bookings (future slots only)
  const book = async (patient, doctor) => {
    const { slots } = await call('GET', `/doctors/${doctor.id}/slots?date=${today}`);
    const slot = slots.find((s) => s.available);
    if (slot)
      await call('POST', '/appointments', {
        patientId: patients[patient],
        doctorId: doctor.id,
        slotStart: slot.start,
      });
  };
  await book('Asha Rao', doctorA);
  await book('Rohit Sharma', doctorA);
  await book('Kabir Rao', doctorB);

  // ---- two weeks of past visits for the analytics screens (direct inserts, clearly synthetic),
  // plus one clinic day about 1-5 months back, so the six-month chart has past months on any day
  // of the month (with two weeks only, it showed a single month from the 15th onwards).
  const monthly = [150, 120, 90, 60, 30].map((b) =>
    dayOfWeek(addDays(today, -b)) === 0 ? b + 1 : b,
  );
  const pastDays = [...monthly, ...Array.from({ length: 14 }, (_, k) => 14 - k)];
  await withTenant(db, org, async (trx) => {
    const ids = Object.values(patients);
    for (const back of pastDays) {
      const date = addDays(today, -back);
      if (dayOfWeek(date) === 0) continue;
      let token = 0;
      for (const [i, pid] of ids.entries()) {
        for (const doctor of [doctorA, doctorB, doctorC, doctorD]) {
          if ((back + i) % 3 === 0 && doctor === doctorB) continue;
          // Dr. Meera and Dr. Rahul see fewer patients (part-time schedules).
          if (doctor === doctorC && (back + i) % 4 !== 0) continue;
          if (doctor === doctorD && (back + i) % 5 !== 0) continue;
          token += 1;
          const noShow = (back + i) % 7 === 0;
          const arrive =
            new Date(`${date}T03:30:00Z`).getTime() + (token * 9 + (i % 3) * 7) * 60_000;
          const called = arrive + (10 + ((back * 3 + i) % 25)) * 60_000;
          const done = called + (6 + ((back + i) % 9)) * 60_000;
          await trx('queue_entries').insert({
            organization_id: org,
            branch_id: branchId,
            doctor_id: doctor.id,
            queue_date: date,
            patient_id: pid,
            token_number: token,
            kind: 'walk_in',
            status: noShow ? 'no_show' : 'completed',
            tracking_code: randomBytes(12).toString('base64url'),
            checked_in_at: noShow ? null : new Date(arrive),
            called_at: noShow ? null : new Date(called),
            started_at: noShow ? null : new Date(called),
            completed_at: noShow ? null : new Date(done),
          });
        }
      }
      await trx('queue_counters')
        .insert({
          organization_id: org,
          doctor_id: doctorA.id,
          queue_date: date,
          last_token: token,
        })
        .onConflict(['organization_id', 'doctor_id', 'queue_date'])
        .merge();
      for (const doctor of [doctorB, doctorC, doctorD]) {
        await trx('queue_counters')
          .insert({
            organization_id: org,
            doctor_id: doctor.id,
            queue_date: date,
            last_token: token,
          })
          .onConflict(['organization_id', 'doctor_id', 'queue_date'])
          .merge();
      }
    }
  });

  // ---- last month: full attendance, salaries and an APPROVED payroll run
  const [ty, tm] = today.split('-').map(Number);
  const prev = tm === 1 ? `${ty - 1}-12` : `${ty}-${String(tm - 1).padStart(2, '0')}`;
  const prevDays = new Date(
    Date.UTC(Number(prev.slice(0, 4)), Number(prev.slice(5, 7)), 0),
  ).getUTCDate();
  const monthPattern = [
    ['09:02', '18:10'],
    ['09:24', '18:30'],
    ['09:05', '18:20'],
    ['08:58', '19:40'],
    ['09:41', '18:05'],
    ['08:55', '18:00'],
    ['09:00', '13:30'],
  ];
  let m = 0;
  for (const [name] of people) {
    for (let d = 1; d <= prevDays; d++) {
      const date = `${prev}-${String(d).padStart(2, '0')}`;
      if (dayOfWeek(date) === 0) continue;
      if ((d * 7 + m) % 23 === 0) {
        m++;
        continue; // an occasional absence
      }
      const [checkIn, checkOut] = monthPattern[(m++ + d) % monthPattern.length];
      await call('PUT', `/attendance/employees/${emp[name].id}/days/${date}`, {
        checkIn,
        checkOut,
        reason: 'Attendance register entry',
      });
    }
  }
  await call('PUT', '/attendance/policy', {
    fullDayMinutes: 480,
    halfDayMinutes: 240,
    belowHalfDayStatus: 'absent',
    lateGraceMinutes: 10,
    lateFreePerMonth: 2,
    latePenaltyMode: 'half_day_per_n',
    latePenaltyEveryN: 3,
    overtimeAfterMinutes: 60, // overtime after 8 h + 1 h = 9 h worked (was 540: 17 h, report B14)
    minPunchGapSeconds: 60,
  });

  // ---- history (test report: "June to September empty", "first days of this month absent"): four
  // more months of attendance, each with an approved payroll (runs below), and this month from the
  // 1st, so every trend and monthly page has data. One day for all employees at a time.
  const monthsBack = (n) => new Date(Date.UTC(ty, tm - 1 - n, 1)).toISOString().slice(0, 7);
  const historyMonths = [5, 4, 3, 2].map(monthsBack);
  const daysIn = (month) =>
    new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const historyDates = [];
  for (const month of historyMonths)
    for (let d = 1; d <= daysIn(month); d++) {
      const date = `${month}-${String(d).padStart(2, '0')}`;
      if (dayOfWeek(date) !== 0) historyDates.push(date);
    }
  // This month up to the last two weeks (those are filled above).
  for (let date = `${today.slice(0, 7)}-01`; date < addDays(today, -14); date = addDays(date, 1))
    if (dayOfWeek(date) !== 0 && date !== holiday) historyDates.push(date);
  let hist = 0;
  for (const date of historyDates) {
    await Promise.all(
      people.map(([name]) => {
        const i = hist++;
        if (i % 29 === 7) return null; // an occasional absence
        const [checkIn, checkOut] = monthPattern[i % monthPattern.length];
        return call('PUT', `/attendance/employees/${emp[name].id}/days/${date}`, {
          checkIn,
          checkOut,
          reason: 'Attendance register entry',
        });
      }),
    );
  }
  const basic = await call('POST', '/payroll/components', {
    name: 'Basic',
    code: 'BASIC',
    kind: 'earning',
    displayOrder: 1,
  });
  await call('POST', '/payroll/components', {
    name: 'House rent allowance',
    code: 'HRA',
    kind: 'earning',
    calc: 'percent_of_component',
    percent: '40',
    baseComponentId: basic.id,
    displayOrder: 2,
  });
  const conveyance = await call('POST', '/payroll/components', {
    name: 'Conveyance',
    code: 'CONV',
    kind: 'earning',
    displayOrder: 3,
  });
  const basicPay = {
    'Kavya Iyer': '60000',
    'Arjun Menon': '55000',
    'Meena Kulkarni': '32000',
    'Vikram Reddy': '34000',
  };
  for (const [name, , designation] of people) {
    await call('POST', '/payroll/structures', {
      employeeId: emp[name].id,
      effectiveFrom: addDays(today, -400),
      lines: [
        {
          componentId: basic.id,
          amount: basicPay[name] ?? (designation === 'Staff Nurse' ? '21000' : '16000'),
        },
        { componentId: conveyance.id, amount: '1600' },
      ],
    });
  }
  await call('POST', '/payroll/policies', {
    name: 'Staff canteen',
    code: 'CANTEEN',
    kind: 'deduction',
    calc: 'fixed',
    amount: '300',
    effectiveFrom: addDays(today, -400),
  });
  await call('POST', '/payroll/policies', {
    name: 'Overtime pay',
    code: 'OT',
    kind: 'earning',
    calc: 'per_unit',
    unitMetric: 'overtime_hours',
    unitRate: 'hourly_rate',
    multiplier: '1.5',
    effectiveFrom: addDays(today, -400),
  });
  // Approved payroll for the history months, oldest first, then last month. Run for the branch, as
  // this hospital's payroll managers are limited to it and see only their branches' runs (M1b).
  for (const month of historyMonths) {
    const old = await call('POST', '/payroll/runs', { month, branchId });
    await call('POST', `/payroll/runs/${old.id}/calculate`);
    await call('POST', `/payroll/runs/${old.id}/approve`, { confirm: true });
  }
  const run = await call('POST', '/payroll/runs', { month: prev, branchId });
  await call('POST', `/payroll/runs/${run.id}/calculate`);
  await call('POST', `/payroll/runs/${run.id}/approve`, { confirm: true });

  // ---- leave requests (employees sign in with their code; Vikram approves one)
  const employeeSessions = new Map(); // one sign-in per mobile: codes have a 30 s cooldown
  const employeeToken = async (mobile) => {
    if (!employeeSessions.has(mobile)) employeeSessions.set(mobile, await signInEmployee(mobile));
    return employeeSessions.get(mobile);
  };
  const signInEmployee = async (mobile) => {
    const r = await call('POST', '/auth/employee/request-otp', { company: slug, mobile });
    const code = r.demoCode ?? memorySms.lastCodeFor(`+91${mobile}`);
    return (await call('POST', '/auth/employee/verify-otp', { company: slug, mobile, code }))
      .accessToken;
  };
  const asUser = async (t, fn) => {
    const saved = token;
    token = t;
    try {
      return await fn();
    } finally {
      token = saved;
    }
  };
  const types = (await call('GET', '/leave/types')).data;
  const cl = types.find((t) => t.code === 'CL');
  const sl = types.find((t) => t.code === 'SL');
  // Near the end of the year, upcoming leave falls in January, when casual leave has not accrued
  // yet. Like a real HR team, load next year's opening balances so those requests are possible.
  // Early in the year (January, February) casual leave has barely accrued either, so the same
  // carried-forward opening balance is loaded for the current year.
  const thisYear = Number(today.slice(0, 4));
  const openingYear =
    Number(addDays(today, 40).slice(0, 4)) > thisYear
      ? thisYear + 1
      : Number(today.slice(5, 7)) <= 2
        ? thisYear
        : null;
  if (openingYear) {
    for (const [name] of people) {
      for (const [type, days] of [
        [cl, 4],
        [sl, 2],
      ])
        await call('POST', '/leave/adjustments', {
          employeeId: emp[name].id,
          leaveTypeId: type.id,
          year: openingYear,
          days,
          kind: 'opening',
          reason: 'Opening balance carried forward (loaded in advance)',
        });
    }
  }
  const ravi = await employeeToken('9000000102');
  const leave = await asUser(ravi, () =>
    call('POST', '/me/leave/requests', {
      leaveTypeId: cl.id,
      startDate: workday(addDays(today, 7)),
      endDate: leaveEnd(
        workday(addDays(today, 7)),
        workday(addDays(workday(addDays(today, 7)), 1)),
      ),
      reason: 'Family function',
    }),
  );
  const sara = await employeeToken('9000000103');
  await asUser(sara, () =>
    call('POST', '/me/leave/requests', {
      leaveTypeId: sl.id,
      startDate: workday(addDays(today, 2)),
      endDate: workday(addDays(today, 2)),
      reason: 'Doctor appointment',
    }),
  );
  const vikram = (await call('POST', '/auth/login', { email: `manager2@${domain}`, password }))
    .accessToken;
  await asUser(vikram, () => call('POST', `/leave/requests/${leave.id}/approve`, {}));

  // ---- messages
  const hrToken = (await call('POST', '/auth/login', { email: `hr@${domain}`, password }))
    .accessToken;
  await asUser(hrToken, () =>
    call('POST', '/messages', {
      category: 'general',
      title: 'Health check-up camp on Saturday',
      body: 'Free health check-up for all staff this Saturday, 10 am to 1 pm, in the OPD.',
      audience: { type: 'all' },
    }),
  );
  await asUser(vikram, () =>
    call('POST', '/messages', {
      category: 'performance',
      title: 'Thank you for covering the evening shift',
      body: 'Great teamwork this week. Thank you, Ravi.',
      audience: { type: 'employees', employeeIds: [emp['Ravi Kumar'].id] },
    }),
  );

  // ---- everything else: today's queue, more appointments, tasks, claims, requests, payroll in
  // progress, privacy requests and more hospitals in the platform console (scripts/sample-seed-more.js)
  const summary = await seedMore({
    call,
    asUser,
    employeeToken,
    login: async (key) =>
      (await call('POST', '/auth/login', { email: `${key}@${domain}`, password })).accessToken,
    db,
    org,
    slug,
    domain,
    platformEmail,
    password,
    branchId,
    today,
    holiday,
    workday,
    prev,
    emp,
    staff,
    patients,
    doctors: { A: doctorA, B: doctorB, C: doctorC, D: doctorD },
    leaveTypes: { CL: cl, SL: sl },
    shift,
  });

  // ---- today's queue through the morning (demo only): the seed checks everyone in at the same
  // moment, so the front desk's arrivals-by-hour chart was a single bar and today's wait was zero.
  // Arrivals are spread from 08:30 (or three hours back) up to now, in token order per doctor;
  // calls, starts and completions follow, never in the future. Synthetic times only.
  await withTenant(db, org, async (trx) => {
    const rows = await trx('queue_entries')
      .where({ organization_id: org, queue_date: today })
      .whereNotNull('checked_in_at')
      .orderBy(['doctor_id', 'token_number'])
      .select('id', 'doctor_id', 'called_at', 'started_at', 'completed_at');
    if (!rows.length) return;
    const MIN = 60_000;
    const end = Date.now() - 5 * MIN;
    const dayStart = Date.parse(`${today}T00:05:00+05:30`);
    const start = Math.max(
      dayStart,
      Math.min(Date.parse(`${today}T08:30:00+05:30`), end - 180 * MIN),
    );
    const byDoctor = new Map();
    for (const r of rows) byDoctor.set(r.doctor_id, [...(byDoctor.get(r.doctor_id) ?? []), r]);
    const longest = Math.max(...[...byDoctor.values()].map((l) => l.length));
    const step = (end - start) / longest;
    let d = 0;
    for (const list of byDoctor.values()) {
      for (const [i, r] of list.entries()) {
        const at = (t) => new Date(Math.min(t, end));
        const arrive = start + i * step + ((d * 7) % 13) * MIN * Math.min(1, step / (15 * MIN));
        const called = arrive + (8 + ((i * 5 + d) % 14)) * MIN;
        const done = called + (6 + ((i + d * 3) % 8)) * MIN;
        await trx('queue_entries')
          .where({ organization_id: org, id: r.id })
          .update({
            token_issued_at: at(arrive),
            checked_in_at: at(arrive),
            called_at: r.called_at ? at(called) : null,
            started_at: r.started_at ? at(called) : null,
            completed_at: r.completed_at ? at(done) : null,
          });
      }
      d += 1;
    }
  });

  // The demo is complete: the nightly reset (src/demo/daily-reset.js) re-seeds when this is missing.
  await withSystem(db, (trx) =>
    trx('platform_audit_logs').insert({
      action: DEMO_SEED_COMPLETED,
      metadata: { slug, version: DEMO_SEED_VERSION },
    }),
  );

  const web = config.FRONTEND_URL.replace(/\/$/, '');
  const patientSite = config.PATIENT_SITE_URL.replace(/\/$/, '');
  console.log(`
Demo hospital created: Sunrise Hospital (hospital code: ${slug})
Every login below uses ${passwordFromEnv ? 'the DEMO_PASSWORD you set' : `this password (shown once):  ${password}`}

PLATFORM CONSOLE (your team)   ${web}/platform
  ${platformEmail}   ${platformEmail2}

STAFF (email + password)       ${web}/login
  Owners               owner@${domain}  owner2@${domain}
  Admins               admin@${domain}  admin2@${domain}
  Clinic managers      clinic@${domain}  clinic2@${domain}
  Receptionists        reception@${domain}  reception2@${domain}
  Doctors              doctor@${domain} (Dr. Kavya)  doctor2@${domain} (Dr. Arjun)
                       doctor3@${domain} (Dr. Meera)  doctor4@${domain} (Dr. Rahul)
  Nurses               nurse@${domain} (Nisha)  nurse2@${domain} (Pooja)
  HR managers          hr@${domain}  hr2@${domain}
  Payroll managers     payroll@${domain}  payroll2@${domain}
  Team leaders         teamlead@${domain} (Suresh: Rekha)  teamlead2@${domain} (Farhan: Anita)
  Finance              finance@${domain}  finance2@${domain}
  Pharmacists          pharmacy@${domain} (Deepa)  pharmacy2@${domain} (Rahim)
  Lab technicians      lab@${domain} (Joseph)  lab2@${domain} (Lakshmi)
  Department managers  manager@${domain} (Meena: Imran, Leela, Kiran, Farhan)
                       manager2@${domain} (Vikram: Ravi, Sara, Divya, Nisha, Pooja, Suresh)

EMPLOYEES (company code + mobile + code)   ${web}/employee-login   company code: ${slug}
  9000000102 Ravi · 9000000103 Sara · 9000000108 Divya · 9000000104 Imran · 9000000106 Leela · 9000000107 Kiran
  9000000113 Farhan · 9000000114 Anita · 9000000115 Suresh · 9000000116 Rekha

PATIENTS (mobile + code)       ${patientSite}   hospital code: ${slug}
  9000000201 Asha, her son Kabir, her mother Lata (awaiting hospital check)
  9000000202 Rohit and his wife Priya · 9000000203 Fatima · 9000000204 Gopal · 9000000205 Neha · 9000000206 Arun
  9000000208 Manoj, his wife Sunita and son Aarav · 9000000207 Zoya · 9000000210 Harish · 9000000211 Meenal · 9000000212 Tanvi

SIGN-IN CODES: locally printed in the API terminal; on the demo deployment (SMS_DEMO_CODES=true)
shown on screen for these demo numbers; otherwise sent by MSG91.
Everything here is fictional demo data.
`);
  console.log('SEED SUMMARY (records in the demo hospital; platform tables: all)');
  for (const [table, n] of Object.entries(summary.counts))
    console.log(`  ${table.padEnd(28)} ${String(n).padStart(6)}`);
  for (const w of summary.warnings) console.warn(`[seed] WARNING: section skipped: ${w}`);
  for (const b of summary.belowMinimum) console.warn(`[seed] WARNING: below demo minimum: ${b}`);
  if (summary.warnings.length || summary.belowMinimum.length) process.exitCode = 2;
} finally {
  server.close();
  await db.destroy();
}
