#!/usr/bin/env node
/**
 * Proves that every page of the sample hospital has something to show. Signs in as each role (with
 * DEMO_PASSWORD, employees with an on-screen code) and calls the same API the web page calls, then
 * checks a minimum number of records. Exits non-zero if any page would be empty.
 *
 *   npm run sample:check-pages --workspace apps/api -- --slug sunrise
 *
 * Read-only: it only signs in and reads (sign-ins create sessions, nothing else).
 */
import { parseArgs } from 'node:util';
import { loadConfig } from '../src/config/env.js';
import { createApp } from '../src/app.js';
import { createLogger } from '../src/core/logger.js';
import { createDb } from '../src/core/db.js';
import { createMemoryStore } from '../src/core/rate-limit.js';
import { createMemorySms } from '../src/integrations/sms/index.js';
import { createMemoryWhatsApp } from '../src/integrations/whatsapp/index.js';
import { localDate } from '../src/products/opr/modules/clinic/calc.js';

const { values } = parseArgs({ options: { slug: { type: 'string', default: 'sunrise' } } });
const slug = values.slug;
const domain = `${slug}.test`;
const password = process.env.DEMO_PASSWORD;
if (!password) {
  console.error('Set DEMO_PASSWORD (the password of the demo logins).');
  process.exit(1);
}

const config = loadConfig();
const db = createDb(config);
const sms = createMemorySms();
const app = createApp({
  config,
  logger: createLogger({ ...config, LOG_LEVEL: 'silent' }),
  db,
  sms,
  whatsapp: createMemoryWhatsApp(),
  rateLimitStore: createMemoryStore(),
  checks: {},
});
const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const BASE = `http://127.0.0.1:${server.address().port}/api/v1`;

async function call(token, method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-requested-with': 'healthos-web',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${res.status} ${data?.error?.code ?? ''}`);
  return data;
}
const staff = async (key) =>
  (await call(null, 'POST', '/auth/login', { email: `${key}@${domain}`, password })).accessToken;
// Employees who are also team leaders sign in with their staff email instead of the mobile.
const STAFF_LOGIN = { 9000000115: 'teamlead', 9000000113: 'teamlead2' };
const employee = async (mobile) => {
  if (STAFF_LOGIN[mobile]) return staff(STAFF_LOGIN[mobile]);
  const ask = () => call(null, 'POST', '/auth/employee/request-otp', { company: slug, mobile });
  // Right after seeding, the number may still be in its 30-second code cooldown: wait once.
  const r = await ask().catch(async (err) => {
    if (!err.message.startsWith('429')) throw err;
    await new Promise((done) => setTimeout(done, 31_000));
    return ask();
  });
  const code = r.demoCode ?? sms.lastCodeFor(`+91${mobile}`);
  return (await call(null, 'POST', '/auth/employee/verify-otp', { company: slug, mobile, code }))
    .accessToken;
};

/** Number of records in a list response, whatever its shape. */
function count(body) {
  if (Array.isArray(body)) return body.length;
  for (const k of [
    'data',
    'entries',
    'items',
    'rows',
    'employees',
    'doctors',
    'days',
    'requests',
  ]) {
    if (Array.isArray(body?.[k])) return body[k].length;
  }
  return body && Object.keys(body).length ? 1 : 0;
}

const today = localDate('Asia/Kolkata');
// The seed spreads today's arrivals from 00:05 up to shortly before it runs, so in the first 90
// minutes after midnight (India time) they can all fall in one hour.
const [hh, mm] = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
  .format(new Date())
  .split(':')
  .map(Number);
const justAfterMidnight = hh * 60 + mm < 90;
const month = today.slice(0, 7);
const [y, m] = month.split('-').map(Number);
const prevMonth = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
const from = new Date(Date.parse(`${today}T00:00:00Z`) - 14 * 86_400_000)
  .toISOString()
  .slice(0, 10);

const results = [];
/** `GET /me/profile` returns one record: the login's own employee (needs a name and a branch). */
const ownProfile = (body) => (body?.id && body.fullName && body.branch?.name ? 1 : 0);
async function page(role, token, label, path, min = 1, measure = count) {
  try {
    const n = measure(await call(token, 'GET', path));
    results.push({ role, label, n, min, ok: n >= min });
  } catch (err) {
    results.push({ role, label, n: 0, min, ok: false, error: err.message });
  }
}

try {
  // ---------------------------------------------------------------- platform console
  const platform = (
    await call(null, 'POST', '/platform/auth/login', { email: `platform@${domain}`, password })
  ).accessToken;
  await page('platform', platform, 'Hospitals', '/platform/organizations', 5);
  await page('platform', platform, 'Platform audit log', '/platform/audit', 5);

  // ---------------------------------------------------------------- reception and queue
  const reception = await staff('reception');
  const doctors = (await call(reception, 'GET', '/doctors')).data ?? [];
  await page('reception', reception, 'Doctors', '/doctors', 4);
  await page('reception', reception, 'Patients', '/patients?limit=100', 15);
  await page('reception', reception, 'Family members awaiting check', '/patients/links/pending');
  await page('reception', reception, 'Queue summary today', '/queue/summary');
  for (const d of doctors) {
    await page(
      'reception',
      reception,
      `Queue today: ${d.displayName}`,
      `/queue?doctorId=${d.id}&date=${today}`,
      2,
    );
  }
  await page(
    'reception',
    reception,
    'Appointments (2 weeks ahead)',
    `/appointments?from=${today}`,
    8,
  );

  // ---------------------------------------------------------------- doctor
  const doctor = await staff('doctor');
  const kavya = doctors.find((d) => d.displayName?.includes('Kavya'));
  if (kavya)
    await page('doctor', doctor, 'My queue', `/queue?doctorId=${kavya.id}&date=${today}`, 3);

  // ---------------------------------------------------------------- clinic manager
  const clinic = await staff('clinic');
  await page('clinic', clinic, 'Privacy requests', '/privacy/requests', 3);
  await page('clinic', clinic, 'Duplicate review', '/privacy/duplicates?status=open');
  await page('clinic', clinic, 'Privacy notices', '/privacy/notices');
  await page('clinic', clinic, 'Clinic analytics', `/analytics/clinic?from=${from}&to=${today}`);
  for (const d of doctors.slice(0, 2))
    await page('clinic', clinic, `Hours: ${d.displayName}`, `/doctors/${d.id}/schedule`);

  // ---------------------------------------------------------------- admissions & beds (HMS P2)
  const nurse = await staff('nurse');
  for (const [role, token] of [
    ['clinic', clinic],
    ['reception', reception],
    ['doctor', doctor],
    ['nurse', nurse],
  ]) {
    await page(role, token, 'Wards', '/ipd/wards', 4);
    await page(role, token, 'Bed board', '/ipd/beds', 24);
    await page(role, token, 'In hospital now', '/ipd/admissions?status=admitted', 8);
    await page(role, token, 'Discharged', '/ipd/admissions?status=discharged', 15);
  }
  await page('clinic', clinic, 'Beds under maintenance', '/ipd/beds?status=maintenance');

  // ---------------------------------------------------------------- billing & payments (HMS P3)
  for (const [role, token] of [
    ['clinic', clinic],
    ['reception', reception],
    ['doctor', doctor],
  ]) {
    await page(role, token, 'Tax rules', '/billing/tax-rules', 6);
    await page(role, token, 'All bills', '/billing/bills?status=all', 50);
    await page(role, token, 'Open bills', '/billing/bills?status=open', 10);
    await page(role, token, 'Paid bills', '/billing/bills?status=paid', 20);
  }
  await page('reception', reception, 'Part-paid bills', '/billing/bills?status=partially_paid');
  await page('reception', reception, 'Cancelled bills', '/billing/bills?status=cancelled');
  const billList = (
    await call(reception, 'GET', '/billing/bills?status=all').catch(() => ({ data: [] }))
  ).data;
  for (const b of billList.slice(0, 3)) {
    await page(
      'reception',
      reception,
      `Bill ${b.billNumber} lines`,
      `/billing/bills/${b.id}`,
      1,
      (x) => x?.lines?.length ?? 0,
    );
  }
  const billingOwner = await staff('owner');
  await page('owner', billingOwner, 'Tax rules (owner)', '/billing/tax-rules', 6);

  // ---------------------------------------------------------------- pharmacy (HMS P4)
  const pharmacy = await staff('pharmacy');
  const pharmacy2 = await staff('pharmacy2');
  const alerts = (x) => (x ? x.lowStock.length + x.expiring.length + x.expired.length : 0);
  for (const [role, token] of [
    ['pharmacy', pharmacy],
    ['pharmacy2', pharmacy2],
    ['clinic', clinic],
    ['doctor', doctor],
    ['nurse', nurse],
  ]) {
    await page(role, token, 'Medicines', '/pharmacy/items', 40);
    await page(role, token, 'Low stock medicines', '/pharmacy/items?status=low', 3);
    await page(role, token, 'Expiring medicines', '/pharmacy/items?status=expiring', 3);
    await page(role, token, 'Pharmacy alerts', '/pharmacy/alerts', 7, alerts);
    await page(role, token, 'Recent dispenses', '/pharmacy/dispenses', 40);
  }
  await page('pharmacy', pharmacy, 'Patient search', '/patients?q=Rao', 2);
  const medicines = (await call(pharmacy, 'GET', '/pharmacy/items').catch(() => ({ data: [] })))
    .data;
  for (const m of medicines.slice(0, 3)) {
    await page(
      'pharmacy',
      pharmacy,
      `${m.name} batches`,
      `/pharmacy/items/${m.id}`,
      1,
      (x) => x?.batches?.length ?? 0,
    );
    await page('pharmacy', pharmacy, `${m.name} ledger`, `/pharmacy/items/${m.id}/movements`, 1);
  }

  // ---------------------------------------------------------------- lab and radiology (HMS P5)
  const lab = await staff('lab');
  const lab2 = await staff('lab2');
  for (const [role, token] of [
    ['lab', lab],
    ['lab2', lab2],
    ['clinic', clinic],
    ['doctor', doctor],
    ['nurse', nurse],
  ]) {
    await page(role, token, 'Lab tests', '/lab/tests', 20);
    await page(role, token, 'Lab worklist', '/lab/orders', 8);
    await page(role, token, 'Released lab results', '/lab/orders?status=released', 40);
    await page(role, token, 'All lab orders', '/lab/orders?status=all', 60);
  }
  // The front desk follows the status of every order but never sees result values.
  await page(
    'reception',
    reception,
    'Lab orders (status only)',
    '/lab/orders?status=all',
    15,
    (x) =>
      (x?.data ?? []).filter((o) => o.result === undefined && o.abnormalCount === undefined).length,
  );
  await page('lab', lab, 'Patient search', '/patients?q=Rao', 2);
  const released = (
    await call(lab, 'GET', '/lab/orders?status=released&kind=lab').catch(() => ({ data: [] }))
  ).data;
  for (const o of released.slice(0, 3)) {
    await page(
      'lab',
      lab,
      `${o.test.name} result (${o.patient.fullName})`,
      `/lab/orders/${o.id}`,
      1,
      (x) => x?.result?.values?.length ?? 0,
    );
  }
  await page(
    'lab',
    lab,
    'Abnormal results flagged',
    '/lab/orders?status=all',
    4,
    (x) => (x?.data ?? []).filter((o) => o.abnormalCount > 0).length,
  );

  // ---------------------------------------------------------------- nursing station (HMS P6)
  const nurse2 = await staff('nurse2');
  for (const [role, token] of [
    ['nurse', nurse],
    ['nurse2', nurse2],
    ['clinic', clinic],
    ['doctor', doctor],
  ]) {
    await page(role, token, 'Ward patients', '/nursing/patients', 8);
    await page(
      role,
      token,
      'Alert ranges (sample)',
      '/nursing/ranges',
      8,
      (x) => (x?.data ?? []).filter((r) => r.note && (r.low !== null || r.high !== null)).length,
    );
  }
  await page(
    'nurse',
    nurse,
    'Ward patients with readings',
    '/nursing/patients',
    4,
    (x) => (x?.data ?? []).filter((r) => r.latest).length,
  );
  const wardNow = (await call(nurse, 'GET', '/nursing/patients').catch(() => ({ data: [] }))).data;
  for (const r of wardNow) {
    await page(
      'nurse',
      nurse,
      `${r.admission.patient.fullName} chart`,
      `/nursing/admissions/${r.admission.id}/observations`,
      1,
    );
  }
  const harish = wardNow.find((r) => r.admission.patient.fullName === 'Harish Bhat');
  if (harish) {
    await page(
      'nurse',
      nurse,
      'Readings outside range (Harish)',
      `/nursing/admissions/${harish.admission.id}/observations`,
      5,
      (x) => (x?.data ?? []).filter((o) => o.alerts > 0).length,
    );
  }
  const gopal = wardNow.find((r) => r.admission.patient.fullName === 'Gopal Krishnan');
  if (gopal) {
    await page(
      'nurse',
      nurse,
      'Corrected reading (Gopal)',
      `/nursing/admissions/${gopal.admission.id}/observations`,
      1,
      (x) => (x?.data ?? []).filter((o) => o.correctsId).length,
    );
  }

  // ---------------------------------------------------------------- consultations (HMS P7)
  const doctor2 = await staff('doctor2');
  for (const [role, token] of [
    ['doctor', doctor],
    ['doctor2', doctor2],
  ]) {
    await page(role, token, 'Consultations worklist', '/clinical/worklist', 1, (x) =>
      x?.doctor ? (x.queue?.length ?? 0) + (x.inpatients?.length ?? 0) : 0,
    );
    await page(role, token, 'My notes', '/clinical/notes?mine=true', 2);
    await page(role, token, 'My drafts', '/clinical/notes?mine=true&status=draft', 1);
  }
  // Dr. Meera and Dr. Rahul write ward rounds and outpatient notes in the six-week history.
  for (const role of ['doctor3', 'doctor4']) {
    const token = await staff(role);
    await page(role, token, 'My notes', '/clinical/notes?mine=true', 3);
  }
  for (const [role, token] of [
    ['doctor', doctor],
    ['clinic', clinic],
    ['nurse', nurse],
    ['owner', billingOwner],
  ]) {
    await page(role, token, 'Signed notes', '/clinical/notes?status=signed', 30);
  }
  const signedNotes =
    (await call(doctor, 'GET', '/clinical/notes?status=signed').catch(() => ({ data: [] }))).data ??
    [];
  for (const n of signedNotes) {
    await page(
      'nurse',
      nurse,
      `Note of ${n.patient.fullName}`,
      `/clinical/notes/${n.id}`,
      1,
      (x) => (x?.status === 'signed' ? 1 : 0),
    );
  }
  let withAddenda = 0;
  for (const n of signedNotes) {
    const full = await call(doctor, 'GET', `/clinical/notes/${n.id}`).catch(() => null);
    if (full?.addenda?.length) withAddenda += 1;
  }
  results.push({
    role: 'doctor',
    label: 'Signed note with an addendum',
    n: withAddenda,
    min: 1,
    ok: withAddenda >= 1,
  });
  await page('pharmacy', pharmacy, 'Prescriptions to dispense', '/clinical/prescriptions', 2);
  await page(
    'pharmacy',
    pharmacy,
    'Prescription lines dispensed',
    '/clinical/prescriptions?status=all',
    1,
    (x) => (x?.data ?? []).flatMap((rx) => rx.items).filter((i) => !i.pending).length,
  );
  const harishId = signedNotes.find((n) => n.patient.fullName === 'Harish Bhat')?.patient.id;
  if (harishId) {
    await page(
      'doctor',
      doctor,
      'Patient history (Harish)',
      `/clinical/patients/${harishId}/timeline`,
      4,
      (x) => Object.values(x?.sections ?? {}).filter((v) => v.length > 0).length,
    );
    await page(
      'reception',
      reception,
      'Patient history without notes',
      `/clinical/patients/${harishId}/timeline`,
      1,
      (x) => (x?.sections && !x.sections.notes && !x.sections.prescriptions ? 1 : 0),
    );
  }
  // Refusals: the front desk and the lab never read consultation notes.
  for (const [role, token] of [
    ['reception', reception],
    ['lab', lab],
  ]) {
    try {
      await call(token, 'GET', '/clinical/notes');
      results.push({ role, label: 'Notes refused', n: 1, min: 0, ok: false, error: 'not refused' });
    } catch {
      results.push({ role, label: 'Notes refused', n: 0, min: 0, ok: true });
    }
  }

  // ---------------------------------------------------------------- hospital intelligence (HMS P8)
  // Only figures that do not depend on the time of day of the seed (today's figures can be 0).
  const sum = (o) => Object.values(o ?? {}).reduce((a, b) => a + b, 0);
  const positive = (paise) => (paise && BigInt(paise) > 0n ? 1 : 0);
  for (const [role, token] of [
    ['owner', billingOwner],
    ['clinic', clinic],
  ]) {
    const intel = '/analytics/intelligence';
    await page(role, token, 'Intelligence sections', intel, 6, (x) => x?.sections?.length ?? 0);
    await page(role, token, 'Intelligence: beds', intel, 24, (x) => x?.ipd?.beds.total ?? 0);
    await page(role, token, 'Intelligence: occupied beds', intel, 1, (x) => x?.ipd?.beds.occupied);
    // Six weeks of history: admissions and discharges in the period, a real lab turnaround (results
    // released hours after ordering) and money collected this month.
    await page(role, token, 'Intelligence: admissions in period', intel, 10, (x) =>
      Number(x?.ipd?.admissionsInPeriod ?? 0),
    );
    await page(role, token, 'Intelligence: discharges in period', intel, 10, (x) =>
      Number(x?.ipd?.dischargesInPeriod ?? 0),
    );
    await page(role, token, 'Intelligence: lab turnaround above 0 h', intel, 1, (x) =>
      Number(x?.diagnostics?.medianTurnaroundHours ?? 0) > 0 ? 1 : 0,
    );
    await page(role, token, 'Intelligence: collected in period', intel, 1, (x) =>
      positive(x?.billing?.period.collectedPaise),
    );
    await page(role, token, 'Intelligence: lab orders', intel, 5, (x) =>
      sum(x?.diagnostics?.byStatus),
    );
    await page(role, token, 'Intelligence: billed in period', intel, 1, (x) =>
      positive(x?.billing?.period.billedPaise),
    );
    await page(
      role,
      token,
      'Intelligence: billing categories',
      intel,
      3,
      (x) => (x?.billing?.byCategory ?? []).length,
    );
    await page(role, token, 'Intelligence: low stock', intel, 1, (x) => x?.pharmacy?.lowStockItems);
    await page(
      role,
      token,
      'Intelligence: expiring batches',
      intel,
      1,
      (x) => x?.pharmacy?.batchesExpiringSoon,
    );
    await page(role, token, 'Intelligence: nursing figures', intel, 1, (x) => (x?.nursing ? 1 : 0));
    await page(
      role,
      token,
      'Intelligence: signed notes',
      intel,
      1,
      (x) => x?.clinical?.signedInPeriod,
    );
  }
  const ownBranches = (await call(clinic, 'GET', '/branches').catch(() => ({ data: [] }))).data;
  for (const b of ownBranches ?? []) {
    await page(
      'clinic',
      clinic,
      `Intelligence: ${b.name}`,
      `/analytics/intelligence?branchId=${b.id}`,
      1,
      (x) => (x?.branch?.id === b.id ? x.ipd.beds.total : 0),
    );
  }
  // Refusals: the dashboard is for owners, admins and clinic managers only.
  for (const [role, token] of [
    ['reception', reception],
    ['nurse', nurse],
    ['pharmacy', pharmacy],
    ['lab', lab],
  ]) {
    try {
      await call(token, 'GET', '/analytics/intelligence');
      results.push({
        role,
        label: 'Intelligence refused',
        n: 1,
        min: 0,
        ok: false,
        error: 'not refused',
      });
    } catch {
      results.push({ role, label: 'Intelligence refused', n: 0, min: 0, ok: true });
    }
  }

  // ---------------------------------------------------------------- HR
  const hr = await staff('hr');
  await page('hr', hr, 'Employees', '/hr/employees?status=all&limit=200', 15);
  for (const status of ['pending', 'approved', 'rejected'])
    await page('hr', hr, `Leave: ${status}`, `/leave/requests?status=${status}`);
  await page('hr', hr, 'Leave balances', '/leave/balances');
  await page('hr', hr, 'Leave calendar', `/leave/calendar?month=${month}`);
  for (const status of ['pending', 'approved', 'rejected'])
    await page(
      'hr',
      hr,
      `Attendance corrections: ${status}`,
      `/attendance/regularizations?status=${status}`,
    );
  await page('hr', hr, 'Attendance today', `/attendance/dashboard?date=${today}`);
  for (const type of ['salary_advance', 'loan', 'insurance', 'other'])
    await page('hr', hr, `Claims: ${type}`, `/hr/claims?claimType=${type}`);
  for (const status of ['pending', 'approved', 'rejected'])
    await page('hr', hr, `Claims: ${status}`, `/hr/claims?status=${status}`);

  for (const status of ['pending', 'approved', 'rejected']) {
    await page(
      'hr',
      hr,
      `Profile requests: ${status}`,
      `/hr/profile-requests?status=${status}&limit=200`,
    );
    await page('hr', hr, `Shift requests: ${status}`, `/shift-requests?status=${status}&limit=200`);
  }
  await page('hr', hr, 'Tasks', '/tasks', 8);
  await page('hr', hr, 'Shifts', '/shifts', 3);
  await page('hr', hr, 'Holidays', `/holidays?year=${today.slice(0, 4)}`);
  await page('hr', hr, 'Messages sent', '/messages/sent', 3);
  await page('hr', hr, 'Workforce analytics', `/analytics/workforce?month=${prevMonth}`);

  // ---------------------------------------------------------------- payroll
  const payroll = await staff('payroll');
  await page('payroll', payroll, 'Payroll runs', '/payroll/runs', 2);
  await page('payroll', payroll, 'Salary structures', '/payroll/structures', 15);
  await page('payroll', payroll, 'Salary components', '/payroll/components', 3);
  await page('payroll', payroll, 'Payroll policies', '/payroll/policies', 2);

  // ---------------------------------------------------------------- finance
  const finance = await staff('finance');
  await page('finance', finance, 'Payouts to make', '/hr/claims/payouts?status=open');
  await page('finance', finance, 'Payouts paid', '/hr/claims/payouts?status=paid', 2);

  // ---------------------------------------------------------------- team leader
  const lead = await staff('teamlead');
  await page('team leader', lead, 'Team leave', '/leave/requests?status=all');
  await page('team leader', lead, 'Team attendance', `/attendance/team?month=${month}`);
  await page('team leader', lead, 'Team corrections', '/attendance/regularizations?status=all');
  await page('team leader', lead, 'Team tasks', '/tasks');

  // ---------------------------------------------------------------- department manager
  const manager = await staff('manager2');
  await page('manager', manager, 'My team attendance', `/attendance/team?month=${month}`);
  await page('manager', manager, 'Team leave to approve', '/leave/requests?status=pending');
  await page(
    'manager',
    manager,
    'Team corrections to approve',
    '/attendance/regularizations?status=pending',
  );
  await page('manager', manager, 'Team shift requests', '/shift-requests?status=pending&limit=200');

  // ---------------------------------------------------------------- owner
  // The second owner and the admins (every role has two logins).
  await page('owner2', await staff('owner2'), 'Owner dashboard', `/analytics/owner?month=${month}`);
  await page('admin2', await staff('admin2'), 'Users', '/users', 18);
  const owner = await staff('owner');
  await page('owner', owner, 'Owner dashboard', `/analytics/owner?month=${month}`);
  await page('owner', owner, 'Audit log', '/audit-logs', 10);
  await page('owner', owner, 'Users', '/users', 18);

  // ---------------------------------------------------------------- role analytics dashboards
  // Each dashboard's main chart needs several periods with data, or it looks flat in the demo.
  const active = (pick, test) => (b) => (pick(b) ?? []).filter(test).length;
  const role = (view, range) => `/analytics/role/${view}${range ? `?range=${range}` : ''}`;
  const seenDays = active(
    (b) => b.queue?.series,
    (s) => s.seen > 0,
  );
  await page(
    'clinic',
    clinic,
    'Analytics: patients seen (14 days)',
    role('clinic', '14d'),
    7,
    seenDays,
  );
  await page(
    'clinic',
    clinic,
    'Analytics: patients seen (6 months)',
    role('clinic', '6m'),
    2,
    seenDays,
  );
  await page(
    'clinic',
    clinic,
    'Analytics: collections (14 days)',
    role('clinic', '14d'),
    5,
    active(
      (b) => b.billing?.series,
      (s) => s.payments > 0,
    ),
  );
  await page(
    'clinic',
    clinic,
    'Analytics: lab turnaround (14 days)',
    role('clinic', '14d'),
    5,
    active(
      (b) => b.lab?.series,
      (s) => s.released > 0,
    ),
  );
  await page(
    'clinic',
    clinic,
    'Analytics: doctor utilisation',
    role('clinic', '14d'),
    3,
    active(
      (b) => b.queue?.doctors,
      (d) => d.seen > 0,
    ),
  );
  await page(
    'doctor',
    doctor,
    'Analytics: my patients (14 days)',
    role('doctor', '14d'),
    5,
    seenDays,
  );
  await page(
    'doctor',
    doctor,
    'Analytics: my signed notes',
    role('doctor', '14d'),
    1,
    (b) => b.notes?.signed ?? 0,
  );
  await page(
    'doctor',
    doctor,
    "Analytics: today's queue",
    role('doctor', 'today'),
    2,
    (b) => b.today?.total ?? 0,
  );
  await page(
    'reception',
    reception,
    'Analytics: arrivals today',
    role('reception', 'today'),
    // Arrivals in two different hours, except just after midnight: the seed never dates an
    // arrival in the future, so today has had only one hour so far.
    justAfterMidnight ? 1 : 2,
    active(
      (b) => b.today?.arrivalsByHour,
      (h) => h.arrivals > 0,
    ),
  );
  await page(
    'reception',
    reception,
    'Analytics: payment methods today',
    role('reception', 'today'),
    2,
    active(
      (b) => b.collectionsToday?.byMethod,
      (m) => m.payments > 0,
    ),
  );
  await page(
    'nurse',
    nurse,
    'Analytics: ward readings (14 days)',
    role('nursing', '14d'),
    7,
    active(
      (b) => b.series,
      (s) => s.readings > 0,
    ),
  );
  await page(
    'nurse',
    nurse,
    'Analytics: admissions (14 days)',
    role('nursing', '14d'),
    3,
    active(
      (b) => b.series,
      (s) => s.admissions + s.discharges > 0,
    ),
  );
  await page(
    'pharmacy',
    pharmacy,
    'Analytics: dispenses (14 days)',
    role('pharmacy', '14d'),
    5,
    active(
      (b) => b.series,
      (s) => s.dispenses > 0,
    ),
  );
  await page(
    'pharmacy',
    pharmacy,
    'Analytics: top medicines',
    role('pharmacy', '14d'),
    5,
    (b) => b.topMedicines?.length ?? 0,
  );
  await page(
    'pharmacy',
    pharmacy,
    'Analytics: stock value by form',
    role('pharmacy', '14d'),
    3,
    (b) => b.stockValue?.byForm?.length ?? 0,
  );
  await page(
    'pharmacy',
    pharmacy,
    'Analytics: low stock and expiry',
    role('pharmacy', '14d'),
    2,
    (b) => (b.lowStock?.length ? 1 : 0) + (b.expiring?.length ? 1 : 0),
  );
  await page(
    'lab',
    lab,
    'Analytics: lab orders (14 days)',
    role('lab', '14d'),
    5,
    active(
      (b) => b.series,
      (s) => s.ordered > 0,
    ),
  );
  await page(
    'lab',
    lab,
    'Analytics: workload per test',
    role('lab', '14d'),
    5,
    (b) => b.byTest?.length ?? 0,
  );
  await page(
    'hr',
    hr,
    'Analytics: attendance (6 months)',
    role('hr'),
    5,
    active(
      (b) => b.months,
      (m) => m.worked > 0,
    ),
  );
  await page(
    'hr',
    hr,
    'Analytics: leave by type',
    role('hr'),
    1,
    (b) => b.leaveByType?.length ?? 0,
  );
  await page(
    'owner',
    owner,
    'Owner board: payroll (6 months)',
    role('hr'),
    4,
    active(
      (b) => b.payroll,
      (p) => p.netPaise !== '0' || p.awaitingApprovalNetPaise !== '0',
    ),
  );
  await page('owner', owner, 'Owner board: patients seen', role('clinic', '14d'), 7, seenDays);
  await page(
    'Nisha',
    nurse,
    'My analytics: attendance (6 months)',
    '/me/analytics',
    4,
    active(
      (b) => b.months,
      (m) => m.worked > 0,
    ),
  );
  await page(
    'Nisha',
    nurse,
    'My analytics: payslips',
    '/me/analytics',
    3,
    (b) => b.payslips?.length ?? 0,
  );

  // ---------------------------------------------------------------- employees (mobile sign-in)
  for (const [name, mobile] of [
    ['Ravi', '9000000102'],
    ['Sara', '9000000103'],
    ['Divya', '9000000108'],
    ['Imran', '9000000104'],
    ['Leela', '9000000106'],
    ['Kiran', '9000000107'],
    ['Farhan', '9000000113'],
    ['Anita', '9000000114'],
    ['Suresh', '9000000115'],
    ['Rekha', '9000000116'],
  ]) {
    const t = await employee(mobile);
    await page(name, t, 'My leave', '/me/leave/requests', 3);
    await page(name, t, 'My leave balances', '/me/leave/balances');
    await page(name, t, 'My attendance', `/me/attendance?month=${prevMonth}`);
    await page(name, t, 'My corrections', '/me/attendance/regularizations');
    await page(name, t, 'My claims and advances', '/me/claims', 2);
    await page(name, t, 'My tasks', '/me/tasks');
    await page(name, t, 'My payslips', '/me/payslips');
    await page(name, t, 'My messages', '/me/messages');
    await page(name, t, 'My shift requests', '/me/shift-requests');
    await page(name, t, 'My profile requests', '/me/profile-requests');
    await page(name, t, 'My profile', '/me/profile', 1, ownProfile);
  }
  // Employees with a staff login (managers, doctors, nurses) have their own leave and advances too.
  for (const [name, key] of [
    ['Meena', 'manager'],
    ['Vikram', 'manager2'],
    ['Kavya', 'doctor'],
    ['Arjun', 'doctor2'],
    ['Nisha', 'nurse'],
    ['Pooja', 'nurse2'],
  ]) {
    const t = await staff(key);
    await page(name, t, 'My leave', '/me/leave/requests', 3);
    await page(name, t, 'My claims and advances', '/me/claims', 2);
    await page(name, t, 'My profile', '/me/profile', 1, ownProfile);
  }
} finally {
  server.close();
  await db.destroy();
}

const width = Math.max(...results.map((r) => `${r.role} · ${r.label}`.length));
for (const r of results) {
  const name = `${r.role} · ${r.label}`.padEnd(width);
  console.log(
    `${r.ok ? 'ok  ' : 'EMPTY'} ${name} ${String(r.n).padStart(4)} (min ${r.min})${r.error ? `  ${r.error}` : ''}`,
  );
}
const empty = results.filter((r) => !r.ok);
console.log(`\n${results.length - empty.length}/${results.length} pages have enough data`);
if (empty.length) process.exitCode = 1;
