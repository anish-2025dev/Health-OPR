import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';
import { addDays, localParts } from '../../src/core/time.js';
import { intelligence } from '../../src/products/opr/modules/intelligence/intelligence.service.js';

// HMS P8: the hospital intelligence dashboard. A controlled, fictional dataset is written straight
// into the tables (timestamps in the past cannot be produced through the API), then the numbers
// are checked exactly: per branch, across branches, never across organizations.
const { app, db } = setupTestApp();

const api = (token) => ({
  get: (url) => request(app).get(`/api/v1${url}`).set(bearer(token)),
});
const as = async (orgId, roles, label) =>
  api((await login(app, (await addUser(db, orgId, roles, label)).email)).token);

const HOUR = 3_600_000;
const ago = (hours) => new Date(Date.now() - hours * HOUR);
const now = () => new Date(Date.now() - 1000);
const istDate = (d) => localParts(d, 'Asia/Kolkata').date;
const today = istDate(new Date());
const inDays = (n) => addDays(today, n);
const uid = () => randomUUID().slice(0, 8).toUpperCase();
const key = () => `intel-${randomUUID()}`;

let A;
let B;
let north;
let ownerA;
let ownerB;

/**
 * The main dataset of one branch. Expected figures (default period = last 30 days):
 * beds 4 in active wards (2 occupied, 1 available, 1 maintenance) + 1 in an inactive ward;
 * admissions in period 4 (a transfer is not a new admission), today 1; discharges 2 (3 d and 2 d),
 * one today; diagnostics pending 2 (1 urgent), released 3 in period (2 h, 4 h, 9 h);
 * bills: today 612.00 billed / 200.00 collected, period 1,612.50 / 1,200.50, outstanding 2,412.00;
 * pharmacy: 2 low (1 out of stock), 1 batch expiring, 1 expired batch (20 units), 2 dispenses;
 * nursing: 4 current readings in 24 h, 2 out of range (2 patients); notes: 1 signed today,
 * 2 in period, 1 draft.
 */
async function seedBranch(x, org, branchId, userId) {
  const base = { organization_id: org, branch_id: branchId };
  const patients = await x('patients')
    .insert(
      Array.from({ length: 6 }, (_, i) => ({
        organization_id: org,
        patient_number: `IN-${uid()}`,
        full_name: `Intelligence Patient ${i + 1}`,
        registration_source: 'reception',
      })),
    )
    .returning('*');
  const [p1, p2, p3, p4, p5, p6] = patients;
  const encounter = async (patient, status, startedAt, endedAt = null) =>
    (
      await x('encounters')
        .insert({
          ...base,
          patient_id: patient.id,
          visit_type: 'ipd',
          status,
          started_at: startedAt,
          ended_at: endedAt,
        })
        .returning('*')
    )[0];

  // ---------------------------------------------------------------------------------- beds
  const [w1] = await x('wards')
    .insert({ ...base, name: `General ${uid()}`, ward_type: 'general' })
    .returning('*');
  const [w2] = await x('wards')
    .insert({ ...base, name: `Closed ${uid()}`, ward_type: 'private', status: 'inactive' })
    .returning('*');
  const bed = async (ward, code, status) =>
    (
      await x('beds')
        .insert({ ...base, ward_id: ward.id, bed_code: code, status })
        .returning('*')
    )[0];
  const b1 = await bed(w1, 'B1', 'occupied');
  const b2 = await bed(w1, 'B2', 'available');
  await bed(w1, 'B3', 'maintenance');
  const b4 = await bed(w1, 'B4', 'occupied');
  await bed(w2, 'B5', 'available');

  // ---------------------------------------------------------------------------- admissions
  const admit = async (row) =>
    (
      await x('ipd_admissions')
        .insert({ ...base, ...row })
        .returning('*')
    )[0];
  const e1 = await encounter(p1, 'admitted', now());
  const a1 = await admit({
    patient_id: p1.id,
    encounter_id: e1.id,
    bed_id: b1.id,
    admitted_at: now(),
    bed_assigned_at: now(),
  });
  const e2 = await encounter(p2, 'admitted', ago(240));
  const orig = await admit({
    patient_id: p2.id,
    encounter_id: e2.id,
    bed_id: b2.id,
    status: 'transferred',
    admitted_at: ago(240),
    bed_assigned_at: ago(240),
    transferred_at: ago(216),
  });
  const a2 = await admit({
    patient_id: p2.id,
    encounter_id: e2.id,
    bed_id: b4.id,
    admitted_at: ago(240),
    bed_assigned_at: ago(216),
    transferred_from_id: orig.id,
  });
  const discharged = async (patient, admittedHoursAgo, dischargedAt) => {
    const e = await encounter(patient, 'discharged', ago(admittedHoursAgo), dischargedAt);
    return admit({
      patient_id: patient.id,
      encounter_id: e.id,
      bed_id: b2.id,
      status: 'discharged',
      admitted_at: ago(admittedHoursAgo),
      bed_assigned_at: ago(admittedHoursAgo),
      discharged_at: dischargedAt,
    });
  };
  await discharged(p3, 120, ago(48)); // 3 days, discharged in the period
  const dischargedAt = now();
  await discharged(p4, 48, dischargedAt); // 2 days, discharged today
  await discharged(p5, 61 * 24, ago(60 * 24)); // outside the period

  // ------------------------------------------------------------------------------- billing
  const [rule] = await x('tax_rules')
    .insert({
      organization_id: org,
      category: 'other',
      rate_percent: '0',
      effective_from: '2020-01-01',
      source_reference: 'Test rule for automated tests',
      approval_status: 'approved',
      approved_at: now(),
    })
    .returning('*');
  const bill = async (patient, lines, finish) => {
    const [b] = await x('patient_bills')
      .insert({ ...base, patient_id: patient.id, bill_number: `T-${uid()}` })
      .returning('*');
    const inserted = [];
    for (const [category, taxable, tax, total] of lines) {
      inserted.push(
        (
          await x('bill_line_items')
            .insert({
              organization_id: org,
              bill_id: b.id,
              category,
              description: `Test ${category}`,
              service_date: today,
              quantity: '1',
              unit_price: taxable,
              taxable_amount: taxable,
              tax_rule_id: rule.id,
              tax_rate_percent: '0',
              tax_amount: tax,
              line_total: total,
            })
            .returning('*')
        )[0],
      );
    }
    if (finish) await x('patient_bills').where({ id: b.id }).update(finish);
    return { bill: b, lines: inserted };
  };
  const bl1 = await bill(
    p1,
    [
      ['consultation', '500.00', '0.00', '500.00'],
      ['pharmacy', '100.00', '12.00', '112.00'],
    ],
    {
      status: 'partially_paid',
      subtotal_amount: '600.00',
      tax_amount: '12.00',
      total_amount: '612.00',
      paid_amount: '200.00',
      finalized_at: now(),
    },
  );
  const bl2 = await bill(p2, [['diagnostic', '1000.50', '0.00', '1000.50']], {
    status: 'paid',
    subtotal_amount: '1000.50',
    total_amount: '1000.50',
    paid_amount: '1000.50',
    finalized_at: ago(72),
  });
  await bill(p3, [['bed', '2000.00', '0.00', '2000.00']], {
    status: 'finalized',
    subtotal_amount: '2000.00',
    total_amount: '2000.00',
    finalized_at: ago(40 * 24),
  });
  await bill(p4, [['other', '300.00', '0.00', '300.00']], {
    status: 'cancelled',
    subtotal_amount: '300.00',
    total_amount: '300.00',
    finalized_at: ago(2),
    cancelled_at: ago(1),
    cancel_reason: 'Test cancellation',
  });
  await bill(p6, [['other', '50.00', '0.00', '50.00']], null); // an open draft
  const pay = (b, amount, at) =>
    x('bill_payments').insert({
      ...base,
      bill_id: b.bill.id,
      amount,
      method: 'cash',
      idempotency_key: key(),
      received_by_user_id: userId,
      received_at: at,
    });
  await pay(bl1, '200.00', now());
  await pay(bl2, '1000.50', ago(72));

  // --------------------------------------------------------------------------- diagnostics
  const [test] = await x('diagnostic_tests')
    .insert({
      organization_id: org,
      code: `T${uid()}`,
      name: 'Test panel',
      kind: 'lab',
      price: '100',
    })
    .returning('*');
  const order = (row) =>
    x('diagnostic_orders').insert({
      ...base,
      patient_id: p1.id,
      test_id: test.id,
      kind: 'lab',
      price: '100',
      ordered_by_user_id: userId,
      idempotency_key: key(),
      bill_id: bl1.bill.id,
      bill_line_item_id: bl1.lines[0].id,
      ...row,
    });
  await order({ ordered_at: now(), priority: 'urgent' });
  await order({ ordered_at: ago(24), status: 'sample_collected', sample_collected_at: ago(23) });
  const released = (orderedHoursAgo, hours) =>
    order({
      ordered_at: ago(orderedHoursAgo),
      status: 'released',
      resulted_at: ago(orderedHoursAgo - hours),
      released_at: ago(orderedHoursAgo - hours),
      released_by_user_id: userId,
    });
  await released(72, 2);
  await released(96, 4);
  await released(120, 9);
  await released(60 * 24, 100); // outside the period
  await order({
    ordered_at: ago(48),
    status: 'cancelled',
    cancelled_at: ago(47),
    cancelled_by_user_id: userId,
    cancel_reason: 'Test cancellation',
  });

  // ------------------------------------------------------------------------------ pharmacy
  const item = async (name, extra = {}) =>
    (
      await x('inventory_items')
        .insert({ ...base, name, reorder_level: 10, sale_price: '1.00', ...extra })
        .returning('*')
    )[0];
  const batch = (it, expiry, qty, received = qty) =>
    x('inventory_batches').insert({
      ...base,
      item_id: it.id,
      batch_no: `BN-${uid()}`,
      expiry_date: expiry,
      qty_received: received,
      qty_on_hand: qty,
    });
  const i1 = await item('Sample low tablet');
  await batch(i1, inDays(100), 5);
  const i2 = await item('Sample expiring syrup');
  await batch(i2, inDays(30), 50);
  await batch(i2, inDays(-1), 20);
  await item('Sample empty capsule');
  await item('Sample inactive cream', { active: false });
  const i5 = await item('Sample stocked drops', { reorder_level: 5 });
  await batch(i5, inDays(200), 10);
  await batch(i5, inDays(-10), 0, 10);
  const dispense = (at) =>
    x('pharmacy_dispenses').insert({
      ...base,
      item_id: i1.id,
      patient_id: p1.id,
      quantity: 1,
      unit_price: '1.00',
      bill_id: bl1.bill.id,
      bill_line_item_id: bl1.lines[1].id,
      idempotency_key: key(),
      dispensed_by_user_id: userId,
      dispensed_at: at,
    });
  await dispense(now());
  await dispense(ago(48));

  // ------------------------------------------------------------------------------- nursing
  const observe = async (admission, recordedAt, vitals, extra = {}) =>
    (
      await x('nursing_observations')
        .insert({
          ...base,
          admission_id: admission.id,
          patient_id: admission.patient_id,
          recorded_at: recordedAt,
          recorded_by_user_id: userId,
          idempotency_key: key(),
          ...vitals,
          ...extra,
        })
        .returning('*')
    )[0];
  await observe(a1, ago(1), { pulse_bpm: 120 }); // high
  await observe(a1, ago(2), { pulse_bpm: 80, spo2_pct: 97 });
  const low = await observe(a1, ago(3), { spo2_pct: 90 }); // low, then corrected
  await observe(a1, ago(3), { spo2_pct: 95 }, { corrects_id: low.id, correction_reason: 'Typo' });
  await observe(a1, ago(30), { pulse_bpm: 130 }); // outside the 24 h window
  await observe(a2, ago(1), { pulse_bpm: 50, spo2_pct: 90 }); // two vitals, one reading

  // ------------------------------------------------------------------------------ clinical
  const [doctor] = await x('doctors')
    .insert({ ...base, display_name: `Dr. Intelligence ${uid()}` })
    .returning('*');
  const note = (patient, enc, status, signedAt) =>
    x('clinical_notes').insert({
      ...base,
      patient_id: patient.id,
      encounter_id: enc.id,
      doctor_id: doctor.id,
      author_user_id: userId,
      status,
      chief_complaint: 'Fictional complaint',
      signed_at: signedAt,
      signed_by_user_id: signedAt ? userId : null,
    });
  await note(p1, e1, 'signed', now());
  await note(p2, e2, 'signed', ago(72));
  await note(p2, e2, 'signed', ago(60 * 24));
  await note(p1, e1, 'draft', null);
  return { dischargedAt };
}

/** A small second branch: 1 occupied bed, 1 admission and 1 out-of-range reading today, ... */
async function seedNorth(x, org, branchId, userId) {
  const base = { organization_id: org, branch_id: branchId };
  const [p] = await x('patients')
    .insert({
      organization_id: org,
      patient_number: `IN-${uid()}`,
      full_name: 'Intelligence North Patient',
      registration_source: 'reception',
    })
    .returning('*');
  const [w] = await x('wards')
    .insert({ ...base, name: 'North ward', ward_type: 'icu' })
    .returning('*');
  const [b] = await x('beds')
    .insert({ ...base, ward_id: w.id, bed_code: 'N1', status: 'occupied' })
    .returning('*');
  const [e] = await x('encounters')
    .insert({ ...base, patient_id: p.id, visit_type: 'ipd', status: 'admitted' })
    .returning('*');
  const [a] = await x('ipd_admissions')
    .insert({ ...base, patient_id: p.id, encounter_id: e.id, bed_id: b.id })
    .returning('*');
  await x('nursing_observations').insert({
    ...base,
    admission_id: a.id,
    patient_id: p.id,
    recorded_by_user_id: userId,
    idempotency_key: key(),
    pulse_bpm: 150,
  });
  const [rule] = await x('tax_rules').where({ organization_id: org }).select('id');
  const [bill] = await x('patient_bills')
    .insert({ ...base, patient_id: p.id, bill_number: `N-${uid()}` })
    .returning('*');
  const [line] = await x('bill_line_items')
    .insert({
      organization_id: org,
      bill_id: bill.id,
      category: 'other',
      description: 'Test other',
      service_date: today,
      quantity: '1',
      unit_price: '100.00',
      taxable_amount: '100.00',
      tax_rule_id: rule.id,
      tax_rate_percent: '0',
      tax_amount: '0.00',
      line_total: '100.00',
    })
    .returning('*');
  await x('patient_bills').where({ id: bill.id }).update({
    status: 'finalized',
    subtotal_amount: '100.00',
    total_amount: '100.00',
    finalized_at: now(),
  });
  const [test] = await x('diagnostic_tests').where({ organization_id: org }).select('id');
  await x('diagnostic_orders').insert({
    ...base,
    patient_id: p.id,
    test_id: test.id,
    kind: 'lab',
    price: '100',
    ordered_by_user_id: userId,
    idempotency_key: key(),
    bill_id: bill.id,
    bill_line_item_id: line.id,
  });
  await x('inventory_items').insert({ ...base, name: 'North empty tablet', sale_price: '1.00' });
}

async function seedRanges(x, org) {
  await x('vital_alert_ranges').insert([
    { organization_id: org, vital: 'pulse', low: '60', high: '100', unit: '/min' },
    { organization_id: org, vital: 'spo2', low: '94', high: null, unit: '%' },
  ]);
}

beforeAll(async () => {
  A = await createTenant(db, 'intel', { modules: ['nursing', 'clinical'] });
  B = await createTenant(db, 'intelb', { modules: ['nursing', 'clinical'] });
  await sys(db, async (x) => {
    [north] = await x('branches')
      .insert({ organization_id: A.organization.id, name: 'North', code: 'NORTH' })
      .returning('*');
    for (const t of [A, B]) {
      await seedRanges(x, t.organization.id);
      await seedBranch(x, t.organization.id, t.branch.id, t.owner.id);
    }
    await seedNorth(x, A.organization.id, north.id, A.owner.id);
  });
  ownerA = api((await login(app, A.owner.email)).token);
  ownerB = api((await login(app, B.owner.email)).token);
}, 60_000);
afterAll(() => db.destroy());

// Expected figures of one main branch (see seedBranch).
const MAIN = {
  ipd: {
    beds: { total: 4, occupied: 2, available: 1, maintenance: 1, occupancyPercent: 66.7 },
    inpatients: 2,
    admissionsToday: 1,
    dischargesToday: 1,
    admissionsInPeriod: 4,
    dischargesInPeriod: 2,
    averageLengthOfStayDays: 2.5,
  },
  diagnostics: {
    pending: 2,
    pendingUrgent: 1,
    orderedToday: 1,
    byStatus: {
      ordered: 1,
      sample_collected: 1,
      in_progress: 0,
      resulted: 0,
      released: 3,
      cancelled: 1,
    },
    releasedInPeriod: 3,
    medianTurnaroundHours: 4,
  },
  pharmacy: {
    lowStockItems: 2,
    outOfStockItems: 1,
    expiryWindowDays: 60,
    batchesExpiringSoon: 1,
    expiredBatchesOnShelf: 1,
    expiredUnitsOnShelf: 20,
    dispensesToday: 1,
    dispensesInPeriod: 2,
  },
  nursing: { windowHours: 24, readings: 4, readingsOutOfRange: 2, patientsOutOfRange: 2 },
  clinical: { signedToday: 1, signedInPeriod: 2, draftsPending: 1 },
};
// Month to date includes the bill finalized (and paid) 3 days ago only when that is this month.
const sameMonth = istDate(ago(72)).slice(0, 7) === today.slice(0, 7);
const mainBilling = () => ({
  today: { billedPaise: '61200', collectedPaise: '20000' },
  monthToDate: {
    billedPaise: sameMonth ? '161250' : '61200',
    collectedPaise: sameMonth ? '120050' : '20000',
  },
  period: { billedPaise: '161250', collectedPaise: '120050' },
  outstandingPaise: '241200',
  outstandingBills: 2,
  openDraftBills: 1,
  byCategory: [
    { category: 'consultation', lines: 1, billedPaise: '50000' },
    { category: 'diagnostic', lines: 1, billedPaise: '100050' },
    { category: 'pharmacy', lines: 1, billedPaise: '11200' },
  ],
});

describe('GET /analytics/intelligence', () => {
  it('a branch-scoped clinic manager sees exact figures of their branch only', async () => {
    const cm = await as(
      A.organization.id,
      [{ role: 'clinic_manager', branchId: A.branch.id }],
      'cm-main',
    );
    const res = await cm.get('/analytics/intelligence');
    expect(res.status).toBe(200);
    expect(res.body.sections).toEqual([
      'ipd',
      'diagnostics',
      'billing',
      'pharmacy',
      'nursing',
      'clinical',
    ]);
    expect(res.body.period).toEqual({ from: inDays(-29), to: today, days: 30 });
    expect(res.body).toMatchObject(MAIN);
    expect(res.body.billing).toEqual(mainBilling());
    // Another branch is not theirs: it does not exist for them.
    expect((await cm.get(`/analytics/intelligence?branchId=${north.id}`)).status).toBe(404);
  });

  it('the owner sees every branch; ?branchId narrows to one branch', async () => {
    const all = await ownerA.get('/analytics/intelligence');
    expect(all.status).toBe(200);
    expect(all.body.branch).toBeNull();
    expect(all.body.ipd).toEqual({
      beds: { total: 5, occupied: 3, available: 1, maintenance: 1, occupancyPercent: 75 },
      inpatients: 3,
      admissionsToday: 2,
      dischargesToday: 1,
      admissionsInPeriod: 5,
      dischargesInPeriod: 2,
      averageLengthOfStayDays: 2.5,
    });
    expect(all.body.diagnostics).toMatchObject({ pending: 3, orderedToday: 2 });
    expect(all.body.diagnostics.byStatus.ordered).toBe(2);
    expect(all.body.billing).toMatchObject({
      today: { billedPaise: '71200', collectedPaise: '20000' },
      outstandingPaise: '251200',
      outstandingBills: 3,
    });
    expect(all.body.billing.byCategory).toContainEqual({
      category: 'other',
      lines: 1,
      billedPaise: '10000',
    });
    expect(all.body.pharmacy).toMatchObject({ lowStockItems: 3, outOfStockItems: 2 });
    expect(all.body.nursing).toEqual({
      windowHours: 24,
      readings: 5,
      readingsOutOfRange: 3,
      patientsOutOfRange: 3,
    });
    expect(all.body.clinical).toEqual(MAIN.clinical);

    const main = await ownerA.get(`/analytics/intelligence?branchId=${A.branch.id}`);
    expect(main.body.branch).toEqual({ id: A.branch.id, name: 'Main' });
    expect(main.body).toMatchObject(MAIN);
    expect(main.body.billing).toEqual(mainBilling());

    const n = await ownerA.get(`/analytics/intelligence?branchId=${north.id}`);
    expect(n.body.ipd).toMatchObject({
      beds: { total: 1, occupied: 1, available: 0, maintenance: 0, occupancyPercent: 100 },
      inpatients: 1,
      averageLengthOfStayDays: null,
    });
    expect(n.body.diagnostics.medianTurnaroundHours).toBeNull();
    expect(n.body.nursing.readingsOutOfRange).toBe(1);
  });

  it("never counts another organization's data, and refuses its branch", async () => {
    // B holds the same main dataset: if it leaked into A, A's numbers above would double.
    const b = await ownerB.get('/analytics/intelligence');
    expect(b.status).toBe(200);
    expect(b.body).toMatchObject(MAIN);
    expect(b.body.billing).toEqual(mainBilling());
    expect((await ownerA.get(`/analytics/intelligence?branchId=${B.branch.id}`)).status).toBe(404);
    expect((await ownerB.get(`/analytics/intelligence?branchId=${north.id}`)).status).toBe(404);
  });

  it('a period narrows the period figures; a reversed or too long range is refused', async () => {
    const res = await ownerA.get(
      `/analytics/intelligence?branchId=${A.branch.id}&from=${inDays(-1)}&to=${today}`,
    );
    expect(res.status).toBe(200);
    expect(res.body.period.days).toBe(2);
    // Every release in the dataset was 3 or more days ago, so none falls in these two days.
    expect(res.body.diagnostics.releasedInPeriod).toBe(0);
    expect(res.body.billing.period).toEqual({ billedPaise: '61200', collectedPaise: '20000' });
    expect(res.body.ipd.dischargesInPeriod).toBe(1);
    expect(res.body.ipd.averageLengthOfStayDays).toBe(2);
    // Today and open figures do not depend on the period.
    expect(res.body.ipd.inpatients).toBe(2);
    expect(res.body.billing.outstandingPaise).toBe('241200');

    const bad = (q) => ownerA.get(`/analytics/intelligence?${q}`);
    expect((await bad(`from=${today}&to=${inDays(-1)}`)).status).toBe(400);
    expect((await bad(`from=${inDays(-400)}&to=${today}`)).status).toBe(400);
    expect((await bad('from=yesterday')).status).toBe(400);
    expect((await bad('branchId=not-a-uuid')).status).toBe(400);
    expect((await bad('extra=1')).status).toBe(400);
  });

  it('shows only the sections whose module read permission the caller holds', async () => {
    const auth = (permissions) => ({
      organizationId: A.organization.id,
      organization: { timezone: 'Asia/Kolkata' },
      branchIds: [A.branch.id],
      permissions: new Set(['intelligence.read', ...permissions]),
    });
    const billingOnly = await intelligence(db, auth(['billing.read']), {});
    expect(billingOnly.sections).toEqual(['billing']);
    expect(billingOnly.billing).toEqual(mainBilling());
    for (const hidden of ['ipd', 'diagnostics', 'pharmacy', 'nursing', 'clinical'])
      expect(billingOnly).not.toHaveProperty(hidden);

    const clinicalSide = await intelligence(
      db,
      auth(['ipd.read', 'lab.read', 'nursing.read', 'clinical.read']),
      {},
    );
    expect(clinicalSide.sections).toEqual(['ipd', 'diagnostics', 'nursing', 'clinical']);
    expect(clinicalSide).not.toHaveProperty('billing');
    expect(clinicalSide).not.toHaveProperty('pharmacy');
    // Nursing figures are counts only: no reading values, no patient names.
    expect(Object.keys(clinicalSide.nursing).sort()).toEqual([
      'patientsOutOfRange',
      'readings',
      'readingsOutOfRange',
      'windowHours',
    ]);
    expect((await intelligence(db, auth([]), {})).sections).toEqual([]);
  });

  it('needs intelligence.read: front desk, clinical, pharmacy, lab and HR roles are refused', async () => {
    for (const role of [
      'receptionist',
      'doctor',
      'nurse',
      'pharmacist',
      'lab_technician',
      'hr_manager',
      'payroll_manager',
      'finance_manager',
    ]) {
      const who = await as(A.organization.id, [role], `intel-${role}`);
      expect((await who.get('/analytics/intelligence')).status, role).toBe(403);
    }
    const admin = await as(A.organization.id, ['organization_admin'], 'intel-admin');
    expect((await admin.get('/analytics/intelligence')).status).toBe(200);
    expect((await request(app).get('/api/v1/analytics/intelligence')).status).toBe(401);
  });
});

describe('product gate', () => {
  const setOps = (orgId, status) =>
    sys(db, async (x) => {
      const product = await x('products').where({ code: 'SUNTEK_OPS' }).first('id');
      await x('organization_subscriptions')
        .where({ organization_id: orgId, product_id: product.id })
        .update({ status, reason: 'Test' });
    });

  it('a suspended hospital product still reads; a cancelled one does not exist', async () => {
    const t = await createTenant(db, 'intelgate', { modules: ['nursing', 'clinical'] });
    const owner = api((await login(app, t.owner.email)).token);
    expect((await owner.get('/analytics/intelligence')).status).toBe(200);
    await setOps(t.organization.id, 'suspended');
    expect((await owner.get('/analytics/intelligence')).status).toBe(200);
    await setOps(t.organization.id, 'cancelled');
    expect((await owner.get('/analytics/intelligence')).status).toBe(404);
    // HR analytics of the same owner are unaffected.
    expect((await owner.get('/analytics/owner')).status).toBe(200);
  });

  it('an HR-only organization: no intelligence route, the owner dashboard still works', async () => {
    const t = await createTenant(db, 'intelhr', { products: ['SUNTEK_MGT'] });
    const owner = api((await login(app, t.owner.email)).token);
    expect((await owner.get('/analytics/intelligence')).status).toBe(404);
    expect((await owner.get('/ops/analytics/intelligence')).status).toBe(404);
    const dash = await owner.get('/analytics/owner');
    expect(dash.status).toBe(200);
    expect(dash.body.employeeStats).toBeDefined();
  });
});
