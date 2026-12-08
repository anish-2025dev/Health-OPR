import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';

// HMS P6: nursing station. Fictional people only. The alert ranges below are test inputs for the
// flag logic, not clinical guidance (real ranges are set by each organization's clinical team).
const { app, db } = setupTestApp();

const api = (token) => ({
  get: (url) => request(app).get(`/api/v1${url}`).set(bearer(token)),
  post: (url, body = {}, headers = {}) =>
    request(app).post(`/api/v1${url}`).set(bearer(token)).set(headers).send(body),
  put: (url, body = {}) => request(app).put(`/api/v1${url}`).set(bearer(token)).send(body),
});
const as = async (orgId, roles, label) =>
  api((await login(app, (await addUser(db, orgId, roles, label)).email)).token);
const key = () => `nurse-${randomUUID()}`;

let t;
let other;
let manager;
let reception;
let doctor;
let nurse;
let pharmacist;
let labTech;
let hr;
let otherOwner;
let ward;
const beds = [];
const patients = [];
const admissions = [];

const TEST_RANGES = [
  { vital: 'temperature', low: '36.0', high: '38.0' },
  { vital: 'pulse', low: 50, high: 110 },
  { vital: 'spo2', low: 92, high: null },
  { vital: 'bp_systolic', low: 90, high: 150 },
];

async function makePatients(orgId, n, prefix = 'NS') {
  return sys(db, (x) =>
    x('patients')
      .insert(
        Array.from({ length: n }, (_, i) => ({
          organization_id: orgId,
          patient_number: `${prefix}-${randomUUID().slice(0, 8).toUpperCase()}`,
          full_name: `Nursing Patient ${i + 1}`,
          registration_source: 'reception',
        })),
      )
      .returning('*'),
  );
}

const record = (who, admission, body, k = key()) =>
  who.post(`/nursing/admissions/${admission.id}/observations`, body, { 'Idempotency-Key': k });
const correct = (who, obs, body, k = key()) =>
  who.post(`/nursing/observations/${obs.id}/correct`, body, { 'Idempotency-Key': k });

beforeAll(async () => {
  t = await createTenant(db, 'nurse', { modules: ['nursing', 'clinical'] });
  other = await createTenant(db, 'nurseb', { modules: ['nursing', 'clinical'] });
  otherOwner = api((await login(app, other.owner.email)).token);
  manager = await as(t.organization.id, ['clinic_manager'], 'cm');
  reception = await as(t.organization.id, ['receptionist'], 'rec');
  doctor = await as(t.organization.id, ['doctor'], 'doc');
  nurse = await as(t.organization.id, ['nurse'], 'nurse');
  pharmacist = await as(t.organization.id, ['pharmacist'], 'ph');
  labTech = await as(t.organization.id, ['lab_technician'], 'lab');
  hr = await as(t.organization.id, ['hr_manager'], 'hr');
  const w = await manager.post('/ipd/wards', {
    branchId: t.branch.id,
    name: 'Ward Nightingale',
    wardType: 'general',
  });
  ward = w.body;
  const made = await manager.post('/ipd/beds', {
    wardId: ward.id,
    bedCodes: ['N1', 'N2', 'N3', 'N4', 'N5', 'N6'],
  });
  beds.push(...made.body.data);
  patients.push(...(await makePatients(t.organization.id, 6)));
  for (let i = 0; i < 5; i += 1) {
    const res = await manager.post(
      '/ipd/admissions',
      { patientId: patients[i].id, bedId: beds[i].id },
      { 'Idempotency-Key': key() },
    );
    expect(res.status).toBe(201);
    admissions.push(res.body);
  }
  // Admitted two days ago (fixture), so earlier reading times fall inside the stay.
  await sys(db, (x) =>
    x('ipd_admissions')
      .whereIn(
        'id',
        admissions.map((a) => a.id),
      )
      .update({ admitted_at: new Date(Date.now() - 2 * 86_400_000) }),
  );
});
afterAll(() => db.destroy());

describe('alert ranges are data', () => {
  it('without ranges nothing is flagged; managers set them; nurses read them', async () => {
    const before = await nurse.get('/nursing/ranges');
    expect(before.status).toBe(200);
    expect(before.body.data).toHaveLength(8);
    expect(before.body.data.every((r) => r.low === null && r.high === null)).toBe(true);
    const unflagged = await record(nurse, admissions[4], { pulse: 180 });
    expect(unflagged.status).toBe(201);
    expect(unflagged.body).toMatchObject({ flags: { pulse: null }, alerts: 0 });

    const res = await manager.put('/nursing/ranges', {
      ranges: TEST_RANGES,
      note: 'Test ranges for automated tests',
    });
    expect(res.status).toBe(200);
    const pulse = res.body.data.find((r) => r.vital === 'pulse');
    expect(pulse).toMatchObject({ low: '50.0', high: '110.0', unit: '/min' });
    expect(pulse.note).toBe('Test ranges for automated tests');
    const audit = await sys(db, (x) =>
      x('audit_logs')
        .where({ organization_id: t.organization.id, action: 'nursing.ranges_updated' })
        .first(),
    );
    expect(audit.metadata.changes.pulse).toEqual({ from: [null, null], to: ['50', '110'] });

    const bad = await manager.put('/nursing/ranges', {
      ranges: [{ vital: 'pulse', low: 120, high: 60 }],
    });
    expect(bad.status).toBe(400);
    for (const who of [nurse, doctor, reception]) {
      expect((await who.put('/nursing/ranges', { ranges: TEST_RANGES })).status).toBe(403);
    }
  });

  it('branch-limited managers cannot change organization-wide ranges', async () => {
    const scoped = await as(
      t.organization.id,
      [{ role: 'clinic_manager', branchId: t.branch.id }],
      'cm-branch',
    );
    const res = await scoped.put('/nursing/ranges', { ranges: TEST_RANGES });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('RANGES_ORG_WIDE');
  });
});

describe('recording readings', () => {
  it('a nurse records vitals: out-of-range readings are flagged with low/high', async () => {
    const res = await record(nurse, admissions[0], {
      temperatureC: '38.6',
      pulse: 118,
      respRate: 22,
      bpSystolic: 128,
      bpDiastolic: 82,
      spo2: 91,
      painScore: 3,
      intakeMl: 500,
      outputMl: 350,
      note: 'Feverish, sponged; doctor informed',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      admissionId: admissions[0].id,
      patientId: patients[0].id,
      vitals: { temperature: '38.6', pulse: 118, spo2: 91, bp_systolic: 128 },
      intakeMl: 500,
      flags: {
        temperature: 'high',
        pulse: 'high',
        spo2: 'low',
        bp_systolic: 'normal',
        resp_rate: null,
      },
      alerts: 3,
      note: 'Feverish, sponged; doctor informed',
    });
    // The audit log names the readings taken, never their values or the note.
    const audit = await sys(db, (x) =>
      x('audit_logs')
        .where({ entity_id: res.body.id, action: 'nursing.observation_recorded' })
        .first(),
    );
    // Exact shape, not a substring search: the metadata holds three random UUIDs, and a search for
    // "118" failed whenever one of them contained those digits (about 1 run in 70).
    expect(audit.metadata).toEqual({
      correlationId: expect.any(String),
      admissionId: admissions[0].id,
      patientId: patients[0].id,
      readings: [
        'temperatureC',
        'pulse',
        'respRate',
        'bpSystolic',
        'bpDiastolic',
        'spo2',
        'painScore',
        'intakeMl',
        'outputMl',
      ],
      withNote: true,
    });
  });

  it('the ward list shows the latest reading with flags and the count of the last 24 h', async () => {
    const res = await nurse.get('/nursing/patients');
    expect(res.status).toBe(200);
    expect(res.body.rangesSet).toBe(true);
    const row = res.body.data.find((r) => r.admission.id === admissions[0].id);
    expect(row.admission).toMatchObject({
      patient: { fullName: 'Nursing Patient 1' },
      ward: { name: 'Ward Nightingale' },
      bed: { bedCode: 'N1' },
    });
    expect(row.latest.alerts).toBe(3);
    expect(row.readingsLast24h).toBe(1);
    const quiet = res.body.data.find((r) => r.admission.id === admissions[1].id);
    expect(quiet).toMatchObject({ latest: null, readingsLast24h: 0 });
    const filtered = await nurse.get(`/nursing/patients?wardId=${ward.id}`);
    expect(filtered.body.data.length).toBe(5);
  });

  it('refuses obvious typing errors and empty readings', async () => {
    for (const body of [{ pulse: 880 }, { spo2: 140 }, { temperatureC: 98.6 }, {}]) {
      expect((await record(nurse, admissions[1], body)).status).toBe(400);
    }
    const bp = await record(nurse, admissions[1], { bpSystolic: 70, bpDiastolic: 90 });
    expect(bp.status).toBe(400);
  });

  it('a reading time may be earlier in the stay, never in the future or before admission', async () => {
    const earlier = new Date(Date.now() - 30 * 60_000).toISOString();
    const ok = await record(nurse, admissions[1], { pulse: 80, recordedAt: earlier });
    expect(ok.status).toBe(201);
    expect(new Date(ok.body.recordedAt).toISOString()).toBe(earlier);
    const future = new Date(Date.now() + 3_600_000).toISOString();
    expect((await record(nurse, admissions[1], { pulse: 80, recordedAt: future })).status).toBe(
      400,
    );
    const before = new Date(Date.now() - 10 * 86_400_000).toISOString();
    expect((await record(nurse, admissions[1], { pulse: 80, recordedAt: before })).status).toBe(
      400,
    );
  });

  it('is idempotent: a retry with the same key records once', async () => {
    const k = key();
    const first = await record(nurse, admissions[2], { pulse: 76 }, k);
    expect(first.status).toBe(201);
    const again = await record(nurse, admissions[2], { pulse: 76 }, k);
    expect(again.status).toBe(200);
    expect(again.body.id).toBe(first.body.id);
    const parallel = key();
    const results = await Promise.all(
      [1, 2, 3].map(() => record(nurse, admissions[2], { pulse: 77 }, parallel)),
    );
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    const rows = await sys(db, (x) =>
      x('nursing_observations').where({ admission_id: admissions[2].id }),
    );
    expect(rows).toHaveLength(2);
    // The same key for another patient is refused.
    const reused = await record(nurse, admissions[3], { pulse: 76 }, k);
    expect(reused.status).toBe(409);
    expect(reused.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(
      (await nurse.post(`/nursing/admissions/${admissions[2].id}/observations`, { pulse: 1 }))
        .status,
    ).toBe(400);
  });
});

describe('append-only with corrections', () => {
  it('a correction is a new row that replaces the reading; the original stays', async () => {
    const typo = await record(nurse, admissions[3], { pulse: 160, spo2: 97 });
    expect(typo.body.flags.pulse).toBe('high');
    expect((await correct(nurse, typo.body, { pulse: 60, spo2: 97 })).status).toBe(400); // no reason
    const fixed = await correct(nurse, typo.body, {
      pulse: 60,
      spo2: 97,
      reason: 'Typing error: pulse was 60',
    });
    expect(fixed.status).toBe(201);
    expect(fixed.body).toMatchObject({
      correctsId: typo.body.id,
      correctionReason: 'Typing error: pulse was 60',
      flags: { pulse: 'normal' },
    });
    // Same reading time as the reading it replaces.
    expect(fixed.body.recordedAt).toBe(typo.body.recordedAt);

    const chart = await nurse.get(`/nursing/admissions/${admissions[3].id}/observations`);
    expect(chart.status).toBe(200);
    const old = chart.body.data.find((o) => o.id === typo.body.id);
    expect(old).toMatchObject({ correctedById: fixed.body.id, vitals: { pulse: 160 } });
    const ward = await nurse.get('/nursing/patients');
    expect(ward.body.data.find((r) => r.admission.id === admissions[3].id).latest.id).toBe(
      fixed.body.id,
    );
    // A reading is replaced once: correcting it again is refused.
    const twice = await correct(nurse, typo.body, { pulse: 61, reason: 'Second try' });
    expect(twice.status).toBe(409);
    expect(twice.body.error.code).toBe('ALREADY_CORRECTED');
    // Correction retries are idempotent too.
    const k = key();
    const c1 = await correct(manager, fixed.body, { pulse: 62, reason: 'Recounted' }, k);
    const c2 = await correct(manager, fixed.body, { pulse: 62, reason: 'Recounted' }, k);
    expect(c1.status).toBe(201);
    expect(c2.status).toBe(200);
    expect(c2.body.id).toBe(c1.body.id);
  });

  it('the database refuses changing or deleting a reading', async () => {
    const obs = await record(nurse, admissions[3], { pulse: 70 });
    await expect(
      sys(db, (x) =>
        x('nursing_observations').where({ id: obs.body.id }).update({ pulse_bpm: 90 }),
      ),
    ).rejects.toThrow(/append-only/);
    await expect(
      sys(db, (x) => x('nursing_observations').where({ id: obs.body.id }).delete()),
    ).rejects.toThrow(/append-only/);
  });

  it('a discharged patient takes no new readings or corrections, but the chart stays readable', async () => {
    const obs = await record(nurse, admissions[4], { pulse: 90 });
    const out = await manager.post(`/ipd/admissions/${admissions[4].id}/discharge`, {});
    expect(out.status).toBe(200);
    const refused = await record(nurse, admissions[4], { pulse: 90 });
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('ADMISSION_ENDED');
    const fix = await correct(nurse, obs.body, { pulse: 91, reason: 'Late correction' });
    expect(fix.status).toBe(409);
    expect(fix.body.error.code).toBe('ADMISSION_ENDED');
    const chart = await doctor.get(`/nursing/admissions/${admissions[4].id}/observations`);
    expect(chart.status).toBe(200);
    expect(chart.body.data.length).toBeGreaterThanOrEqual(2);
    expect(chart.body.admission.status).toBe('discharged');
    const ward = await nurse.get('/nursing/patients');
    expect(ward.body.data.some((r) => r.admission.id === admissions[4].id)).toBe(false);
    // The database refuses it as well.
    await expect(
      sys(db, (x) =>
        x('nursing_observations').insert({
          organization_id: t.organization.id,
          branch_id: t.branch.id,
          admission_id: admissions[4].id,
          patient_id: patients[4].id,
          recorded_by_user_id: t.owner.id,
          pulse_bpm: 80,
          idempotency_key: key(),
        }),
      ),
    ).rejects.toThrow(/only for admitted patients/);
  });

  it('after a bed transfer the chart continues and older readings can still be corrected', async () => {
    const before = await record(nurse, admissions[1], { pulse: 99 });
    const moved = await manager.post(
      `/ipd/admissions/${admissions[1].id}/transfer`,
      { bedId: beds[5].id },
      { 'Idempotency-Key': key() },
    );
    expect(moved.status).toBe(201);
    const fix = await correct(nurse, before.body, { pulse: 98, reason: 'Recounted pulse' });
    expect(fix.status).toBe(201);
    expect(fix.body.admissionId).toBe(moved.body.id);
    const chart = await nurse.get(`/nursing/admissions/${moved.body.id}/observations`);
    expect(chart.body.data.map((o) => o.id)).toEqual(
      expect.arrayContaining([before.body.id, fix.body.id]),
    );
    expect((await record(nurse, admissions[1], { pulse: 90 })).body.error.code).toBe(
      'ADMISSION_ENDED',
    );
  });
});

describe('who may do what', () => {
  it('doctors read; reception, pharmacists, lab technicians and HR have no nursing access', async () => {
    expect((await doctor.get('/nursing/patients')).status).toBe(200);
    expect((await doctor.get(`/nursing/admissions/${admissions[0].id}/observations`)).status).toBe(
      200,
    );
    expect((await record(doctor, admissions[0], { pulse: 80 })).status).toBe(403);
    for (const who of [reception, pharmacist, labTech, hr]) {
      expect((await who.get('/nursing/patients')).status).toBe(403);
      expect((await who.get('/nursing/ranges')).status).toBe(403);
      expect((await who.get(`/nursing/admissions/${admissions[0].id}/observations`)).status).toBe(
        403,
      );
      expect((await record(who, admissions[0], { pulse: 80 })).status).toBe(403);
    }
    // Reception still sees the admission itself, without nursing notes.
    const adm = await reception.get('/ipd/admissions');
    expect(JSON.stringify(adm.body)).not.toMatch(/Feverish/);
  });
});

describe('isolation and scope', () => {
  it('another organization cannot read, record or correct', async () => {
    const obs = await record(nurse, admissions[0], { pulse: 72 });
    expect((await otherOwner.get('/nursing/patients')).body.data).toHaveLength(0);
    expect(
      (await otherOwner.get(`/nursing/admissions/${admissions[0].id}/observations`)).status,
    ).toBe(404);
    expect((await record(otherOwner, admissions[0], { pulse: 72 })).status).toBe(404);
    expect((await correct(otherOwner, obs.body, { pulse: 1, reason: 'Not mine' })).status).toBe(
      404,
    );
    // Their ranges are their own.
    expect((await otherOwner.get('/nursing/ranges')).body.data.every((r) => r.low === null)).toBe(
      true,
    );
    await otherOwner.put('/nursing/ranges', { ranges: [{ vital: 'pulse', low: 1, high: 2 }] });
    const ours = (await nurse.get('/nursing/ranges')).body.data.find((r) => r.vital === 'pulse');
    expect(ours).toMatchObject({ low: '50.0', high: '110.0' });
    // The same Idempotency-Key in another organization is a different request.
    const k = key();
    expect((await record(nurse, admissions[0], { pulse: 73 }, k)).status).toBe(201);
    const [p] = await makePatients(other.organization.id, 1, 'OT');
    const oward = await otherOwner.post('/ipd/wards', {
      branchId: other.branch.id,
      name: 'Other ward',
      wardType: 'general',
    });
    const obed = await otherOwner.post('/ipd/beds', { wardId: oward.body.id, bedCodes: ['X1'] });
    const oadm = await otherOwner.post(
      '/ipd/admissions',
      { patientId: p.id, bedId: obed.body.data[0].id },
      { 'Idempotency-Key': key() },
    );
    expect((await record(otherOwner, oadm.body, { pulse: 73 }, k)).status).toBe(201);
    expect((await record(nurse, oadm.body, { pulse: 73 })).status).toBe(404);
  });

  it('a nurse limited to another branch sees and records nothing here', async () => {
    const [branch] = await sys(db, (x) =>
      x('branches')
        .insert({ organization_id: t.organization.id, name: 'East Wing', code: 'EASTNS' })
        .returning('*'),
    );
    const scoped = await as(t.organization.id, [{ role: 'nurse', branchId: branch.id }], 'nurse2');
    expect((await scoped.get('/nursing/patients')).body.data).toHaveLength(0);
    expect((await scoped.get(`/nursing/admissions/${admissions[0].id}/observations`)).status).toBe(
      404,
    );
    expect((await record(scoped, admissions[0], { pulse: 70 })).status).toBe(404);
    const obs = await record(nurse, admissions[0], { pulse: 71 });
    expect((await correct(scoped, obs.body, { pulse: 70, reason: 'Other branch' })).status).toBe(
      404,
    );
  });
});

describe('product gate', () => {
  it('cancelled Suntek-OPR hides nursing (404); suspended makes it read-only (403)', async () => {
    const g = await createTenant(db, 'nursegate', { modules: ['nursing', 'clinical'] });
    const gOwner = api((await login(app, g.owner.email)).token);
    expect((await gOwner.get('/nursing/patients')).status).toBe(200);
    const setOps = (status) =>
      sys(db, async (x) => {
        const product = await x('products').where({ code: 'SUNTEK_OPS' }).first('id');
        await x('organization_subscriptions')
          .where({ organization_id: g.organization.id, product_id: product.id })
          .update({ status });
      });
    const body = { ranges: [{ vital: 'pulse', low: 50, high: 110 }] };
    await setOps('suspended');
    expect((await gOwner.get('/nursing/ranges')).status).toBe(200);
    const blocked = await gOwner.put('/nursing/ranges', body);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PRODUCT_READ_ONLY');
    await setOps('cancelled');
    expect((await gOwner.get('/nursing/patients')).status).toBe(404);
    expect((await gOwner.put('/nursing/ranges', body)).status).toBe(404);
  });

  it('the nursing module is active in the product catalog', async () => {
    const row = await sys(db, (x) =>
      x('product_modules as m')
        .join('products as p', 'p.id', 'm.product_id')
        .where({ 'p.code': 'SUNTEK_OPS', 'm.code': 'nursing' })
        .first('m.status'),
    );
    expect(row.status).toBe('active');
  });
});
