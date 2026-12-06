import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';

// HMS P5: lab and radiology orders. Fictional tests, ranges and people only. The 0 % diagnostic
// rate here is a test input, not a real GST rate.
const { app, db } = setupTestApp();

const api = (token) => ({
  get: (url) => request(app).get(`/api/v1${url}`).set(bearer(token)),
  post: (url, body = {}, headers = {}) =>
    request(app).post(`/api/v1${url}`).set(bearer(token)).set(headers).send(body),
  put: (url, body = {}) => request(app).put(`/api/v1${url}`).set(bearer(token)).send(body),
  patch: (url, body = {}) => request(app).patch(`/api/v1${url}`).set(bearer(token)).send(body),
});
const as = async (orgId, roles, label) =>
  api((await login(app, (await addUser(db, orgId, roles, label)).email)).token);
const key = () => `lab-${randomUUID()}`;
const code = (prefix) => `${prefix}-${randomUUID().slice(0, 6).toUpperCase()}`;

let t;
let other;
let owner;
let manager;
let reception;
let doctor;
let nurse;
let labTech;
let pharmacist;
let hr;
let otherOwner;
let cbc;
let xray;
const patients = [];

async function makePatients(orgId, n, prefix = 'LB') {
  return sys(db, (x) =>
    x('patients')
      .insert(
        Array.from({ length: n }, (_, i) => ({
          organization_id: orgId,
          patient_number: `${prefix}-${randomUUID().slice(0, 8).toUpperCase()}`,
          full_name: `Lab Patient ${i + 1}`,
          registration_source: 'reception',
        })),
      )
      .returning('*'),
  );
}

async function approveDiagnosticRule(who) {
  const made = await who.post('/billing/tax-rules', {
    category: 'diagnostic',
    ratePercent: '0',
    effectiveFrom: '2020-01-01',
    sourceReference: 'Test rate for automated tests',
  });
  expect(made.status).toBe(201);
  expect((await who.post(`/billing/tax-rules/${made.body.id}/approve`)).status).toBe(200);
}

const labTest = async (who, extra = {}) => {
  const res = await who.post('/lab/tests', {
    code: code('CBC'),
    name: `Complete blood count ${randomUUID().slice(0, 4)}`,
    kind: 'lab',
    sampleType: 'Blood (EDTA)',
    price: '350.00',
    parameters: [
      { name: 'Haemoglobin', unit: 'g/dL', refLow: '13', refHigh: '17', refText: '13.0–17.0' },
      { name: 'Platelets', unit: '10^3/µL', refLow: '150', refHigh: '410' },
      { name: 'Smear', valueType: 'text', refText: 'Normocytic' },
    ],
    ...extra,
  });
  expect(res.status).toBe(201);
  return res.body;
};
const radTest = async (who, extra = {}) => {
  const res = await who.post('/lab/tests', {
    code: code('XR'),
    name: `X-ray chest PA ${randomUUID().slice(0, 4)}`,
    kind: 'radiology',
    modality: 'xray',
    price: '450',
    ...extra,
  });
  expect(res.status).toBe(201);
  return res.body;
};
const order = (who, patient, tests, extra = {}, k = key()) =>
  who.post(
    '/lab/orders',
    {
      patientId: patient.id,
      branchId: t.branch.id,
      testIds: tests.map((x) => x.id),
      ...extra,
    },
    { 'Idempotency-Key': k },
  );
const orderOne = async (who, patient, test, extra) => {
  const res = await order(who, patient, [test], extra);
  expect(res.status).toBe(201);
  return res.body.data[0];
};
const values = (test, list) =>
  list.map((value, i) => ({ parameterId: test.parameters[i].id, value }));
const orderRow = (id) => sys(db, (x) => x('diagnostic_orders').where({ id }).first());

beforeAll(async () => {
  t = await createTenant(db, 'lab');
  other = await createTenant(db, 'labb');
  owner = api((await login(app, t.owner.email)).token);
  otherOwner = api((await login(app, other.owner.email)).token);
  manager = await as(t.organization.id, ['clinic_manager'], 'cm');
  reception = await as(t.organization.id, ['receptionist'], 'rec');
  doctor = await as(t.organization.id, ['doctor'], 'doc');
  nurse = await as(t.organization.id, ['nurse'], 'nurse');
  labTech = await as(t.organization.id, ['lab_technician'], 'lab');
  pharmacist = await as(t.organization.id, ['pharmacist'], 'ph');
  hr = await as(t.organization.id, ['hr_manager'], 'hr');
  patients.push(...(await makePatients(t.organization.id, 14)));
  await approveDiagnosticRule(owner);
  cbc = await labTest(manager);
  xray = await radTest(manager);
});
afterAll(() => db.destroy());

describe('test catalogue', () => {
  it('a manager adds lab tests with parameters and radiology tests; codes are unique', async () => {
    expect(cbc).toMatchObject({
      kind: 'lab',
      sampleType: 'Blood (EDTA)',
      price: '350.00',
      active: true,
      branch: null,
    });
    expect(cbc.parameters.map((p) => [p.position, p.name, p.valueType, p.refLow])).toEqual([
      [1, 'Haemoglobin', 'numeric', '13.0000'],
      [2, 'Platelets', 'numeric', '150.0000'],
      [3, 'Smear', 'text', null],
    ]);
    expect(xray).toMatchObject({ kind: 'radiology', modality: 'xray', parameters: [] });
    const dup = await manager.post('/lab/tests', {
      code: cbc.code.toLowerCase(),
      name: 'Same code',
      kind: 'lab',
      price: '1',
    });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('TEST_CODE_EXISTS');
    const bad = await manager.post('/lab/tests', {
      code: 'USG-X',
      name: 'Ultrasound',
      kind: 'radiology',
      price: '1',
      parameters: [{ name: 'Size' }],
    });
    expect(bad.status).toBe(400);
    const range = await manager.post('/lab/tests', {
      code: 'RNG-1',
      name: 'Bad range',
      kind: 'lab',
      price: '1',
      parameters: [{ name: 'X', refLow: '5', refHigh: '2' }],
    });
    expect(range.status).toBe(400);
  });

  it('changes price and parameters; switched-off tests cannot be ordered', async () => {
    const test = await labTest(owner);
    const res = await manager.patch(`/lab/tests/${test.id}`, {
      price: '400.5',
      parameters: [{ name: 'Glucose', unit: 'mg/dL', refLow: '70', refHigh: '99' }],
    });
    expect(res.status).toBe(200);
    expect(res.body.price).toBe('400.50');
    expect(res.body.parameters.map((p) => p.name)).toEqual(['Glucose']);
    await manager.patch(`/lab/tests/${test.id}`, { active: false });
    expect((await doctor.get('/lab/tests')).body.data.map((x) => x.id)).not.toContain(test.id);
    const refused = await order(doctor, patients[13], [test]);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('TEST_INACTIVE');
  });
});

describe('ordering', () => {
  it('a doctor orders two tests: each is a diagnostic line (0 % GST) on the open bill', async () => {
    const res = await order(doctor, patients[0], [cbc, xray], { priority: 'urgent' });
    expect(res.status).toBe(201);
    expect(res.body.data).toHaveLength(2);
    const [a, b] = res.body.data;
    expect(a.bill.id).toBe(b.bill.id);
    for (const o of res.body.data) {
      expect(o).toMatchObject({
        status: 'ordered',
        priority: 'urgent',
        patient: { id: patients[0].id },
        bill: { status: 'draft', billNumber: expect.stringMatching(/^BILL-\d{6}$/) },
      });
    }
    const bill = (await owner.get(`/billing/bills/${a.bill.id}`)).body;
    expect(
      bill.lines.map((l) => [l.category, l.description, l.taxRatePercent, l.lineTotal]).sort(),
    ).toEqual(
      [
        ['diagnostic', cbc.name, '0.00', '350.00'],
        ['diagnostic', xray.name, '0.00', '450.00'],
      ].sort(),
    );
    expect(bill.totalAmount).toBe('800.00');
  });

  it('a receptionist orders a walk-in test; a lab technician cannot order', async () => {
    const res = await order(reception, patients[1], [cbc]);
    expect(res.status).toBe(201);
    const refused = await order(labTech, patients[1], [cbc]);
    expect(refused.status).toBe(403);
    expect((await order(nurse, patients[1], [cbc])).status).toBe(403);
  });

  it('needs an Idempotency-Key; the same key orders once, even in parallel', async () => {
    const missing = await doctor.post('/lab/orders', {
      patientId: patients[2].id,
      branchId: t.branch.id,
      testIds: [cbc.id],
    });
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    const k = key();
    const results = await Promise.all(
      [1, 2, 3].map(() => order(doctor, patients[2], [cbc, xray], {}, k)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 200, 201]);
    const ids = new Set(results.flatMap((r) => r.body.data.map((o) => o.id)));
    expect(ids.size).toBe(2);
    const reused = await order(doctor, patients[3], [cbc], {}, k);
    expect(reused.status).toBe(409);
    expect(reused.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    const rows = await sys(db, (x) => x('diagnostic_orders').where({ idempotency_key: k }));
    expect(rows).toHaveLength(2);
    const lines = await sys(db, (x) =>
      x('bill_line_items').where({ bill_id: rows[0].bill_id, category: 'diagnostic' }),
    );
    expect(lines).toHaveLength(2);
  });

  it('without an approved diagnostic tax rule nothing is ordered or billed (422)', async () => {
    const n = await createTenant(db, 'labnotax');
    const nOwner = api((await login(app, n.owner.email)).token);
    const [patient] = await makePatients(n.organization.id, 1, 'NT');
    const test = await labTest(nOwner);
    const res = await nOwner.post(
      '/lab/orders',
      { patientId: patient.id, branchId: n.branch.id, testIds: [test.id] },
      { 'Idempotency-Key': key() },
    );
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('TAX_RULE_MISSING');
    const counts = await sys(db, async (x) => ({
      orders: (await x('diagnostic_orders').where({ organization_id: n.organization.id })).length,
      bills: (await x('patient_bills').where({ organization_id: n.organization.id })).length,
    }));
    expect(counts).toEqual({ orders: 0, bills: 0 });
  });

  it('links an order to the patient’s visit and refuses another patient’s visit', async () => {
    const visit = await manager.post('/encounters', {
      patientId: patients[4].id,
      branchId: t.branch.id,
      visitType: 'opd',
    });
    expect(visit.status).toBe(201);
    const ok = await orderOne(doctor, patients[4], cbc, { encounterId: visit.body.id });
    expect(ok.encounterId).toBe(visit.body.id);
    const wrong = await order(doctor, patients[5], [cbc], { encounterId: visit.body.id });
    expect(wrong.status).toBe(400);
  });
});

describe('processing and results', () => {
  it('a lab order runs collect -> start -> result -> release with computed flags', async () => {
    const o = await orderOne(doctor, patients[6], cbc);
    expect(o.actions).toEqual(['collect', 'cancel']);
    const early = await labTech.put(`/lab/orders/${o.id}/result`, {
      values: values(cbc, ['14', '200', 'Normal']),
    });
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('INVALID_TRANSITION');
    expect((await labTech.post(`/lab/orders/${o.id}/start`)).status).toBe(409);
    const collected = await labTech.post(`/lab/orders/${o.id}/collect`);
    expect(collected.body).toMatchObject({
      status: 'sample_collected',
      sampleCollectedBy: expect.any(String),
    });
    expect((await labTech.post(`/lab/orders/${o.id}/start`)).body.status).toBe('in_progress');
    expect((await labTech.post(`/lab/orders/${o.id}/release`)).status).toBe(409);
    const missing = await labTech.put(`/lab/orders/${o.id}/result`, {
      values: values(cbc, ['14', '200']).slice(0, 2),
    });
    expect(missing.status).toBe(400);
    const notNumber = await labTech.put(`/lab/orders/${o.id}/result`, {
      values: values(cbc, ['high', '200', 'Normal']),
    });
    expect(notNumber.status).toBe(400);
    const entered = await labTech.put(`/lab/orders/${o.id}/result`, {
      values: [
        ...values(cbc, ['11.2', '450']),
        { parameterId: cbc.parameters[2].id, value: 'Target cells seen', abnormal: true },
      ],
      comment: 'Repeat advised',
    });
    expect(entered.status).toBe(200);
    expect(entered.body).toMatchObject({ status: 'resulted', abnormalCount: 3 });
    expect(entered.body.result.values.map((v) => [v.name, v.value, v.flag, v.abnormal])).toEqual([
      ['Haemoglobin', '11.2', 'low', true],
      ['Platelets', '450', 'high', true],
      ['Smear', 'Target cells seen', 'abnormal', true],
    ]);
    // Corrected before release.
    const fixed = await labTech.put(`/lab/orders/${o.id}/result`, {
      values: values(cbc, ['14.1', '250', 'Normocytic']),
    });
    expect(fixed.body.abnormalCount).toBe(0);
    expect(fixed.body.result.values.map((v) => v.flag)).toEqual(['normal', 'normal', null]);
    const released = await labTech.post(`/lab/orders/${o.id}/release`);
    expect(released.body).toMatchObject({ status: 'released', releasedBy: expect.any(String) });
    expect(released.body.actions).toEqual([]);
  });

  it('a released result never changes (API 409, database refuses)', async () => {
    const o = await orderOne(doctor, patients[7], cbc);
    await labTech.post(`/lab/orders/${o.id}/collect`);
    await labTech.post(`/lab/orders/${o.id}/start`);
    await labTech.put(`/lab/orders/${o.id}/result`, {
      values: values(cbc, ['15', '300', 'Normal']),
    });
    await manager.post(`/lab/orders/${o.id}/release`);
    const again = await labTech.put(`/lab/orders/${o.id}/result`, {
      values: values(cbc, ['9', '300', 'Normal']),
    });
    expect(again.status).toBe(409);
    expect(again.body.error.message).toMatch(/released/);
    expect(
      (await doctor.post(`/lab/orders/${o.id}/cancel`, { reason: 'Changed mind' })).status,
    ).toBe(409);
    await expect(
      sys(db, (x) =>
        x('diagnostic_result_values').where({ order_id: o.id }).update({ value_text: '9' }),
      ),
    ).rejects.toThrow(/immutable/);
    await expect(
      sys(db, (x) => x('diagnostic_results').where({ order_id: o.id }).delete()),
    ).rejects.toThrow(/immutable/);
    await expect(
      sys(db, (x) => x('diagnostic_orders').where({ id: o.id }).update({ priority: 'urgent' })),
    ).rejects.toThrow(/final/);
    await expect(
      sys(db, (x) => x('diagnostic_orders').where({ id: o.id }).delete()),
    ).rejects.toThrow(/never deleted/);
  });

  it('a radiology report has findings and an impression; no sample step', async () => {
    const o = await orderOne(reception, patients[8], xray);
    expect(o.actions).toEqual(['start', 'cancel']);
    expect((await labTech.post(`/lab/orders/${o.id}/collect`)).status).toBe(409);
    await labTech.post(`/lab/orders/${o.id}/start`);
    const half = await labTech.put(`/lab/orders/${o.id}/result`, {
      findings: 'Clear lung fields.',
    });
    expect(half.status).toBe(400);
    const done = await labTech.put(`/lab/orders/${o.id}/result`, {
      findings: 'Clear lung fields. Normal cardiac silhouette.',
      impression: 'No active disease.',
    });
    expect(done.body).toMatchObject({
      status: 'resulted',
      result: {
        findings: 'Clear lung fields. Normal cardiac silhouette.',
        impression: 'No active disease.',
      },
    });
    expect((await doctor.post(`/lab/orders/${o.id}/release`)).status).toBe(403);
    expect((await labTech.post(`/lab/orders/${o.id}/release`)).body.status).toBe('released');
  });

  it('parallel processing of one order: only one collect succeeds', async () => {
    const o = await orderOne(doctor, patients[9], cbc);
    const results = await Promise.all(
      [1, 2, 3].map(() => labTech.post(`/lab/orders/${o.id}/collect`)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    const audits = await sys(db, (x) =>
      x('audit_logs').where({ entity_id: o.id, action: 'lab.sample_collected' }),
    );
    expect(audits).toHaveLength(1);
  });

  it('the worklist lists open orders urgent first, with counts per status', async () => {
    const res = await labTech.get('/lab/orders');
    expect(res.status).toBe(200);
    const statuses = new Set(res.body.data.map((o) => o.status));
    expect(
      [...statuses].every((s) =>
        ['ordered', 'sample_collected', 'in_progress', 'resulted'].includes(s),
      ),
    ).toBe(true);
    const firstRoutine = res.body.data.findIndex((o) => o.priority === 'routine');
    const lastUrgent = res.body.data.map((o) => o.priority).lastIndexOf('urgent');
    expect(lastUrgent).toBeLessThan(firstRoutine);
    expect(res.body.counts.released).toBeGreaterThanOrEqual(2);
    const released = await nurse.get('/lab/orders?status=released&kind=radiology');
    expect(released.body.data.length).toBeGreaterThanOrEqual(1);
    expect(released.body.data.every((o) => o.kind === 'radiology' && o.status === 'released')).toBe(
      true,
    );
  });
});

describe('cancelling', () => {
  it('before sample collection: the line leaves the draft bill', async () => {
    const o = await orderOne(reception, patients[10], cbc);
    const before = (await owner.get(`/billing/bills/${o.bill.id}`)).body.totalAmount;
    expect((await reception.post(`/lab/orders/${o.id}/cancel`, {})).status).toBe(400);
    const res = await reception.post(`/lab/orders/${o.id}/cancel`, { reason: 'Patient left' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 'cancelled',
      cancelReason: 'Patient left',
      billing: { lineRemoved: true, billStatus: 'draft' },
      bill: { lineTotal: null },
    });
    const after = (await owner.get(`/billing/bills/${o.bill.id}`)).body;
    expect(Number(before) - Number(after.totalAmount)).toBe(350);
    expect(after.lines.some((l) => l.id === o.bill.lineId)).toBe(false);
  });

  it('after the sample is collected it cannot be cancelled', async () => {
    const o = await orderOne(doctor, patients[11], cbc);
    await labTech.post(`/lab/orders/${o.id}/collect`);
    const res = await doctor.post(`/lab/orders/${o.id}/cancel`, { reason: 'Not needed' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_TRANSITION');
  });

  it('on a finalized bill the line stays and the answer says so', async () => {
    const o = await orderOne(doctor, patients[12], xray);
    expect((await owner.post(`/billing/bills/${o.bill.id}/finalize`)).status).toBe(200);
    const res = await doctor.post(`/lab/orders/${o.id}/cancel`, { reason: 'Duplicate order' });
    expect(res.status).toBe(200);
    expect(res.body.billing).toMatchObject({ lineRemoved: false, billStatus: 'finalized' });
    expect(res.body.billing.note).toMatch(/stays/);
    const bill = (await owner.get(`/billing/bills/${o.bill.id}`)).body;
    expect(bill.lines.some((l) => l.id === o.bill.lineId)).toBe(true);
  });
});

describe('who sees what', () => {
  let resulted;
  beforeAll(async () => {
    resulted = await orderOne(doctor, patients[3], cbc);
    await labTech.post(`/lab/orders/${resulted.id}/collect`);
    await labTech.post(`/lab/orders/${resulted.id}/start`);
    await labTech.put(`/lab/orders/${resulted.id}/result`, {
      values: values(cbc, ['10', '120', 'Normal']),
    });
  });

  it('reception sees the status but never result values or abnormal flags', async () => {
    const one = await reception.get(`/lab/orders/${resulted.id}`);
    expect(one.status).toBe(200);
    expect(one.body).toMatchObject({ status: 'resulted', hasResult: true });
    expect(one.body).not.toHaveProperty('result');
    expect(one.body).not.toHaveProperty('abnormalCount');
    const list = await reception.get(`/lab/orders?status=all&patientId=${patients[3].id}`);
    expect(list.body.data[0]).not.toHaveProperty('abnormalCount');
    expect(JSON.stringify(list.body)).not.toMatch(/Haemoglobin/);
    expect((await reception.put(`/lab/orders/${resulted.id}/result`, { values: [] })).status).toBe(
      403,
    );
    expect((await reception.post(`/lab/orders/${resulted.id}/release`)).status).toBe(403);
  });

  it('doctors and nurses see the values; nurses cannot order or process', async () => {
    for (const who of [doctor, nurse, manager]) {
      const res = await who.get(`/lab/orders/${resulted.id}`);
      expect(res.body.abnormalCount).toBe(2);
      expect(res.body.result.values[0]).toMatchObject({
        name: 'Haemoglobin',
        value: '10',
        flag: 'low',
      });
    }
    expect((await nurse.post(`/lab/orders/${resulted.id}/release`)).status).toBe(403);
    expect((await doctor.post(`/lab/orders/${resulted.id}/collect`)).status).toBe(403);
  });

  it('pharmacists and HR have no lab; only managers change the catalogue', async () => {
    for (const who of [pharmacist, hr]) {
      expect((await who.get('/lab/orders')).status).toBe(403);
      expect((await who.get('/lab/tests')).status).toBe(403);
    }
    for (const who of [labTech, doctor, reception, nurse]) {
      expect((await who.patch(`/lab/tests/${cbc.id}`, { price: '1' })).status).toBe(403);
      expect(
        (await who.post('/lab/tests', { code: 'NOPE-1', name: 'Nope', kind: 'lab', price: '1' }))
          .status,
      ).toBe(403);
    }
    expect((await labTech.get('/billing/bills')).status).toBe(403);
    expect((await labTech.get('/pharmacy/items')).status).toBe(403);
    expect((await labTech.get(`/patients?q=${encodeURIComponent('Lab Patient')}`)).status).toBe(
      200,
    );
  });
});

describe('isolation and scope', () => {
  it('another organization cannot see, order against or process this lab', async () => {
    const o = await orderOne(doctor, patients[13], cbc);
    expect((await otherOwner.get('/lab/orders?status=all')).body.data).toHaveLength(0);
    expect((await otherOwner.get('/lab/tests')).body.data).toHaveLength(0);
    expect((await otherOwner.get(`/lab/orders/${o.id}`)).status).toBe(404);
    expect((await otherOwner.get(`/lab/tests/${cbc.id}`)).status).toBe(404);
    expect((await otherOwner.patch(`/lab/tests/${cbc.id}`, { price: '1' })).status).toBe(404);
    expect((await otherOwner.post(`/lab/orders/${o.id}/collect`)).status).toBe(404);
    expect((await otherOwner.put(`/lab/orders/${o.id}/result`, { values: [] })).status).toBe(404);
    expect((await otherOwner.post(`/lab/orders/${o.id}/release`)).status).toBe(404);
    expect(
      (await otherOwner.post(`/lab/orders/${o.id}/cancel`, { reason: 'Mine now' })).status,
    ).toBe(404);
    // Their own test cannot be ordered for a patient of this organization, nor ours for theirs.
    await approveDiagnosticRule(otherOwner);
    const theirs = await labTest(otherOwner);
    const [theirPatient] = await makePatients(other.organization.id, 1, 'OT');
    const cross = await otherOwner.post(
      '/lab/orders',
      { patientId: patients[13].id, branchId: other.branch.id, testIds: [theirs.id] },
      { 'Idempotency-Key': key() },
    );
    expect(cross.status).toBe(404);
    const ours = await otherOwner.post(
      '/lab/orders',
      { patientId: theirPatient.id, branchId: other.branch.id, testIds: [cbc.id] },
      { 'Idempotency-Key': key() },
    );
    expect(ours.status).toBe(400);
    expect((await orderRow(o.id)).status).toBe('ordered');
  });

  it('a technician limited to another branch sees none of this branch', async () => {
    const o = await orderOne(doctor, patients[13], cbc);
    const [branch] = await sys(db, (x) =>
      x('branches')
        .insert({ organization_id: t.organization.id, name: 'East Lab', code: 'EASTLB' })
        .returning('*'),
    );
    const scoped = await as(
      t.organization.id,
      [{ role: 'lab_technician', branchId: branch.id }],
      'lab2',
    );
    expect((await scoped.get('/lab/orders?status=all')).body.data).toHaveLength(0);
    expect((await scoped.get(`/lab/orders/${o.id}`)).status).toBe(404);
    expect((await scoped.post(`/lab/orders/${o.id}/collect`)).status).toBe(404);
    // Organization-wide tests are offered at every branch.
    expect((await scoped.get('/lab/tests')).body.data.map((x) => x.id)).toContain(cbc.id);
  });
});

describe('product gate', () => {
  it('cancelled Suntek-OPR hides the lab (404); suspended makes it read-only (403)', async () => {
    const g = await createTenant(db, 'labgate');
    const gOwner = api((await login(app, g.owner.email)).token);
    expect((await gOwner.get('/lab/orders')).status).toBe(200);
    const setOps = (status) =>
      sys(db, async (x) => {
        const product = await x('products').where({ code: 'SUNTEK_OPS' }).first('id');
        await x('organization_subscriptions')
          .where({ organization_id: g.organization.id, product_id: product.id })
          .update({ status });
      });
    const body = { code: 'GATE-1', name: 'Gate test', kind: 'lab', price: '1' };
    await setOps('suspended');
    expect((await gOwner.get('/lab/tests')).status).toBe(200);
    const blocked = await gOwner.post('/lab/tests', body);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PRODUCT_READ_ONLY');
    await setOps('cancelled');
    expect((await gOwner.get('/lab/orders')).status).toBe(404);
    expect((await gOwner.post('/lab/tests', body)).status).toBe(404);
  });

  it('the diagnostics module is active in the product catalog', async () => {
    const row = await sys(db, (x) =>
      x('product_modules as m')
        .join('products as p', 'p.id', 'm.product_id')
        .where({ 'p.code': 'SUNTEK_OPS', 'm.code': 'diagnostics' })
        .first('m.status'),
    );
    expect(row.status).toBe('active');
  });
});
