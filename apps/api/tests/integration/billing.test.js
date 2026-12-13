import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';
import { withTenant } from '../../src/core/db.js';
import { addDays, localParts } from '../../src/core/time.js';
import { addLineToOpenBill } from '../../src/products/opr/modules/billing/index.js';

// HMS P3: patient bills, lines, payments and tax rules as data. Fictional people only. The rates in
// this file are test inputs, not real GST rates.
const { app, db } = setupTestApp();

const api = (token) => ({
  get: (url) => request(app).get(`/api/v1${url}`).set(bearer(token)),
  post: (url, body = {}, headers = {}) =>
    request(app).post(`/api/v1${url}`).set(bearer(token)).set(headers).send(body),
  del: (url) => request(app).delete(`/api/v1${url}`).set(bearer(token)),
});
const as = async (orgId, roles, label) =>
  api((await login(app, (await addUser(db, orgId, roles, label)).email)).token);
const key = () => `pay-${randomUUID()}`;
const today = () => localParts(new Date(), 'Asia/Kolkata').date;

let t;
let other;
let owner;
let admin;
let manager;
let reception;
let doctor;
let nurse;
let hr;
let otherOwner;
const patients = [];
const rules = {};

async function makePatients(orgId, n) {
  return sys(db, (x) =>
    x('patients')
      .insert(
        Array.from({ length: n }, (_, i) => ({
          organization_id: orgId,
          patient_number: `BL-${randomUUID().slice(0, 8).toUpperCase()}`,
          full_name: `Billing Patient ${i + 1}`,
          registration_source: 'reception',
        })),
      )
      .returning('*'),
  );
}

const rule = async (who, category, ratePercent, effectiveFrom, effectiveTo = null) => {
  const made = await who.post('/billing/tax-rules', {
    category,
    ratePercent,
    effectiveFrom,
    effectiveTo,
    sourceReference: 'Test rate for automated tests',
  });
  expect(made.status).toBe(201);
  const approved = await who.post(`/billing/tax-rules/${made.body.id}/approve`);
  expect(approved.status).toBe(200);
  return approved.body;
};
const openBill = (who, patient, extra = {}) =>
  who.post('/billing/bills', { patientId: patient.id, branchId: t.branch.id, ...extra });
const addLine = (who, billId, body) => who.post(`/billing/bills/${billId}/lines`, body);
const pay = (who, billId, amount, k = key(), method = 'cash') =>
  who.post(`/billing/bills/${billId}/payments`, { amount, method }, { 'Idempotency-Key': k });

/** A finalized bill with one untaxed line of `amount` rupees. */
async function finalizedBill(patient, amount) {
  const bill = (await openBill(reception, patient)).body;
  await addLine(reception, bill.id, {
    category: 'consultation',
    description: 'Consultation',
    unitPrice: amount,
  });
  const done = await reception.post(`/billing/bills/${bill.id}/finalize`);
  expect(done.status).toBe(200);
  return done.body;
}

beforeAll(async () => {
  t = await createTenant(db, 'bill');
  other = await createTenant(db, 'billb');
  owner = api((await login(app, t.owner.email)).token);
  otherOwner = api((await login(app, other.owner.email)).token);
  admin = await as(t.organization.id, ['organization_admin'], 'adm');
  manager = await as(t.organization.id, ['clinic_manager'], 'cm');
  reception = await as(t.organization.id, ['receptionist'], 'rec');
  doctor = await as(t.organization.id, ['doctor'], 'doc');
  nurse = await as(t.organization.id, ['nurse'], 'nurse');
  hr = await as(t.organization.id, ['hr_manager'], 'hr');
  patients.push(...(await makePatients(t.organization.id, 14)));
});
afterAll(() => db.destroy());

describe('tax rules are data', () => {
  it('owners and admins draft and approve rules; others only read them', async () => {
    rules.consultation = await rule(owner, 'consultation', '0', '2020-01-01');
    rules.bed = await rule(admin, 'bed', '0', '2020-01-01');
    rules.other = await rule(owner, 'other', '18', '2020-01-01');
    rules.pharmacyOld = await rule(owner, 'pharmacy', '12', '2020-01-01', '2020-12-31');
    rules.pharmacy = await rule(owner, 'pharmacy', '5', '2021-01-01');
    expect(rules.pharmacy).toMatchObject({
      category: 'pharmacy',
      ratePercent: '5.00',
      approvalStatus: 'approved',
      jurisdiction: 'IN',
      effectiveTo: null,
    });

    const body = {
      category: 'procedure',
      ratePercent: '5',
      effectiveFrom: '2020-01-01',
      sourceReference: 'Test rate',
    };
    expect((await manager.post('/billing/tax-rules', body)).status).toBe(403);
    expect((await reception.post('/billing/tax-rules', body)).status).toBe(403);
    expect((await manager.post(`/billing/tax-rules/${rules.other.id}/end`, {})).status).toBe(403);
    expect((await reception.get('/billing/tax-rules')).status).toBe(200);
    expect((await doctor.get('/billing/tax-rules')).status).toBe(200);
    expect((await nurse.get('/billing/tax-rules')).status).toBe(403);
    expect((await hr.get('/billing/tax-rules')).status).toBe(403);
  });

  it('refuses an overlapping version; an approved rule is never deleted or changed', async () => {
    const draft = await owner.post('/billing/tax-rules', {
      category: 'pharmacy',
      ratePercent: '28',
      effectiveFrom: '2024-01-01',
      sourceReference: 'Test rate',
    });
    const overlap = await owner.post(`/billing/tax-rules/${draft.body.id}/approve`);
    expect(overlap.status).toBe(409);
    expect(overlap.body.error.code).toBe('RULE_OVERLAP');
    expect((await owner.del(`/billing/tax-rules/${draft.body.id}`)).status).toBe(204);

    const approvedDelete = await owner.del(`/billing/tax-rules/${rules.other.id}`);
    expect(approvedDelete.status).toBe(409);
    expect(approvedDelete.body.error.code).toBe('RULE_APPROVED');
    await expect(
      sys(db, (x) => x('tax_rules').where({ id: rules.other.id }).update({ rate_percent: '5' })),
    ).rejects.toThrow(/immutable/);
    const bad = await owner.post('/billing/tax-rules', {
      category: 'other',
      ratePercent: '101',
      effectiveFrom: '2030-01-01',
      sourceReference: 'Test rate',
    });
    expect(bad.status).toBe(400);
  });
});

describe('bills and lines', () => {
  let bill;

  it('opens one draft bill per patient and branch, numbered per organization', async () => {
    const res = await openBill(reception, patients[0]);
    expect(res.status).toBe(201);
    bill = res.body;
    expect(bill).toMatchObject({ status: 'draft', totalAmount: '0.00', lines: [] });
    expect(bill.billNumber).toMatch(/^BILL-\d{6}$/);
    const again = await openBill(manager, patients[0]);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('OPEN_BILL_EXISTS');
    expect(again.body.error.details.billId).toBe(bill.id);
    const second = await openBill(reception, patients[1]);
    expect(Number(second.body.billNumber.slice(5))).toBe(Number(bill.billNumber.slice(5)) + 1);
  });

  it('looks up the tax rule by category and service date and snapshots its rate', async () => {
    const consult = await addLine(reception, bill.id, {
      category: 'consultation',
      description: 'OPD consultation',
      unitPrice: '500',
    });
    expect(consult.status).toBe(201);
    const pharmacy = await addLine(reception, bill.id, {
      category: 'pharmacy',
      description: 'Paracetamol 500 mg strip',
      quantity: '3',
      unitPrice: '33.33',
    });
    expect(pharmacy.status).toBe(201);
    const old = await addLine(reception, bill.id, {
      category: 'pharmacy',
      description: 'Cough syrup (late entry)',
      quantity: 1,
      unitPrice: 100,
      serviceDate: '2020-06-01',
    });
    expect(old.status).toBe(201);
    const lines = old.body.lines;
    expect(lines.map((l) => [l.category, l.taxRatePercent, l.taxAmount, l.lineTotal])).toEqual([
      ['consultation', '0.00', '0.00', '500.00'],
      ['pharmacy', '5.00', '5.00', '104.99'], // 99.99 × 5 % = 4.9995 → 5.00
      ['pharmacy', '12.00', '12.00', '112.00'],
    ]);
    expect(lines[1].taxRuleId).toBe(rules.pharmacy.id);
    expect(lines[2].taxRuleId).toBe(rules.pharmacyOld.id);
    expect(old.body).toMatchObject({
      subtotalAmount: '699.99',
      taxAmount: '17.00',
      totalAmount: '716.99',
      balanceAmount: '716.99',
    });
    expect(old.body.taxSummary).toEqual([
      { ratePercent: '0.00', taxableAmount: '500.00', taxAmount: '0.00' },
      { ratePercent: '5.00', taxableAmount: '99.99', taxAmount: '5.00' },
      { ratePercent: '12.00', taxableAmount: '100.00', taxAmount: '12.00' },
    ]);
  });

  it('a rate change later never alters a line already billed', async () => {
    const yesterday = addDays(today(), -1);
    const ended = await owner.post(`/billing/tax-rules/${rules.pharmacy.id}/end`, {
      effectiveTo: yesterday,
    });
    expect(ended.status).toBe(200);
    rules.pharmacyNew = await rule(owner, 'pharmacy', '18', today());
    const res = await addLine(reception, bill.id, {
      category: 'pharmacy',
      description: 'Bandage roll',
      unitPrice: '50',
    });
    const rates = res.body.lines.map((l) => l.taxRatePercent);
    expect(rates).toEqual(['0.00', '5.00', '12.00', '18.00']);
    const stored = await sys(db, (x) =>
      x('bill_line_items').where({ bill_id: bill.id }).orderBy('created_at').pluck('tax_amount'),
    );
    expect(stored).toEqual(['0.00', '5.00', '12.00', '9.00']);
  });

  it('no approved rule for the category and date: 422 TAX_RULE_MISSING (drafts never apply)', async () => {
    await owner.post('/billing/tax-rules', {
      category: 'procedure',
      ratePercent: '5',
      effectiveFrom: '2020-01-01',
      sourceReference: 'Test draft, not approved',
    });
    const res = await addLine(reception, bill.id, {
      category: 'procedure',
      description: 'Dressing',
      unitPrice: '300',
    });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('TAX_RULE_MISSING');
    const before = await addLine(reception, bill.id, {
      category: 'pharmacy',
      description: 'Before any rule',
      unitPrice: '10',
      serviceDate: '2019-12-31',
    });
    expect(before.status).toBe(422);
    const future = await addLine(reception, bill.id, {
      category: 'consultation',
      description: 'Tomorrow',
      unitPrice: '10',
      serviceDate: addDays(today(), 1),
    });
    expect(future.status).toBe(400);
    const badMoney = await addLine(reception, bill.id, {
      category: 'consultation',
      description: 'Bad amount',
      unitPrice: '10.005',
    });
    expect(badMoney.status).toBe(400);
  });

  it('a negative adjustment line and line removal work only on a draft', async () => {
    const adj = await addLine(reception, bill.id, {
      category: 'consultation',
      description: 'Discount on consultation',
      unitPrice: '-100',
    });
    expect(adj.status).toBe(201);
    expect(adj.body.totalAmount).toBe('675.99');
    const adjLine = adj.body.lines.at(-1);
    const removed = await reception.del(`/billing/bills/${bill.id}/lines/${adjLine.id}`);
    expect(removed.status).toBe(200);
    expect(removed.body.totalAmount).toBe('775.99');
    expect(removed.body.lines).toHaveLength(4);
  });

  it('a finalized bill is immutable (API and database)', async () => {
    const done = await manager.post(`/billing/bills/${bill.id}/finalize`);
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ status: 'finalized', totalAmount: '775.99' });
    expect(done.body.finalizedAt).toBeTruthy();

    const more = await addLine(reception, bill.id, {
      category: 'consultation',
      description: 'Late',
      unitPrice: '1',
    });
    expect(more.status).toBe(409);
    expect(more.body.error.code).toBe('BILL_NOT_DRAFT');
    const lineId = done.body.lines[0].id;
    const del = await reception.del(`/billing/bills/${bill.id}/lines/${lineId}`);
    expect(del.status).toBe(409);
    const again = await manager.post(`/billing/bills/${bill.id}/finalize`);
    expect(again.body.error.code).toBe('BILL_NOT_DRAFT');

    await expect(
      sys(db, (x) => x('bill_line_items').where({ id: lineId }).update({ unit_price: '1' })),
    ).rejects.toThrow(/never edited/);
    await expect(
      sys(db, (x) => x('bill_line_items').where({ id: lineId }).delete()),
    ).rejects.toThrow(/only while the bill is a draft/);
    const reread = await doctor.get(`/billing/bills/${bill.id}`);
    expect(reread.body.totalAmount).toBe('775.99');
    expect(reread.body.lines).toHaveLength(4);
  });

  it('an empty or negative draft cannot be finalized; a draft can be cancelled', async () => {
    const empty = (await openBill(reception, patients[2])).body;
    const res = await reception.post(`/billing/bills/${empty.id}/finalize`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('BILL_EMPTY');
    await addLine(reception, empty.id, {
      category: 'other',
      description: 'Refund adjustment',
      unitPrice: '-10',
    });
    const negative = await reception.post(`/billing/bills/${empty.id}/finalize`);
    expect(negative.body.error.code).toBe('BILL_TOTAL_NEGATIVE');

    expect((await reception.post(`/billing/bills/${empty.id}/cancel`, {})).status).toBe(400);
    const cancelled = await reception.post(`/billing/bills/${empty.id}/cancel`, {
      reason: 'Opened by mistake',
    });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body).toMatchObject({
      status: 'cancelled',
      cancelReason: 'Opened by mistake',
    });
    // A new draft can be opened once the old one is cancelled.
    expect((await openBill(reception, patients[2])).status).toBe(201);
  });
});

describe('payments', () => {
  it('only on a finalized bill, with a key, never above the balance, idempotent', async () => {
    const draft = (await openBill(reception, patients[3])).body;
    const early = await pay(reception, draft.id, '10');
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('BILL_NOT_PAYABLE');

    const bill = await finalizedBill(patients[4], '1000');
    const noKey = await reception.post(`/billing/bills/${bill.id}/payments`, {
      amount: '10',
      method: 'cash',
    });
    expect(noKey.status).toBe(400);
    expect(noKey.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    const over = await pay(reception, bill.id, '1000.01');
    expect(over.status).toBe(409);
    expect(over.body.error.code).toBe('OVERPAYMENT');

    const k = key();
    const first = await pay(reception, bill.id, '400', k, 'upi');
    expect(first.status).toBe(201);
    expect(first.body.bill).toMatchObject({
      status: 'partially_paid',
      paidAmount: '400.00',
      balanceAmount: '600.00',
    });
    expect(first.body.payment).toMatchObject({ amount: '400.00', method: 'upi' });
    const retry = await pay(reception, bill.id, '400', k, 'upi');
    expect(retry.status).toBe(200);
    expect(retry.body.payment.id).toBe(first.body.payment.id);
    expect(retry.body.bill.paidAmount).toBe('400.00');
    const reused = await pay(reception, bill.id, '500', k, 'upi');
    expect(reused.status).toBe(409);
    expect(reused.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    const rest = await pay(manager, bill.id, '600.00');
    expect(rest.status).toBe(201);
    expect(rest.body.bill).toMatchObject({ status: 'paid', balanceAmount: '0.00' });
    expect(rest.body.bill.payments).toHaveLength(2);
    const after = await pay(reception, bill.id, '1');
    expect(after.body.error.code).toBe('BILL_NOT_PAYABLE');
    const cancel = await reception.post(`/billing/bills/${bill.id}/cancel`, { reason: 'Mistake' });
    expect(cancel.status).toBe(409);
    expect(cancel.body.error.code).toBe('BILL_HAS_PAYMENTS');

    await expect(
      sys(db, (x) => x('bill_payments').where({ bill_id: bill.id }).update({ amount: '1' })),
    ).rejects.toThrow(/append-only/);
  });

  it('parallel payments never take more than the bill total', async () => {
    const bill = await finalizedBill(patients[5], '1000');
    const results = await Promise.all([
      pay(reception, bill.id, '400'),
      pay(manager, bill.id, '400'),
      pay(owner, bill.id, '400'),
      pay(reception, bill.id, '400'),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 201, 409, 409]);
    for (const r of results.filter((x) => x.status === 409)) {
      expect(r.body.error.code).toBe('OVERPAYMENT');
    }
    const row = await sys(db, (x) => x('patient_bills').where({ id: bill.id }).first());
    expect(row).toMatchObject({ paid_amount: '800.00', status: 'partially_paid' });
    const sum = await sys(db, (x) =>
      x('bill_payments').where({ bill_id: bill.id }).sum({ s: 'amount' }).first(),
    );
    expect(sum.s).toBe('800.00');
  });

  it('a parallel retry with the same key records one payment', async () => {
    const bill = await finalizedBill(patients[6], '300');
    const k = key();
    const results = await Promise.all([
      pay(reception, bill.id, '300', k),
      pay(reception, bill.id, '300', k),
      pay(reception, bill.id, '300', k),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 200, 201]);
    expect(new Set(results.map((r) => r.body.payment.id)).size).toBe(1);
    const rows = await sys(db, (x) => x('bill_payments').where({ bill_id: bill.id }));
    expect(rows).toHaveLength(1);
    expect(results[0].body.bill.status).toBe('paid');
  });
});

describe('permissions', () => {
  it('doctors read bills; nurses and HR see nothing; only billing.pay takes money', async () => {
    const bill = await finalizedBill(patients[7], '200');
    expect((await doctor.get('/billing/bills')).status).toBe(200);
    expect((await doctor.get(`/billing/bills/${bill.id}`)).status).toBe(200);
    expect((await openBill(doctor, patients[8])).status).toBe(403);
    expect((await pay(doctor, bill.id, '10')).status).toBe(403);
    expect(
      (await doctor.post(`/billing/bills/${bill.id}/cancel`, { reason: 'x y z' })).status,
    ).toBe(403);
    expect((await nurse.get('/billing/bills')).status).toBe(403);
    expect((await nurse.get(`/billing/bills/${bill.id}`)).status).toBe(403);
    expect((await hr.get('/billing/bills')).status).toBe(403);
    expect((await pay(hr, bill.id, '10')).status).toBe(403);
    const paid = await sys(db, (x) =>
      x('patient_bills').where({ id: bill.id }).first('paid_amount'),
    );
    expect(paid.paid_amount).toBe('0.00');
  });
});

describe('admissions and other modules', () => {
  it('a bill linked to an admission takes its branch and visit', async () => {
    const ward = await owner.post('/ipd/wards', {
      branchId: t.branch.id,
      name: 'General Ward',
      wardType: 'general',
    });
    const beds = await owner.post('/ipd/beds', { wardId: ward.body.id, bedCodes: ['B01'] });
    const admission = await reception.post('/ipd/admissions', {
      patientId: patients[9].id,
      bedId: beds.body.data[0].id,
    });
    expect(admission.status).toBe(201);
    const wrong = await reception.post('/billing/bills', {
      patientId: patients[10].id,
      admissionId: admission.body.id,
    });
    expect(wrong.status).toBe(400);
    const res = await reception.post('/billing/bills', {
      patientId: patients[9].id,
      admissionId: admission.body.id,
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      branch: { id: t.branch.id },
      encounterId: admission.body.encounterId,
      admission: { id: admission.body.id, status: 'admitted', bedCode: 'B01' },
    });
    const bed = await addLine(reception, res.body.id, {
      category: 'bed',
      description: 'General ward bed (per day)',
      quantity: '2',
      unitPrice: '1500',
    });
    expect(bed.body.totalAmount).toBe('3000.00');
    const listed = await reception.get(`/billing/bills?admissionId=${admission.body.id}`);
    expect(listed.body.data.map((b) => b.id)).toEqual([res.body.id]);
    const search = await reception.get(`/billing/bills?q=${res.body.billNumber}`);
    expect(search.body.data.map((b) => b.id)).toEqual([res.body.id]);
  });

  it('addLineToOpenBill opens or reuses the draft and bills a source once', async () => {
    const org = t.organization.id;
    const charge = (sourceRef) =>
      withTenant(db, org, (trx) =>
        addLineToOpenBill(trx, {
          organizationId: org,
          branchId: t.branch.id,
          patientId: patients[11].id,
          category: 'pharmacy',
          description: 'Amoxicillin 250 mg × 10',
          qty: '10',
          unitPrice: '4.50',
          actorUserId: t.owner.id,
          sourceRef,
        }),
      );
    const [a, b] = await Promise.all([
      charge(`pharmacy_dispense:${randomUUID()}`),
      charge(`pharmacy_dispense:${randomUUID()}`),
    ]);
    expect(a.billId).toBe(b.billId);
    const ref = `pharmacy_dispense:${randomUUID()}`;
    const c = await charge(ref);
    const again = await charge(ref);
    expect(again).toMatchObject({ billId: c.billId, lineId: c.lineId, replayed: true });
    const bill = (await reception.get(`/billing/bills/${a.billId}`)).body;
    expect(bill.status).toBe('draft');
    expect(bill.lines).toHaveLength(3);
    // 10 × 4.50 = 45.00 at the pharmacy rule in force today (18 % test rate) = 8.10 tax.
    expect(bill.lines[0]).toMatchObject({ taxableAmount: '45.00', taxAmount: '8.10' });
    const drafts = await sys(db, (x) =>
      x('patient_bills').where({ patient_id: patients[11].id, status: 'draft' }),
    );
    expect(drafts).toHaveLength(1);
    await expect(
      withTenant(db, org, (trx) =>
        addLineToOpenBill(trx, {
          organizationId: org,
          branchId: t.branch.id,
          patientId: patients[12].id,
          category: 'procedure',
          description: 'No rule for this',
          qty: 1,
          unitPrice: '10',
          actorUserId: t.owner.id,
        }),
      ),
    ).rejects.toMatchObject({ status: 422, code: 'TAX_RULE_MISSING' });
    // The failed charge opened nothing (rolled back).
    expect(
      await sys(db, (x) => x('patient_bills').where({ patient_id: patients[12].id }).first()),
    ).toBeUndefined();
  });
});

describe('isolation and scope', () => {
  it('another organization cannot see or act on these bills and rules', async () => {
    const mine = (await owner.get('/billing/bills')).body.data;
    expect(mine.length).toBeGreaterThan(3);
    const open = mine.find((b) => b.status === 'draft');
    const payable = mine.find((b) => b.status === 'partially_paid');
    expect((await otherOwner.get('/billing/bills')).body.data).toHaveLength(0);
    expect((await otherOwner.get('/billing/tax-rules')).body.data).toHaveLength(0);
    expect((await otherOwner.get(`/billing/bills/${open.id}`)).status).toBe(404);
    expect(
      (
        await addLine(otherOwner, open.id, {
          category: 'other',
          description: 'Cross tenant',
          unitPrice: '1',
        })
      ).status,
    ).toBe(404);
    expect((await otherOwner.post(`/billing/bills/${open.id}/finalize`)).status).toBe(404);
    expect(
      (await otherOwner.post(`/billing/bills/${open.id}/cancel`, { reason: 'Not mine' })).status,
    ).toBe(404);
    expect((await pay(otherOwner, payable.id, '1')).status).toBe(404);
    expect((await otherOwner.post(`/billing/tax-rules/${rules.other.id}/approve`)).status).toBe(
      404,
    );
    expect((await otherOwner.del(`/billing/tax-rules/${rules.other.id}`)).status).toBe(404);
    const theirs = await otherOwner.post('/billing/bills', {
      patientId: patients[13].id,
      branchId: other.branch.id,
    });
    expect(theirs.status).toBe(404);
    const row = await sys(db, (x) => x('patient_bills').where({ id: payable.id }).first());
    expect(row.paid_amount).toBe('800.00');
  });

  it('staff limited to another branch see none of this branch', async () => {
    const [branch] = await sys(db, (x) =>
      x('branches')
        .insert({ organization_id: t.organization.id, name: 'East Wing', code: 'EAST' })
        .returning('*'),
    );
    const scoped = await as(
      t.organization.id,
      [{ role: 'receptionist', branchId: branch.id }],
      'r2',
    );
    const mine = (await owner.get('/billing/bills?status=draft')).body.data;
    expect((await scoped.get('/billing/bills')).body.data).toHaveLength(0);
    expect((await scoped.get(`/billing/bills/${mine[0].id}`)).status).toBe(404);
    expect((await openBill(scoped, patients[13])).status).toBe(400);
  });
});

describe('product gate', () => {
  it('cancelled Suntek-OPR hides billing (404); suspended makes it read-only (403)', async () => {
    const g = await createTenant(db, 'billgate');
    const gOwner = api((await login(app, g.owner.email)).token);
    expect((await gOwner.get('/billing/bills')).status).toBe(200);
    const setOps = (status) =>
      sys(db, async (x) => {
        const product = await x('products').where({ code: 'SUNTEK_OPS' }).first('id');
        await x('organization_subscriptions')
          .where({ organization_id: g.organization.id, product_id: product.id })
          .update({ status });
      });
    const draft = {
      category: 'other',
      ratePercent: '18',
      effectiveFrom: '2020-01-01',
      sourceReference: 'Test rate',
    };
    await setOps('suspended');
    expect((await gOwner.get('/billing/tax-rules')).status).toBe(200);
    const blocked = await gOwner.post('/billing/tax-rules', draft);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PRODUCT_READ_ONLY');

    await setOps('cancelled');
    expect((await gOwner.get('/billing/bills')).status).toBe(404);
    expect((await gOwner.post('/billing/tax-rules', draft)).status).toBe(404);
  });

  it('the billing module is active in the product catalog', async () => {
    const row = await sys(db, (x) =>
      x('product_modules as m')
        .join('products as p', 'p.id', 'm.product_id')
        .where({ 'p.code': 'SUNTEK_OPS', 'm.code': 'billing' })
        .first('m.status'),
    );
    expect(row.status).toBe('active');
  });
});
