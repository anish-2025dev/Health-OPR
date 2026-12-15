import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';
import { addDays, localParts } from '../../src/core/time.js';

// Role analytics dashboards. A small, fictional dataset is written straight into the tables (past
// timestamps cannot be produced through the API); the figures are then checked exactly: per
// branch, per doctor (a doctor sees only their own numbers), never across organizations.
const { app, db, rateLimitStore } = setupTestApp();
// Many sign-ins in one file: the login rate limit is not what is tested here.
beforeEach(() => rateLimitStore.reset());

const api = (token) => ({
  get: (url) => request(app).get(`/api/v1${url}`).set(bearer(token)),
});
const tokenOf = async (user) => (await login(app, user.email)).token;
const as = async (orgId, roles, label) =>
  api(await tokenOf(await addUser(db, orgId, roles, label)));

const MIN = 60_000;
const ago = (minutes) => new Date(Date.now() - minutes * MIN);
const today = localParts(new Date(), 'Asia/Kolkata').date;
const daysAgo = (n) => addDays(today, -n);
// "Today" events counted by their time (queue arrivals, payments, dispenses) stay on today's date
// in India even when the suite runs just after midnight: their clock is never before 01:00 IST.
// The analytics compare dates only, so a time a little ahead of the database's now() is fine.
const todayAgo = (minutes) =>
  new Date(Math.max(Date.now(), Date.parse(`${today}T01:00:00+05:30`)) - minutes * MIN);
const uid = () => randomUUID().slice(0, 8).toUpperCase();
const key = () => `role-${randomUUID()}`;

let A;
let B;
let north;
let doctorUserA1;
let doctorUserA2;
let selfA;

/**
 * One branch of an organization. Expected figures (14 days):
 * - doctor 1: today 2 seen (10 min each), 1 waiting, 1 no-show; 3 days ago 1 seen -> 3 seen, 1
 *   no-show; 1 signed note, 1 draft; lab orders placed: 1 ordered (urgent), 1 released;
 * - doctor 2: today 1 seen, 1 cancelled;
 * - payments today: cash 200.00, UPI 50.50; 3 days ago card 100.00;
 * - lab: released 2 days ago after 2 h and 4 h (median 3 h), 1 urgent order open;
 * - pharmacy: tablet 5 on hand (cost 2.00, below reorder 10), syrup 50 (cost 10.00, expires in
 *   30 days); dispensed 3 x 1.50 today and 1 x 20.00 two days ago;
 * - nursing: 1 inpatient admitted today; 3 current readings (1 corrected away), 1 out of range;
 * - HR: 2 working employees, 1 checked in late today, 1 on approved leave today.
 */
async function seedBranch(x, org, branchId, users) {
  const base = { organization_id: org, branch_id: branchId };
  const patients = await x('patients')
    .insert(
      Array.from({ length: 4 }, (_, i) => ({
        organization_id: org,
        patient_number: `RA-${uid()}`,
        full_name: `Analytics Patient ${i + 1}`,
        registration_source: 'reception',
      })),
    )
    .returning('*');
  const [p1, p2, p3, p4] = patients;

  // --------------------------------------------------------------------------------- queue
  const doctor = async (userId, name) =>
    (
      await x('doctors')
        .insert({ ...base, user_id: userId, display_name: name })
        .returning('*')
    )[0];
  const d1 = await doctor(users.doctor1, `Dr. One ${uid()}`);
  const d2 = users.doctor2 ? await doctor(users.doctor2, `Dr. Two ${uid()}`) : null;
  let token = 0;
  const entry = (doctorId, patient, date, status, extra = {}) =>
    x('queue_entries').insert({
      ...base,
      doctor_id: doctorId,
      patient_id: patient.id,
      queue_date: date,
      token_number: ++token,
      kind: 'walk_in',
      status,
      tracking_code: `RA${uid()}${token}`,
      ...extra,
    });
  const seen = (startedMinutesAgo) => ({
    checked_in_at: todayAgo(startedMinutesAgo + 15),
    called_at: todayAgo(startedMinutesAgo + 5),
    started_at: todayAgo(startedMinutesAgo),
    completed_at: todayAgo(startedMinutesAgo - 10),
  });
  await entry(d1.id, p1, today, 'completed', seen(30));
  await entry(d1.id, p2, today, 'completed', seen(15));
  await entry(d1.id, p3, today, 'waiting', { checked_in_at: todayAgo(3) });
  await entry(d1.id, p4, today, 'no_show');
  await entry(d1.id, p1, daysAgo(3), 'completed', {
    checked_in_at: new Date(Date.now() - 3 * 86_400_000 - 20 * MIN),
    started_at: new Date(Date.now() - 3 * 86_400_000 - 10 * MIN),
    completed_at: new Date(Date.now() - 3 * 86_400_000),
  });
  if (d2) {
    await entry(d2.id, p2, today, 'completed', seen(40));
    await entry(d2.id, p3, today, 'cancelled');
  }

  // ------------------------------------------------------------------------------- billing
  const [rule] = await x('tax_rules')
    .insert({
      organization_id: org,
      category: 'other',
      rate_percent: '0',
      effective_from: '2020-01-01',
      source_reference: 'Test rule for automated tests',
      approval_status: 'approved',
      approved_at: ago(1),
    })
    .returning('*');
  const [bill] = await x('patient_bills')
    .insert({ ...base, patient_id: p1.id, bill_number: `RA-${uid()}` })
    .returning('*');
  const [line] = await x('bill_line_items')
    .insert({
      organization_id: org,
      bill_id: bill.id,
      category: 'other',
      description: 'Test line',
      service_date: today,
      quantity: '1',
      unit_price: '350.50',
      taxable_amount: '350.50',
      tax_rule_id: rule.id,
      tax_rate_percent: '0',
      tax_amount: '0.00',
      line_total: '350.50',
    })
    .returning('*');
  await x('patient_bills')
    .where({ id: bill.id })
    .update({
      status: 'paid',
      subtotal_amount: '350.50',
      total_amount: '350.50',
      paid_amount: '350.50',
      finalized_at: ago(3 * 1440 + 5),
    });
  const pay = (amount, method, at) =>
    x('bill_payments').insert({
      ...base,
      bill_id: bill.id,
      amount,
      method,
      idempotency_key: key(),
      received_by_user_id: users.staff,
      received_at: at,
    });
  await pay('200.00', 'cash', todayAgo(1));
  await pay('50.50', 'upi', todayAgo(2));
  await pay('100.00', 'card', ago(3 * 1440));

  // --------------------------------------------------------------------------- diagnostics
  const [test] = await x('diagnostic_tests')
    .insert({
      organization_id: org,
      code: `T${uid()}`,
      name: 'Test panel',
      kind: 'lab',
      price: '1',
    })
    .returning('*');
  const order = (row) =>
    x('diagnostic_orders').insert({
      ...base,
      patient_id: p1.id,
      test_id: test.id,
      kind: 'lab',
      price: '1',
      ordered_by_user_id: users.staff,
      idempotency_key: key(),
      bill_id: bill.id,
      bill_line_item_id: line.id,
      ...row,
    });
  await order({ ordered_at: ago(2), priority: 'urgent', ordered_by_user_id: users.doctor1 });
  const released = (orderedBy, hours) =>
    order({
      ordered_by_user_id: orderedBy,
      ordered_at: new Date(Date.now() - 2 * 86_400_000 - hours * 60 * MIN),
      status: 'released',
      resulted_at: new Date(Date.now() - 2 * 86_400_000),
      released_at: new Date(Date.now() - 2 * 86_400_000),
      released_by_user_id: users.staff,
    });
  await released(users.doctor1, 2);
  await released(users.staff, 4);

  // ------------------------------------------------------------------------------ pharmacy
  const item = async (name, form) =>
    (
      await x('inventory_items')
        .insert({ ...base, name, form, reorder_level: 10, sale_price: '1.00' })
        .returning('*')
    )[0];
  const tablet = await item(`Sample tablet ${uid()}`, 'tablet');
  const syrup = await item(`Sample syrup ${uid()}`, 'syrup');
  const batch = (it, days, qty, cost) =>
    x('inventory_batches').insert({
      ...base,
      item_id: it.id,
      batch_no: `BN-${uid()}`,
      expiry_date: addDays(today, days),
      qty_received: qty,
      qty_on_hand: qty,
      purchase_cost: cost,
    });
  await batch(tablet, 100, 5, '2.00');
  await batch(syrup, 30, 50, '10.00');
  const dispense = (it, quantity, unitPrice, at) =>
    x('pharmacy_dispenses').insert({
      ...base,
      item_id: it.id,
      patient_id: p1.id,
      quantity,
      unit_price: unitPrice,
      bill_id: bill.id,
      bill_line_item_id: line.id,
      idempotency_key: key(),
      dispensed_by_user_id: users.staff,
      dispensed_at: at,
    });
  await dispense(tablet, 3, '1.50', todayAgo(1));
  await dispense(syrup, 1, '20.00', ago(2 * 1440));

  // ------------------------------------------------------------------------------- nursing
  const [ward] = await x('wards')
    .insert({ ...base, name: `Ward ${uid()}`, ward_type: 'general' })
    .returning('*');
  const [bed] = await x('beds')
    .insert({ ...base, ward_id: ward.id, bed_code: 'B1', status: 'occupied' })
    .returning('*');
  const [enc] = await x('encounters')
    .insert({ ...base, patient_id: p2.id, visit_type: 'ipd', status: 'admitted' })
    .returning('*');
  const [adm] = await x('ipd_admissions')
    .insert({ ...base, patient_id: p2.id, encounter_id: enc.id, bed_id: bed.id })
    .returning('*');
  const observe = async (vitals, extra = {}) =>
    (
      await x('nursing_observations')
        .insert({
          ...base,
          admission_id: adm.id,
          patient_id: p2.id,
          recorded_at: ago(1),
          recorded_by_user_id: users.staff,
          idempotency_key: key(),
          ...vitals,
          ...extra,
        })
        .returning('*')
    )[0];
  await observe({ pulse_bpm: 120 });
  await observe({ pulse_bpm: 80 });
  const wrong = await observe({ pulse_bpm: 130 });
  await observe({ pulse_bpm: 90 }, { corrects_id: wrong.id, correction_reason: 'Typo' });

  // ------------------------------------------------------------------------------ clinical
  const [noteEnc] = await x('encounters')
    .insert({ ...base, patient_id: p1.id, visit_type: 'opd', status: 'open' })
    .returning('*');
  const note = (status, signedAt) =>
    x('clinical_notes').insert({
      ...base,
      patient_id: p1.id,
      encounter_id: noteEnc.id,
      doctor_id: d1.id,
      author_user_id: users.doctor1,
      status,
      chief_complaint: 'Fictional complaint',
      signed_at: signedAt,
      signed_by_user_id: signedAt ? users.doctor1 : null,
    });
  await note('signed', ago(5));
  await note('draft', null);

  // ------------------------------------------------------------------------------------ HR
  const employee = async (n) =>
    (
      await x('employees')
        .insert({
          ...base,
          employee_number: `RA${uid()}`,
          full_name: `Analytics Employee ${n}`,
          mobile_e164: `+9196${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
          joining_date: '2025-01-01',
          user_id: n === 1 ? users.self : null,
        })
        .returning('*')
    )[0];
  const e1 = await employee(1);
  const e2 = await employee(2);
  await x('attendance_days').insert({
    ...base,
    employee_id: e1.id,
    work_date: today,
    first_in: ago(60),
    is_late: true,
    late_minutes: 12,
    status: 'checked_in',
  });
  await x('attendance_days').insert({
    ...base,
    employee_id: e1.id,
    work_date: daysAgo(1),
    first_in: ago(1500),
    last_out: ago(1000),
    status: 'present',
  });
  const [type] = await x('leave_types')
    .insert({ organization_id: org, name: `Casual ${uid()}`, code: `C${uid().slice(0, 5)}` })
    .returning('*');
  await x('leave_requests').insert({
    organization_id: org,
    employee_id: e2.id,
    leave_type_id: type.id,
    start_date: today,
    end_date: today,
    days: '1',
    leave_year: Number(today.slice(0, 4)),
    reason: 'Family function',
    status: 'approved',
  });
}

beforeAll(async () => {
  A = await createTenant(db, 'roles', { modules: ['nursing', 'clinical'] });
  B = await createTenant(db, 'rolesb', { modules: ['nursing', 'clinical'] });
  doctorUserA1 = await addUser(db, A.organization.id, ['doctor'], 'ra-doc1');
  doctorUserA2 = await addUser(db, A.organization.id, ['doctor'], 'ra-doc2');
  const doctorB = await addUser(db, B.organization.id, ['doctor'], 'ra-docb');
  selfA = await addUser(db, A.organization.id, ['nurse'], 'ra-self');
  const selfB = await addUser(db, B.organization.id, ['nurse'], 'ra-selfb');
  await sys(db, async (x) => {
    [north] = await x('branches')
      .insert({ organization_id: A.organization.id, name: 'North', code: 'NORTH' })
      .returning('*');
    for (const [t, users] of [
      [
        A,
        {
          doctor1: doctorUserA1.id,
          doctor2: doctorUserA2.id,
          staff: A.owner.id,
          self: selfA.id,
        },
      ],
      [B, { doctor1: doctorB.id, staff: B.owner.id, self: selfB.id }],
    ]) {
      await x('vital_alert_ranges').insert({
        organization_id: t.organization.id,
        vital: 'pulse',
        low: '60',
        high: '100',
        unit: '/min',
      });
      await seedBranch(x, t.organization.id, t.branch.id, users);
    }
    // North: one more doctor with one patient seen today and one cash payment of 10.00.
    const org = A.organization.id;
    const nb = { organization_id: org, branch_id: north.id };
    const [p] = await x('patients')
      .insert({
        organization_id: org,
        patient_number: `RA-${uid()}`,
        full_name: 'North Patient',
        registration_source: 'reception',
      })
      .returning('*');
    const [d] = await x('doctors')
      .insert({ ...nb, display_name: 'Dr. North' })
      .returning('*');
    await x('queue_entries').insert({
      ...nb,
      doctor_id: d.id,
      patient_id: p.id,
      queue_date: today,
      token_number: 1,
      kind: 'walk_in',
      status: 'completed',
      tracking_code: `RAN${uid()}`,
      completed_at: ago(1),
    });
    const [rule] = await x('tax_rules').where({ organization_id: org }).select('id');
    const [bill] = await x('patient_bills')
      .insert({ ...nb, patient_id: p.id, bill_number: `RAN-${uid()}` })
      .returning('*');
    await x('bill_line_items').insert({
      organization_id: org,
      bill_id: bill.id,
      category: 'other',
      description: 'Test line',
      service_date: today,
      quantity: '1',
      unit_price: '10.00',
      taxable_amount: '10.00',
      tax_rule_id: rule.id,
      tax_rate_percent: '0',
      tax_amount: '0.00',
      line_total: '10.00',
    });
    await x('patient_bills')
      .where({ id: bill.id })
      .update({
        status: 'paid',
        subtotal_amount: '10.00',
        total_amount: '10.00',
        paid_amount: '10.00',
        finalized_at: ago(2),
      });
    await x('bill_payments').insert({
      ...nb,
      bill_id: bill.id,
      amount: '10.00',
      method: 'cash',
      idempotency_key: key(),
      received_by_user_id: A.owner.id,
      received_at: ago(1),
    });
    await x('employees').insert({
      ...nb,
      employee_number: `RAN${uid()}`,
      full_name: 'North Employee',
      mobile_e164: '+919699999001',
      joining_date: '2025-01-01',
    });
  });
}, 60_000);
afterAll(() => db.destroy());

const mainScoped = (role, label) => as(A.organization.id, [{ role, branchId: A.branch.id }], label);

describe('GET /analytics/role/clinic', () => {
  it('a branch-scoped clinic manager sees exact figures of their branch only', async () => {
    const cm = await mainScoped('clinic_manager', 'ra-cm');
    const res = await cm.get('/analytics/role/clinic?range=14d');
    expect(res.status).toBe(200);
    expect(res.body.sections).toEqual(['queue', 'ipd', 'billing', 'lab']);
    expect(res.body.range).toMatchObject({ range: '14d', bucket: 'day', to: today });
    expect(res.body.range.keys).toHaveLength(14);
    expect(res.body.queue.totals).toMatchObject({
      bookings: 6,
      seen: 4,
      noShows: 1,
      noShowRate: 20,
      averageConsultationMinutes: 10,
    });
    const todayRow = res.body.queue.series.at(-1);
    expect(todayRow).toMatchObject({ key: today, seen: 3, noShows: 1, bookings: 5 });
    expect(res.body.queue.series.find((s) => s.key === daysAgo(3)).seen).toBe(1);
    // A day without visits is 0 (not missing), its averages null.
    expect(res.body.queue.series.find((s) => s.key === daysAgo(1))).toMatchObject({
      seen: 0,
      averageWaitMinutes: null,
    });
    expect(res.body.queue.doctors.map((d) => d.seen)).toEqual([3, 1]);
    expect(res.body.billing.collectedPaise).toBe('35050');
    expect(res.body.billing.series.at(-1).collectedPaise).toBe('25050');
    expect(res.body.lab.released).toBe(2);
    expect(res.body.lab.series.find((s) => s.key === daysAgo(2)).medianTurnaroundHours).toBe(3);
    expect(res.body.ipd).toMatchObject({ bedsInService: 1, occupiedNow: 1, inpatients: 1 });
    expect(res.body.ipd.series.at(-1)).toMatchObject({ occupied: 1, occupancyPercent: 100 });
    // Another branch is not theirs: it does not exist for them.
    expect((await cm.get(`/analytics/role/clinic?branchId=${north.id}`)).status).toBe(404);
  });

  it('the owner sees every branch; ?branchId narrows; never another organization', async () => {
    const owner = api(await tokenOf(A.owner));
    const all = await owner.get('/analytics/role/clinic?range=today');
    expect(all.status).toBe(200);
    expect(all.body.range.keys).toHaveLength(24);
    expect(all.body.queue.totals.seen).toBe(4); // 3 main + 1 north today, nothing of B
    expect(all.body.billing.collectedPaise).toBe('26050');
    const n = await owner.get(`/analytics/role/clinic?range=6m&branchId=${north.id}`);
    expect(n.body.range.keys).toHaveLength(6);
    expect(n.body.queue.totals.seen).toBe(1);
    expect(n.body.billing.collectedPaise).toBe('1000');
    // B's own branch looks absent to A.
    expect((await owner.get(`/analytics/role/clinic?branchId=${B.branch.id}`)).status).toBe(404);
  });

  it('validates the range and refuses roles without intelligence.read', async () => {
    const owner = api(await tokenOf(A.owner));
    expect((await owner.get('/analytics/role/clinic?range=1y')).status).toBe(400);
    expect((await owner.get('/analytics/role/clinic?from=2020-01-01')).status).toBe(400);
    for (const role of ['receptionist', 'doctor', 'nurse', 'hr_manager']) {
      const u = await as(A.organization.id, [role], `ra-no-${role}`);
      expect((await u.get('/analytics/role/clinic')).status).toBe(403);
    }
  });
});

describe('GET /analytics/role/doctor', () => {
  it("a doctor sees only their own numbers, never another doctor's", async () => {
    const d1 = api(await tokenOf(doctorUserA1));
    const res = await d1.get('/analytics/role/doctor?range=14d');
    expect(res.status).toBe(200);
    expect(res.body.queue.totals).toMatchObject({ seen: 3, noShows: 1, noShowRate: 25 });
    expect(res.body.today).toEqual({
      total: 4,
      completed: 2,
      waiting: 1,
      inConsultation: 0,
      noShows: 1,
    });
    expect(res.body.notes).toMatchObject({ signed: 1, drafts: 1 });
    expect(res.body.labOrders).toMatchObject({ ordered: 1, released: 1, sample_collected: 0 });
    const d2 = api(await tokenOf(doctorUserA2));
    const other = await d2.get('/analytics/role/doctor?range=14d');
    expect(other.body.doctor.id).not.toBe(res.body.doctor.id);
    expect(other.body.queue.totals).toMatchObject({ seen: 1, noShows: 0 });
    expect(other.body.today).toMatchObject({ total: 1, completed: 1 });
    expect(other.body.notes).toMatchObject({ signed: 0, drafts: 0 });
    expect(other.body.labOrders.ordered).toBe(0);
    // No way to ask for someone else: unknown parameters are refused.
    expect((await d2.get(`/analytics/role/doctor?doctorId=${res.body.doctor.id}`)).status).toBe(
      400,
    );
    expect((await d2.get(`/analytics/role/doctor?branchId=${A.branch.id}`)).status).toBe(400);
  });

  it('a doctor login without a doctor profile gets no figures; others are refused', async () => {
    const lone = await as(A.organization.id, ['doctor'], 'ra-lone');
    const res = await lone.get('/analytics/role/doctor');
    expect(res.status).toBe(200);
    expect(res.body.doctor).toBeNull();
    expect(res.body.queue).toBeUndefined();
    for (const role of ['clinic_manager', 'nurse', 'receptionist']) {
      const u = await as(A.organization.id, [role], `ra-nodoc-${role}`);
      expect((await u.get('/analytics/role/doctor')).status).toBe(403);
    }
    expect((await api(await tokenOf(A.owner)).get('/analytics/role/doctor')).status).toBe(403);
  });
});

describe('GET /analytics/role/nursing, pharmacy, lab, reception', () => {
  it('nursing: counts only, corrected readings replaced, branch scope applied', async () => {
    const nurse = await mainScoped('nurse', 'ra-nurse');
    const res = await nurse.get('/analytics/role/nursing?range=today');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ inpatients: 1, readings: 3, readingsOutOfRange: 1 });
    expect(Object.values(res.body.byShift).reduce((a, b) => a + b, 0)).toBe(3);
    expect(res.body.series.reduce((a, s) => a + s.admissions, 0)).toBe(1);
    // No reading values leave the server.
    expect(JSON.stringify(res.body)).not.toMatch(/pulse|spo2|temperature/i);
    const pharmacist = await mainScoped('pharmacist', 'ra-ph-nurse');
    expect((await pharmacist.get('/analytics/role/nursing')).status).toBe(403);
  });

  it('pharmacy: dispenses, value in paise, stock value by form, low stock and expiry', async () => {
    const ph = await mainScoped('pharmacist', 'ra-ph');
    const res = await ph.get('/analytics/role/pharmacy?range=14d');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ dispenses: 2, units: 4, valuePaise: '2450' });
    expect(res.body.series.at(-1)).toMatchObject({ dispenses: 1, units: 3, valuePaise: '450' });
    expect(res.body.topMedicines.map((m) => m.units)).toEqual([3, 1]);
    expect(res.body.stockValue.totalPaise).toBe('51000');
    expect(res.body.stockValue.byForm).toEqual([
      { form: 'syrup', units: 50, valuePaise: '50000' },
      { form: 'tablet', units: 5, valuePaise: '1000' },
    ]);
    expect(res.body.lowStock).toHaveLength(1);
    expect(res.body.lowStock[0]).toMatchObject({ usable: 5, reorderLevel: 10 });
    expect(res.body.expiring).toHaveLength(1);
    expect(res.body.expiring[0]).toMatchObject({ quantity: 50, expired: false });
    const lab = await mainScoped('lab_technician', 'ra-lab-ph');
    expect((await lab.get('/analytics/role/pharmacy')).status).toBe(403);
  });

  it('lab: orders by status, turnaround, workload per test, urgent waiting', async () => {
    const lab = await mainScoped('lab_technician', 'ra-lab');
    const res = await lab.get('/analytics/role/lab?range=14d');
    expect(res.status).toBe(200);
    expect(res.body.byStatus).toMatchObject({ ordered: 1, released: 2, cancelled: 0 });
    expect(res.body).toMatchObject({
      open: 1,
      urgentOpen: 1,
      releasedToday: 0,
      released: 2,
      medianTurnaroundHours: 3,
    });
    expect(res.body.byTest).toEqual([{ test: 'Test panel', kind: 'lab', orders: 3, open: 1 }]);
    expect(res.body.urgentWaiting).toHaveLength(1);
    expect(res.body.urgentWaiting[0]).toMatchObject({ test: 'Test panel', status: 'ordered' });
    expect(JSON.stringify(res.body)).not.toMatch(/Analytics Patient/);
    const ph = await mainScoped('pharmacist', 'ra-ph-lab');
    expect((await ph.get('/analytics/role/lab')).status).toBe(403);
  });

  it('reception: today by hour, bookings vs walk-ins, collections by method', async () => {
    const rec = await mainScoped('receptionist', 'ra-rec');
    const res = await rec.get('/analytics/role/reception?range=14d');
    expect(res.status).toBe(200);
    expect(res.body.today).toMatchObject({ total: 5, completed: 3, waiting: 1, noShows: 1 });
    expect(res.body.today.arrivalsByHour).toHaveLength(24);
    expect(res.body.today.arrivalsByHour.reduce((a, h) => a + h.arrivals, 0)).toBe(4);
    expect(res.body.queue.totals).toMatchObject({ walkIns: 6, appointments: 0, noShows: 1 });
    expect(res.body.collectionsToday).toEqual({
      totalPaise: '25050',
      byMethod: [
        { method: 'cash', payments: 1, amountPaise: '20000' },
        { method: 'card', payments: 0, amountPaise: '0' },
        { method: 'upi', payments: 1, amountPaise: '5050' },
        { method: 'other', payments: 0, amountPaise: '0' },
      ],
    });
    // A nurse reads the queue but not bills: no collections part.
    const nurse = await mainScoped('nurse', 'ra-nurse-rec');
    const n = await nurse.get('/analytics/role/reception');
    expect(n.status).toBe(200);
    expect(n.body.collectionsToday).toBeUndefined();
    const hr = await as(A.organization.id, ['hr_manager'], 'ra-hr-rec');
    expect((await hr.get('/analytics/role/reception')).status).toBe(403);
  });

  it("organization B's figures never mix with A's", async () => {
    const ph = api(await tokenOf(B.owner));
    const res = await ph.get('/analytics/role/pharmacy?range=14d');
    expect(res.body).toMatchObject({ dispenses: 2, valuePaise: '2450' });
    const lab = await ph.get('/analytics/role/lab?range=14d');
    expect(lab.body.byStatus.released).toBe(2);
  });
});

describe('GET /analytics/role/hr and /me/analytics', () => {
  it('HR sees today, headcount, pending and payroll in their branch scope', async () => {
    const hr = await mainScoped('hr_manager', 'ra-hr');
    const res = await hr.get('/analytics/role/hr');
    expect(res.status).toBe(200);
    expect(res.body.today).toMatchObject({ headcount: 2, checkedIn: 1, late: 1, onLeave: 1 });
    expect(res.body.headcount.working).toBe(2);
    expect(res.body.months).toHaveLength(6);
    expect(res.body.leaveByType).toHaveLength(1);
    expect(res.body.leaveByType[0]).toMatchObject({ days: 1, requests: 1 });
    expect(res.body.pending).toMatchObject({ leaveRequests: 0, corrections: 0 });
    // Owner decision D1 (2026-12-15): HR managers read payroll for their own branches (before: none).
    expect(res.body.payroll).toHaveLength(6);
    expect((await hr.get(`/analytics/role/hr?branchId=${north.id}`)).status).toBe(404);
  });

  it('the owner sees every branch and payroll; never another organization', async () => {
    const res = await api(await tokenOf(A.owner)).get('/analytics/role/hr');
    expect(res.status).toBe(200);
    expect(res.body.today.headcount).toBe(3);
    expect(res.body.payroll).toHaveLength(6);
    expect(res.body.payroll.every((p) => p.netPaise === '0')).toBe(true);
    const b = await api(await tokenOf(B.owner)).get('/analytics/role/hr');
    expect(b.body.today.headcount).toBe(2);
  });

  it('roles without employees.read and attendance.read are refused', async () => {
    for (const role of ['clinic_manager', 'doctor', 'finance_manager', 'team_leader']) {
      const u = await as(A.organization.id, [role], `ra-nohr-${role}`);
      expect((await u.get('/analytics/role/hr')).status).toBe(403);
    }
  });

  it("an employee sees their own figures only; a login without an employee record can't", async () => {
    const res = await api(await tokenOf(selfA)).get('/me/analytics');
    expect(res.status).toBe(200);
    // Checked in late today (not yet a worked day), worked yesterday.
    expect(res.body.thisMonth.late).toBe(1);
    expect(res.body.months).toHaveLength(6);
    expect(res.body.months.reduce((a, m) => a + m.worked, 0)).toBe(1);
    expect(Array.isArray(res.body.leave.balances)).toBe(true);
    expect(res.body.payslips).toEqual([]);
    expect((await api(await tokenOf(A.owner)).get('/me/analytics')).status).toBe(403);
    expect((await api(await tokenOf(selfA)).get('/me/analytics?employeeId=x')).status).toBe(400);
  });
});
