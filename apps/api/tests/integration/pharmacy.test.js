import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';
import { addDays, localParts } from '../../src/core/time.js';

// HMS P4: pharmacy stock and dispensing. Fictional medicines and people only. The 12 % pharmacy
// rate here is a test input, not a real GST rate.
const { app, db } = setupTestApp();

const api = (token) => ({
  get: (url) => request(app).get(`/api/v1${url}`).set(bearer(token)),
  post: (url, body = {}, headers = {}) =>
    request(app).post(`/api/v1${url}`).set(bearer(token)).set(headers).send(body),
  patch: (url, body = {}) => request(app).patch(`/api/v1${url}`).set(bearer(token)).send(body),
});
const as = async (orgId, roles, label) =>
  api((await login(app, (await addUser(db, orgId, roles, label)).email)).token);
const key = () => `disp-${randomUUID()}`;
const today = () => localParts(new Date(), 'Asia/Kolkata').date;
const inDays = (n) => addDays(today(), n);

let t;
let other;
let owner;
let pharmacist;
let manager;
let reception;
let doctor;
let nurse;
let hr;
let labTech;
let otherOwner;
const patients = [];

async function makePatients(orgId, n, prefix = 'PH') {
  return sys(db, (x) =>
    x('patients')
      .insert(
        Array.from({ length: n }, (_, i) => ({
          organization_id: orgId,
          patient_number: `${prefix}-${randomUUID().slice(0, 8).toUpperCase()}`,
          full_name: `Pharmacy Patient ${i + 1}`,
          registration_source: 'reception',
        })),
      )
      .returning('*'),
  );
}

async function approvePharmacyRule(who) {
  const made = await who.post('/billing/tax-rules', {
    category: 'pharmacy',
    ratePercent: '12',
    effectiveFrom: '2020-01-01',
    sourceReference: 'Test rate for automated tests',
  });
  expect(made.status).toBe(201);
  expect((await who.post(`/billing/tax-rules/${made.body.id}/approve`)).status).toBe(200);
}

const newItem = async (who, branchId, extra = {}) => {
  const res = await who.post('/pharmacy/items', {
    branchId,
    name: `Medicine ${randomUUID().slice(0, 6)}`,
    genericName: 'Testamol',
    form: 'tablet',
    strength: '500 mg',
    unit: 'tablet',
    reorderLevel: 10,
    salePrice: '10.00',
    ...extra,
  });
  expect(res.status).toBe(201);
  return res.body;
};
const receive = (who, itemId, batchNo, quantity, expiryDate = inDays(365), headers = {}) =>
  who.post(`/pharmacy/items/${itemId}/batches`, { batchNo, expiryDate, quantity }, headers);
const dispense = (who, patient, item, quantity, k = key()) =>
  who.post(
    '/pharmacy/dispenses',
    { patientId: patient.id, itemId: item.id, quantity },
    { 'Idempotency-Key': k },
  );

/** An expired batch cannot be received through the API; tests put one in place directly. */
async function expiredBatch(orgId, item, batchNo, qty, expiryDate = inDays(-5)) {
  return sys(db, async (x) => {
    const [batch] = await x('inventory_batches')
      .insert({
        organization_id: orgId,
        branch_id: item.branch.id,
        item_id: item.id,
        batch_no: batchNo,
        expiry_date: expiryDate,
        qty_received: qty,
        qty_on_hand: qty,
        received_at: '2025-01-01T00:00:00Z',
      })
      .returning('*');
    const user = await x('users').where({ organization_id: orgId }).first('id');
    await x('inventory_movements').insert({
      organization_id: orgId,
      branch_id: item.branch.id,
      item_id: item.id,
      batch_id: batch.id,
      movement_type: 'receive',
      qty_change: qty,
      qty_after: qty,
      actor_user_id: user.id,
    });
    return batch;
  });
}

const batchRows = (itemId) =>
  sys(db, (x) => x('inventory_batches').where({ item_id: itemId }).orderBy('expiry_date'));

beforeAll(async () => {
  t = await createTenant(db, 'pharm');
  other = await createTenant(db, 'pharmb');
  owner = api((await login(app, t.owner.email)).token);
  otherOwner = api((await login(app, other.owner.email)).token);
  pharmacist = await as(t.organization.id, ['pharmacist'], 'ph');
  manager = await as(t.organization.id, ['clinic_manager'], 'cm');
  reception = await as(t.organization.id, ['receptionist'], 'rec');
  doctor = await as(t.organization.id, ['doctor'], 'doc');
  nurse = await as(t.organization.id, ['nurse'], 'nurse');
  hr = await as(t.organization.id, ['hr_manager'], 'hr');
  labTech = await as(t.organization.id, ['lab_technician'], 'lab');
  patients.push(...(await makePatients(t.organization.id, 12)));
  await approvePharmacyRule(owner);
});
afterAll(() => db.destroy());

describe('items and stock', () => {
  it('a pharmacist adds items and receives batches; the ledger records each receipt', async () => {
    const item = await newItem(pharmacist, t.branch.id, { name: 'Paracetamol', salePrice: '2.50' });
    expect(item).toMatchObject({
      name: 'Paracetamol',
      strength: '500 mg',
      salePrice: '2.50',
      totalQty: 0,
      stockLevel: 'out',
      active: true,
    });
    const dup = await pharmacist.post('/pharmacy/items', {
      branchId: t.branch.id,
      name: 'paracetamol',
      strength: '500 MG',
      salePrice: '3',
    });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('ITEM_EXISTS');

    const got = await receive(pharmacist, item.id, 'PCM-001', 40, inDays(300));
    expect(got.status).toBe(201);
    expect(got.body.item).toMatchObject({ totalQty: 40, usableQty: 40, stockLevel: 'ok' });
    expect(got.body.item.batches).toHaveLength(1);
    expect((await receive(pharmacist, item.id, 'pcm-001', 5)).body.error.code).toBe('BATCH_EXISTS');
    const stale = await receive(pharmacist, item.id, 'PCM-OLD', 5, today());
    expect(stale.status).toBe(400);

    const ledger = await pharmacist.get(`/pharmacy/items/${item.id}/movements`);
    expect(ledger.body.data).toEqual([
      expect.objectContaining({ type: 'receive', qtyChange: 40, qtyAfter: 40 }),
    ]);
  });

  it('receiving with an Idempotency-Key happens once', async () => {
    const item = await newItem(pharmacist, t.branch.id);
    const k = { 'Idempotency-Key': key() };
    const first = await receive(pharmacist, item.id, 'IDEM-1', 20, inDays(200), k);
    const again = await receive(pharmacist, item.id, 'IDEM-1', 20, inDays(200), k);
    expect([first.status, again.status]).toEqual([201, 200]);
    expect(again.body.batchId).toBe(first.body.batchId);
    expect(await batchRows(item.id)).toHaveLength(1);
  });

  it('adjustments need a reason and never take a batch below zero', async () => {
    const item = await newItem(pharmacist, t.branch.id);
    const batchId = (await receive(pharmacist, item.id, 'ADJ-1', 6)).body.batchId;
    expect(
      (await pharmacist.post(`/pharmacy/batches/${batchId}/adjust`, { change: -2 })).status,
    ).toBe(400);
    const neg = await pharmacist.post(`/pharmacy/batches/${batchId}/adjust`, {
      change: -7,
      reason: 'Stock count',
    });
    expect(neg.status).toBe(409);
    expect(neg.body.error.code).toBe('INSUFFICIENT_STOCK');
    const ok = await pharmacist.post(`/pharmacy/batches/${batchId}/adjust`, {
      change: -6,
      reason: 'Strips damaged',
    });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ totalQty: 0, stockLevel: 'out' });
    const up = await manager.post(`/pharmacy/batches/${batchId}/adjust`, {
      change: 3,
      reason: 'Found in second shelf',
    });
    expect(up.body.totalQty).toBe(3);
    const [row] = await batchRows(item.id);
    expect(row.qty_on_hand).toBe(3);
  });

  it('only an expired batch is written off as expired', async () => {
    const item = await newItem(pharmacist, t.branch.id);
    const fresh = (await receive(pharmacist, item.id, 'EXP-OK', 5)).body.batchId;
    const old = await expiredBatch(t.organization.id, item, 'EXP-OLD', 9);
    const early = await pharmacist.post(`/pharmacy/batches/${fresh}/expire`, {});
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('BATCH_NOT_EXPIRED');
    const done = await pharmacist.post(`/pharmacy/batches/${old.id}/expire`, {
      reason: 'Past expiry, sent for disposal',
    });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ totalQty: 5, expiredQty: 0 });
    const again = await pharmacist.post(`/pharmacy/batches/${old.id}/expire`, {});
    expect(again.body.error.code).toBe('NOTHING_TO_EXPIRE');
    const ledger = (await pharmacist.get(`/pharmacy/items/${item.id}/movements`)).body.data;
    expect(ledger[0]).toMatchObject({ type: 'expire', qtyChange: -9, qtyAfter: 0 });
  });

  it('item details can change; a manager switches an item off', async () => {
    const item = await newItem(pharmacist, t.branch.id);
    const res = await pharmacist.patch(`/pharmacy/items/${item.id}`, {
      salePrice: '12.75',
      reorderLevel: 25,
    });
    expect(res.body).toMatchObject({ salePrice: '12.75', reorderLevel: 25 });
    const off = await manager.patch(`/pharmacy/items/${item.id}`, { active: false });
    expect(off.body.active).toBe(false);
    expect((await receive(pharmacist, item.id, 'OFF-1', 5)).body.error.code).toBe('ITEM_INACTIVE');
  });
});

describe('dispensing', () => {
  it('dispenses to a patient and puts a pharmacy line with 12 % GST on the open bill', async () => {
    const item = await newItem(pharmacist, t.branch.id, {
      name: 'Amoxicillin',
      salePrice: '10.00',
    });
    await receive(pharmacist, item.id, 'AMX-1', 30);
    const res = await dispense(pharmacist, patients[0], item, 5);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      quantity: 5,
      unitPrice: '10.00',
      patient: { id: patients[0].id },
      item: { id: item.id, name: 'Amoxicillin' },
      bill: {
        billNumber: expect.stringMatching(/^BILL-\d{6}$/),
        status: 'draft',
        taxRatePercent: '12.00',
        taxAmount: '6.00',
        lineTotal: '56.00',
      },
      batches: [expect.objectContaining({ batchNo: 'AMX-1', qty: 5 })],
    });
    const bill = (await owner.get(`/billing/bills/${res.body.bill.id}`)).body;
    expect(bill.lines).toEqual([
      expect.objectContaining({
        category: 'pharmacy',
        description: 'Amoxicillin 500 mg',
        quantity: '5.00',
        unitPrice: '10.00',
        taxableAmount: '50.00',
        taxRatePercent: '12.00',
        taxAmount: '6.00',
        lineTotal: '56.00',
      }),
    ]);
    expect(bill.totalAmount).toBe('56.00');
    // A second dispense to the same patient goes on the same open bill.
    const second = await dispense(pharmacist, patients[0], item, 1);
    expect(second.body.bill.id).toBe(res.body.bill.id);
    expect((await batchRows(item.id))[0].qty_on_hand).toBe(24);
    const listed = await nurse.get(`/pharmacy/dispenses?patientId=${patients[0].id}`);
    expect(listed.body.data.map((d) => d.id).sort()).toEqual([res.body.id, second.body.id].sort());
  });

  it('uses the batch that expires first and never an expired one', async () => {
    const item = await newItem(pharmacist, t.branch.id);
    const old = await expiredBatch(t.organization.id, item, 'OLD-1', 100);
    await receive(pharmacist, item.id, 'LATE-1', 50, inDays(400));
    await receive(pharmacist, item.id, 'SOON-1', 8, inDays(30));
    const res = await dispense(pharmacist, patients[1], item, 12);
    expect(res.status).toBe(201);
    expect(res.body.batches.map((b) => [b.batchNo, b.qty])).toEqual([
      ['SOON-1', 8],
      ['LATE-1', 4],
    ]);
    const rows = await batchRows(item.id);
    expect(rows.map((b) => [b.batch_no, b.qty_on_hand])).toEqual([
      ['OLD-1', 100],
      ['SOON-1', 0],
      ['LATE-1', 46],
    ]);
    // 46 in date: asking for 47 is refused although 146 are on the shelf.
    const short = await dispense(pharmacist, patients[1], item, 47);
    expect(short.status).toBe(409);
    expect(short.body.error).toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      details: { available: 46, requested: 47 },
    });
    expect((await batchRows(item.id)).find((b) => b.id === old.id).qty_on_hand).toBe(100);
    // The ledger adds up to what is on hand, batch by batch.
    const sums = await sys(db, (x) =>
      x('inventory_movements')
        .where({ item_id: item.id })
        .groupBy('batch_id')
        .select('batch_id', x.raw('sum(qty_change)::int AS s')),
    );
    for (const b of await batchRows(item.id)) {
      expect(sums.find((s) => s.batch_id === b.id).s).toBe(b.qty_on_hand);
    }
  });

  it('needs an Idempotency-Key; the same key returns the first dispense', async () => {
    const item = await newItem(pharmacist, t.branch.id);
    await receive(pharmacist, item.id, 'IDK-1', 20);
    const missing = await pharmacist.post('/pharmacy/dispenses', {
      patientId: patients[2].id,
      itemId: item.id,
      quantity: 1,
    });
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    const k = key();
    const first = await dispense(pharmacist, patients[2], item, 3, k);
    const again = await dispense(pharmacist, patients[2], item, 3, k);
    expect([first.status, again.status]).toEqual([201, 200]);
    expect(again.body.id).toBe(first.body.id);
    const reused = await dispense(pharmacist, patients[2], item, 4, k);
    expect(reused.status).toBe(409);
    expect(reused.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect((await batchRows(item.id))[0].qty_on_hand).toBe(17);
    const lines = await sys(db, (x) =>
      x('bill_line_items').where({ bill_id: first.body.bill.id, category: 'pharmacy' }),
    );
    expect(lines).toHaveLength(1);
  });

  it('parallel dispenses never take more than is in stock', async () => {
    const item = await newItem(pharmacist, t.branch.id);
    await receive(pharmacist, item.id, 'PAR-1', 4, inDays(100));
    await receive(pharmacist, item.id, 'PAR-2', 6, inDays(200));
    const results = await Promise.all(
      [3, 4, 5, 6, 7].map((i) => dispense(i % 2 ? pharmacist : manager, patients[i], item, 3)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 201, 201, 409, 409]);
    const rows = await batchRows(item.id);
    expect(rows.reduce((s, b) => s + b.qty_on_hand, 0)).toBe(1);
    const moved = await sys(db, (x) =>
      x('inventory_movements')
        .where({ item_id: item.id, movement_type: 'dispense' })
        .sum({ s: 'qty_change' })
        .first(),
    );
    expect(Number(moved.s)).toBe(-9);
  });

  it('a parallel retry with one key dispenses once', async () => {
    const item = await newItem(pharmacist, t.branch.id);
    await receive(pharmacist, item.id, 'RTY-1', 10);
    const k = key();
    const results = await Promise.all(
      [1, 2, 3].map(() => dispense(pharmacist, patients[8], item, 2, k)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 200, 201]);
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    expect((await batchRows(item.id))[0].qty_on_hand).toBe(8);
  });

  it('without an approved pharmacy tax rule nothing is dispensed (stock and bill roll back)', async () => {
    const n = await createTenant(db, 'pharmnotax');
    const nOwner = api((await login(app, n.owner.email)).token);
    const [patient] = await makePatients(n.organization.id, 1, 'NT');
    const item = await newItem(nOwner, n.branch.id);
    await receive(nOwner, item.id, 'NT-1', 10);
    const res = await dispense(nOwner, patient, item, 2);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('TAX_RULE_MISSING');
    expect((await batchRows(item.id))[0].qty_on_hand).toBe(10);
    const counts = await sys(db, async (x) => ({
      dispenses: (await x('pharmacy_dispenses').where({ organization_id: n.organization.id }))
        .length,
      movements: (await x('inventory_movements').where({ item_id: item.id })).length,
      bills: (await x('patient_bills').where({ organization_id: n.organization.id })).length,
    }));
    expect(counts).toEqual({ dispenses: 0, movements: 1, bills: 0 });
  });

  it('the stock ledger and dispenses are append-only in the database', async () => {
    const [m] = await sys(db, (x) => x('inventory_movements').limit(1));
    await expect(
      sys(db, (x) => x('inventory_movements').where({ id: m.id }).update({ qty_change: 1 })),
    ).rejects.toThrow(/append-only/);
    await expect(
      sys(db, (x) => x('inventory_movements').where({ id: m.id }).delete()),
    ).rejects.toThrow(/append-only/);
    const [d] = await sys(db, (x) => x('pharmacy_dispenses').limit(1));
    await expect(
      sys(db, (x) => x('pharmacy_dispenses').where({ id: d.id }).update({ quantity: 99 })),
    ).rejects.toThrow(/append-only/);
    await expect(
      sys(db, (x) => x('inventory_batches').where({ id: m.batch_id }).update({ qty_on_hand: -1 })),
    ).rejects.toThrow(/check/i);
  });
});

describe('reports', () => {
  it('low stock, expiring and expired batches, and list filters', async () => {
    const low = await newItem(pharmacist, t.branch.id, { name: 'Low Item', reorderLevel: 20 });
    await receive(pharmacist, low.id, 'LOW-1', 5, inDays(300));
    const soon = await newItem(pharmacist, t.branch.id, { name: 'Soon Item', reorderLevel: 1 });
    await receive(pharmacist, soon.id, 'SOON-9', 30, inDays(20));
    const gone = await newItem(pharmacist, t.branch.id, { name: 'Gone Item', reorderLevel: 0 });
    await expiredBatch(t.organization.id, gone, 'GONE-1', 7);

    const alerts = (await nurse.get('/pharmacy/alerts')).body;
    expect(alerts.days).toBe(60);
    expect(alerts.lowStock.map((i) => i.id)).toContain(low.id);
    expect(alerts.lowStock.find((i) => i.id === low.id)).toMatchObject({
      usableQty: 5,
      stockLevel: 'low',
    });
    expect(alerts.expiring.map((b) => b.batchNo)).toContain('SOON-9');
    expect(alerts.expiring.map((b) => b.batchNo)).not.toContain('LOW-1');
    expect(alerts.expired.map((b) => b.batchNo)).toContain('GONE-1');
    expect(
      (await nurse.get('/pharmacy/alerts?days=10')).body.expiring.map((b) => b.batchNo),
    ).not.toContain('SOON-9');

    const lowList = (await doctor.get('/pharmacy/items?status=low')).body.data.map((i) => i.id);
    expect(lowList).toContain(low.id);
    expect(lowList).not.toContain(soon.id);
    const expiring = (await doctor.get('/pharmacy/items?status=expiring')).body.data;
    expect(expiring.find((i) => i.id === soon.id)).toMatchObject({ expiringSoon: true });
    const search = (await doctor.get('/pharmacy/items?q=Soon%20Item')).body.data;
    expect(search.map((i) => i.id)).toEqual([soon.id]);
    const detail = (await doctor.get(`/pharmacy/items/${gone.id}`)).body;
    expect(detail).toMatchObject({ totalQty: 7, usableQty: 0, expiredQty: 7, stockLevel: 'out' });
    expect(detail.batches[0]).toMatchObject({ batchNo: 'GONE-1', expiryStatus: 'expired' });
  });
});

describe('permissions', () => {
  it('reception, HR and lab technicians have no pharmacy; nurses and doctors only read', async () => {
    const item = await newItem(manager, t.branch.id);
    const batchId = (await receive(manager, item.id, 'PRM-1', 10)).body.batchId;
    for (const who of [reception, hr, labTech]) {
      expect((await who.get('/pharmacy/items')).status).toBe(403);
      expect((await who.get('/pharmacy/alerts')).status).toBe(403);
      expect((await dispense(who, patients[9], item, 1)).status).toBe(403);
    }
    for (const who of [nurse, doctor]) {
      expect((await who.get('/pharmacy/items')).status).toBe(200);
      expect((await who.get(`/pharmacy/items/${item.id}`)).status).toBe(200);
      expect((await dispense(who, patients[9], item, 1)).status).toBe(403);
      expect((await receive(who, item.id, 'NOPE-1', 1)).status).toBe(403);
      expect(
        (await who.post(`/pharmacy/batches/${batchId}/adjust`, { change: -1, reason: 'Test' }))
          .status,
      ).toBe(403);
    }
    expect((await batchRows(item.id))[0].qty_on_hand).toBe(10);
  });

  it('a pharmacist finds patients but sees no bills, appointments or HR data', async () => {
    const found = await pharmacist.get(`/patients?q=${encodeURIComponent('Pharmacy Patient')}`);
    expect(found.status).toBe(200);
    expect(found.body.data.length).toBeGreaterThan(0);
    expect((await labTech.get('/patients?q=Pharmacy')).status).toBe(200);
    expect((await pharmacist.get('/billing/bills')).status).toBe(403);
    expect((await pharmacist.get('/appointments')).status).toBe(403);
    expect((await pharmacist.get('/ipd/admissions')).status).toBe(403);
    expect((await pharmacist.get('/hr/employees')).status).toBe(403);
  });
});

describe('isolation and scope', () => {
  it('another organization cannot see or change this pharmacy', async () => {
    const item = await newItem(pharmacist, t.branch.id);
    const batchId = (await receive(pharmacist, item.id, 'ISO-1', 10)).body.batchId;
    expect((await otherOwner.get('/pharmacy/items')).body.data).toHaveLength(0);
    expect((await otherOwner.get('/pharmacy/dispenses')).body.data).toHaveLength(0);
    expect((await otherOwner.get(`/pharmacy/items/${item.id}`)).status).toBe(404);
    expect((await otherOwner.get(`/pharmacy/items/${item.id}/movements`)).status).toBe(404);
    expect((await otherOwner.patch(`/pharmacy/items/${item.id}`, { salePrice: '1' })).status).toBe(
      404,
    );
    expect((await receive(otherOwner, item.id, 'X-1', 5)).status).toBe(404);
    expect(
      (await otherOwner.post(`/pharmacy/batches/${batchId}/adjust`, { change: -5, reason: 'Mine' }))
        .status,
    ).toBe(404);
    expect((await otherOwner.post(`/pharmacy/batches/${batchId}/expire`, {})).status).toBe(404);
    expect((await dispense(otherOwner, patients[10], item, 1)).status).toBe(404);
    expect(
      (
        await otherOwner.post('/pharmacy/items', {
          branchId: t.branch.id,
          name: 'Cross tenant',
          salePrice: '1',
        })
      ).status,
    ).toBe(400);
    // Their own item cannot be dispensed to a patient of this organization.
    await approvePharmacyRule(otherOwner);
    const theirs = await newItem(otherOwner, other.branch.id);
    await receive(otherOwner, theirs.id, 'THEIRS-1', 5);
    expect((await dispense(otherOwner, patients[10], theirs, 1)).status).toBe(404);
    expect((await batchRows(item.id))[0].qty_on_hand).toBe(10);
  });

  it('a pharmacist limited to another branch sees none of this branch', async () => {
    const item = await newItem(pharmacist, t.branch.id);
    const [branch] = await sys(db, (x) =>
      x('branches')
        .insert({ organization_id: t.organization.id, name: 'East Wing', code: 'EASTPH' })
        .returning('*'),
    );
    const scoped = await as(
      t.organization.id,
      [{ role: 'pharmacist', branchId: branch.id }],
      'ph2',
    );
    expect((await scoped.get('/pharmacy/items')).body.data).toHaveLength(0);
    expect((await scoped.get(`/pharmacy/items/${item.id}`)).status).toBe(404);
    expect((await dispense(scoped, patients[11], item, 1)).status).toBe(404);
    expect(
      (
        await scoped.post('/pharmacy/items', {
          branchId: t.branch.id,
          name: 'Not here',
          salePrice: '1',
        })
      ).status,
    ).toBe(400);
  });
});

describe('product gate', () => {
  it('cancelled Suntek-OPR hides the pharmacy (404); suspended makes it read-only (403)', async () => {
    const g = await createTenant(db, 'pharmgate');
    const gOwner = api((await login(app, g.owner.email)).token);
    expect((await gOwner.get('/pharmacy/items')).status).toBe(200);
    const setOps = (status) =>
      sys(db, async (x) => {
        const product = await x('products').where({ code: 'SUNTEK_OPS' }).first('id');
        await x('organization_subscriptions')
          .where({ organization_id: g.organization.id, product_id: product.id })
          .update({ status });
      });
    const body = { branchId: g.branch.id, name: 'Gate Item', salePrice: '1' };
    await setOps('suspended');
    expect((await gOwner.get('/pharmacy/alerts')).status).toBe(200);
    const blocked = await gOwner.post('/pharmacy/items', body);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PRODUCT_READ_ONLY');
    await setOps('cancelled');
    expect((await gOwner.get('/pharmacy/items')).status).toBe(404);
    expect((await gOwner.post('/pharmacy/items', body)).status).toBe(404);
  });

  it('the pharmacy module is active in the product catalog', async () => {
    const row = await sys(db, (x) =>
      x('product_modules as m')
        .join('products as p', 'p.id', 'm.product_id')
        .where({ 'p.code': 'SUNTEK_OPS', 'm.code': 'pharmacy' })
        .first('m.status'),
    );
    expect(row.status).toBe('active');
  });
});
