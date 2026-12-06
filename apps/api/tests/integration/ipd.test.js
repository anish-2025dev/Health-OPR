import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';

// HMS P2: encounters, wards, beds, admissions, transfers and discharge. Fictional people only.
const { app, db } = setupTestApp();

const api = (token) => ({
  get: (url) => request(app).get(`/api/v1${url}`).set(bearer(token)),
  post: (url, body = {}, headers = {}) =>
    request(app).post(`/api/v1${url}`).set(bearer(token)).set(headers).send(body),
  patch: (url, body = {}) => request(app).patch(`/api/v1${url}`).set(bearer(token)).send(body),
});
const as = async (orgId, roles, label) =>
  api((await login(app, (await addUser(db, orgId, roles, label)).email)).token);
const key = () => `ipd-${randomUUID()}`;

let t;
let other;
let owner;
let manager;
let reception;
let nurse;
let doctor;
let hr;
let otherOwner;
let ward;
const beds = {};
const patients = [];
let doctorId;

async function makePatients(orgId, n) {
  return sys(db, (x) =>
    x('patients')
      .insert(
        Array.from({ length: n }, (_, i) => ({
          organization_id: orgId,
          patient_number: `IP-${randomUUID().slice(0, 8).toUpperCase()}`,
          full_name: `Ward Patient ${i + 1}`,
          registration_source: 'reception',
        })),
      )
      .returning('*'),
  );
}
const bedStatus = async (id) =>
  (await sys(db, (x) => x('beds').where({ id }).first('status'))).status;
const admit = (who, patient, bed, headers = {}, extra = {}) =>
  who.post('/ipd/admissions', { patientId: patient.id, bedId: bed, ...extra }, headers);

beforeAll(async () => {
  t = await createTenant(db, 'ipd');
  other = await createTenant(db, 'ipdb');
  owner = api((await login(app, t.owner.email)).token);
  otherOwner = api((await login(app, other.owner.email)).token);
  manager = await as(t.organization.id, ['clinic_manager'], 'cm');
  reception = await as(t.organization.id, ['receptionist'], 'rec');
  nurse = await as(t.organization.id, ['nurse'], 'nurse');
  doctor = await as(t.organization.id, ['doctor'], 'doc');
  hr = await as(t.organization.id, ['hr_manager'], 'hr');
  patients.push(...(await makePatients(t.organization.id, 8)));
  doctorId = (await owner.post('/doctors', { displayName: 'Dr. Ward Test', branchId: t.branch.id }))
    .body.id;
});
afterAll(() => db.destroy());

describe('wards and beds', () => {
  it('a manager adds a ward and its beds; names and codes are unique per branch', async () => {
    const res = await manager.post('/ipd/wards', {
      branchId: t.branch.id,
      name: 'General Ward',
      wardType: 'general',
    });
    expect(res.status).toBe(201);
    ward = res.body;
    expect(ward.beds.total).toBe(0);
    const dup = await manager.post('/ipd/wards', {
      branchId: t.branch.id,
      name: 'General Ward',
      wardType: 'icu',
    });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('WARD_EXISTS');

    const made = await manager.post('/ipd/beds', {
      wardId: ward.id,
      bedCodes: ['b01', 'B02', 'B03', 'B04', 'B05', 'B06', 'B07'],
    });
    expect(made.status).toBe(201);
    expect(made.body.data.map((b) => b.bedCode)).toEqual([
      'B01',
      'B02',
      'B03',
      'B04',
      'B05',
      'B06',
      'B07',
    ]);
    for (const b of made.body.data) beds[b.bedCode] = b.id;
    const again = await manager.post('/ipd/beds', { wardId: ward.id, bedCodes: ['B01'] });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('BED_CODE_EXISTS');

    const wards = await nurse.get('/ipd/wards');
    expect(wards.status).toBe(200);
    expect(wards.body.data[0].beds).toMatchObject({ total: 7, available: 7 });
  });

  it('HR roles see nothing of IPD; nurses read but cannot change it', async () => {
    expect((await hr.get('/ipd/beds')).status).toBe(403);
    expect((await hr.get('/ipd/admissions')).status).toBe(403);
    expect((await hr.get('/encounters')).status).toBe(403);
    expect((await nurse.get('/ipd/beds')).status).toBe(200);
    expect((await admit(nurse, patients[7], beds.B07)).status).toBe(403);
    expect((await nurse.patch(`/ipd/beds/${beds.B07}`, { status: 'maintenance' })).status).toBe(
      403,
    );
    expect(
      (await nurse.post('/ipd/wards', { branchId: t.branch.id, name: 'ICU', wardType: 'icu' }))
        .status,
    ).toBe(403);
  });
});

describe('admission', () => {
  let first;

  it('admits a patient: bed occupied, inpatient encounter opened, audit written', async () => {
    const k = key();
    const res = await admit(
      reception,
      patients[0],
      beds.B01,
      { 'Idempotency-Key': k },
      {
        attendingDoctorId: doctorId,
      },
    );
    expect(res.status).toBe(201);
    first = res.body;
    expect(first).toMatchObject({
      status: 'admitted',
      bed: { id: beds.B01, bedCode: 'B01' },
      ward: { name: 'General Ward' },
      attendingDoctor: { id: doctorId },
    });
    expect(await bedStatus(beds.B01)).toBe('occupied');
    const enc = await sys(db, (x) => x('encounters').where({ id: first.encounterId }).first());
    expect(enc).toMatchObject({
      visit_type: 'ipd',
      status: 'admitted',
      patient_id: patients[0].id,
    });
    const audit = await sys(db, (x) =>
      x('audit_logs').where({ action: 'ipd.admitted', entity_id: first.id }).first(),
    );
    expect(audit).toBeTruthy();

    // Same key, same request: the same admission, no second row.
    const retry = await admit(
      reception,
      patients[0],
      beds.B01,
      { 'Idempotency-Key': k },
      {
        attendingDoctorId: doctorId,
      },
    );
    expect(retry.status).toBe(200);
    expect(retry.body.id).toBe(first.id);
    // Same key, other bed or other person: refused.
    const otherBed = await admit(reception, patients[0], beds.B02, { 'Idempotency-Key': k });
    expect(otherBed.status).toBe(409);
    expect(otherBed.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    const otherUser = await admit(manager, patients[0], beds.B01, { 'Idempotency-Key': k });
    expect(otherUser.status).toBe(409);
    expect(otherUser.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    const n = await sys(db, (x) =>
      x('ipd_admissions').where({ patient_id: patients[0].id }).count({ n: '*' }).first(),
    );
    expect(Number(n.n)).toBe(1);
  });

  it('refuses a second active admission of the same patient and an occupied bed', async () => {
    const twice = await admit(reception, patients[0], beds.B02);
    expect(twice.status).toBe(409);
    expect(twice.body.error.code).toBe('PATIENT_ALREADY_ADMITTED');
    const taken = await admit(reception, patients[1], beds.B01);
    expect(taken.status).toBe(409);
    expect(taken.body.error.code).toBe('BED_OCCUPIED');
  });

  it('two staff admitting to the same bed at once: exactly one succeeds', async () => {
    const results = await Promise.all([
      admit(reception, patients[1], beds.B02, { 'Idempotency-Key': key() }),
      admit(manager, patients[2], beds.B02, { 'Idempotency-Key': key() }),
      admit(owner, patients[3], beds.B02),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409, 409]);
    const active = await sys(db, (x) =>
      x('ipd_admissions').where({ bed_id: beds.B02, status: 'admitted' }),
    );
    expect(active).toHaveLength(1);
  });

  it('the same patient admitted to two beds at once: exactly one succeeds', async () => {
    const results = await Promise.all([
      admit(reception, patients[4], beds.B03),
      admit(manager, patients[4], beds.B04),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const loser = results.find((r) => r.status === 409);
    expect(loser.body.error.code).toBe('PATIENT_ALREADY_ADMITTED');
    // The losing bed stays free.
    const statuses = [await bedStatus(beds.B03), await bedStatus(beds.B04)].sort();
    expect(statuses).toEqual(['available', 'occupied']);
  });

  it('a parallel retry with the same key returns the first admission', async () => {
    const k = key();
    const [a, b] = await Promise.all([
      admit(reception, patients[5], beds.B05, { 'Idempotency-Key': k }),
      admit(reception, patients[5], beds.B05, { 'Idempotency-Key': k }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(a.body.id).toBe(b.body.id);
  });

  it('bed maintenance only while the bed is free', async () => {
    const busy = await manager.patch(`/ipd/beds/${beds.B01}`, { status: 'maintenance' });
    expect(busy.status).toBe(409);
    expect(busy.body.error.code).toBe('BED_OCCUPIED');
    expect((await manager.patch(`/ipd/beds/${beds.B07}`, { status: 'occupied' })).status).toBe(400);
    const ok = await reception.patch(`/ipd/beds/${beds.B07}`, { status: 'maintenance' });
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('maintenance');
    const refused = await admit(reception, patients[6], beds.B07);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('BED_IN_MAINTENANCE');
    expect((await reception.patch(`/ipd/beds/${beds.B07}`, { status: 'available' })).status).toBe(
      200,
    );
  });

  it('the bed board shows who is in each bed', async () => {
    const res = await nurse.get(`/ipd/beds?wardId=${ward.id}`);
    expect(res.status).toBe(200);
    const b01 = res.body.data.find((b) => b.bedCode === 'B01');
    expect(b01.status).toBe('occupied');
    expect(b01.admission.patient.fullName).toBe('Ward Patient 1');
  });

  it('transfers to a free bed in one step and refuses an occupied one', async () => {
    const free = (await nurse.get('/ipd/beds?status=available')).body.data.find(
      (b) => b.bedCode !== 'B07',
    );
    const occupied = await reception.post(`/ipd/admissions/${first.id}/transfer`, {
      bedId: beds.B02,
    });
    expect(occupied.status).toBe(409);
    expect(occupied.body.error.code).toBe('BED_OCCUPIED');
    expect(
      (await nurse.post(`/ipd/admissions/${first.id}/transfer`, { bedId: free.id })).status,
    ).toBe(403);

    const k = key();
    const res = await reception.post(
      `/ipd/admissions/${first.id}/transfer`,
      { bedId: free.id, reason: 'Closer to the nursing station' },
      { 'Idempotency-Key': k },
    );
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      status: 'admitted',
      transferredFromId: first.id,
      encounterId: first.encounterId,
      bed: { id: free.id },
      admittedAt: first.admittedAt,
    });
    const retry = await reception.post(
      `/ipd/admissions/${first.id}/transfer`,
      { bedId: free.id, reason: 'Closer to the nursing station' },
      { 'Idempotency-Key': k },
    );
    expect(retry.status).toBe(200);
    expect(retry.body.id).toBe(res.body.id);
    const old = await sys(db, (x) => x('ipd_admissions').where({ id: first.id }).first());
    expect(old.status).toBe('transferred');
    expect(await bedStatus(beds.B01)).toBe('available');
    expect(await bedStatus(free.id)).toBe('occupied');
    // The old admission has ended: no second transfer or discharge from it.
    const again = await reception.post(`/ipd/admissions/${first.id}/discharge`, {});
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ADMISSION_ENDED');
    first = res.body;
  });

  it('discharges: bed freed, encounter ended; summaries only from and for clinical staff', async () => {
    const summary = await reception.post(`/ipd/admissions/${first.id}/discharge`, {
      dischargeSummary: 'Recovered well',
    });
    expect(summary.status).toBe(403);
    const res = await doctor.post(`/ipd/admissions/${first.id}/discharge`, {
      dischargeSummary: 'Recovered well; review in one week',
    });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('discharged');
    expect(res.body.dischargeSummary).toBe('Recovered well; review in one week');
    expect(await bedStatus(res.body.bed.id)).toBe('available');
    const enc = await sys(db, (x) => x('encounters').where({ id: first.encounterId }).first());
    expect(enc.status).toBe('discharged');
    expect(enc.ended_at).toBeTruthy();
    expect((await reception.post(`/ipd/admissions/${first.id}/discharge`, {})).status).toBe(409);

    const forFrontDesk = await reception.get('/ipd/admissions?status=discharged');
    const row = forFrontDesk.body.data.find((a) => a.id === first.id);
    expect(row.dischargeSummary).toBeUndefined();
    expect(row.hasDischargeSummary).toBe(true);
    const forNurse = await nurse.get('/ipd/admissions?status=discharged');
    expect(forNurse.body.data.find((a) => a.id === first.id).dischargeSummary).toBe(
      'Recovered well; review in one week',
    );
    const active = await nurse.get('/ipd/admissions');
    expect(active.body.data.every((a) => a.status === 'admitted')).toBe(true);
  });
});

describe('encounters', () => {
  it('reception opens and closes a visit; an admission can start from an open visit', async () => {
    const opened = await reception.post('/encounters', {
      patientId: patients[6].id,
      branchId: t.branch.id,
      visitType: 'emergency',
      doctorId,
      departmentName: 'Emergency',
    });
    expect(opened.status).toBe(201);
    expect(opened.body).toMatchObject({ status: 'open', visitType: 'emergency' });
    expect((await doctor.post('/encounters', { ...opened.body })).status).toBe(403);
    expect((await doctor.get(`/encounters?patientId=${patients[6].id}`)).body.data).toHaveLength(1);

    const adm = await admit(
      reception,
      patients[6],
      beds.B01,
      {},
      {
        encounterId: opened.body.id,
      },
    );
    expect(adm.status).toBe(201);
    expect(adm.body.encounterId).toBe(opened.body.id);
    const closeAdmitted = await reception.patch(`/encounters/${opened.body.id}`, {
      status: 'closed',
    });
    expect(closeAdmitted.status).toBe(409);
    expect(closeAdmitted.body.error.code).toBe('INVALID_TRANSITION');

    const opd = await reception.post('/encounters', {
      patientId: patients[7].id,
      branchId: t.branch.id,
      visitType: 'opd',
    });
    const closed = await reception.patch(`/encounters/${opd.body.id}`, { status: 'closed' });
    expect(closed.status).toBe(200);
    expect(closed.body.status).toBe('closed');
    expect(closed.body.endedAt).toBeTruthy();
    const reuse = await admit(reception, patients[7], beds.B07, {}, { encounterId: opd.body.id });
    expect(reuse.status).toBe(409);
    expect(reuse.body.error.code).toBe('ENCOUNTER_NOT_OPEN');
    expect(await bedStatus(beds.B07)).toBe('available');
  });
});

describe('isolation and scope', () => {
  it('another organization cannot see or act on these wards, beds and admissions', async () => {
    const mine = (await owner.get('/ipd/admissions?status=all')).body.data;
    expect(mine.length).toBeGreaterThan(0);
    expect((await otherOwner.get('/ipd/beds')).body.data).toHaveLength(0);
    expect((await otherOwner.get('/ipd/wards')).body.data).toHaveLength(0);
    expect((await otherOwner.get('/ipd/admissions?status=all')).body.data).toHaveLength(0);
    expect((await otherOwner.get('/encounters')).body.data).toHaveLength(0);
    const active = mine.find((a) => a.status === 'admitted');
    expect((await otherOwner.post(`/ipd/admissions/${active.id}/discharge`, {})).status).toBe(404);
    expect(
      (await otherOwner.post(`/ipd/admissions/${active.id}/transfer`, { bedId: beds.B07 })).status,
    ).toBe(404);
    expect(
      (await otherOwner.patch(`/ipd/beds/${beds.B07}`, { status: 'maintenance' })).status,
    ).toBe(404);
    const [theirPatient] = await makePatients(other.organization.id, 1);
    expect((await admit(otherOwner, theirPatient, beds.B07)).status).toBe(404);
    expect(
      (await otherOwner.patch(`/encounters/${active.encounterId}`, { status: 'closed' })).status,
    ).toBe(404);
    expect((await otherOwner.post('/ipd/beds', { wardId: ward.id, bedCodes: ['X1'] })).status).toBe(
      400,
    );
    expect(await bedStatus(beds.B07)).toBe('available');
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
    expect((await scoped.get('/ipd/beds')).body.data).toHaveLength(0);
    expect((await scoped.get('/ipd/admissions')).body.data).toHaveLength(0);
    expect((await admit(scoped, patients[7], beds.B07)).status).toBe(404);
    expect(
      (
        await scoped.post('/ipd/wards', {
          branchId: t.branch.id,
          name: 'Day Care',
          wardType: 'general',
        })
      ).status,
    ).toBe(400);
  });
});

describe('product gate', () => {
  it('cancelled Suntek-OPR hides IPD (404); suspended makes it read-only (403)', async () => {
    const g = await createTenant(db, 'ipdgate');
    const gOwner = api((await login(app, g.owner.email)).token);
    const made = await gOwner.post('/ipd/wards', {
      branchId: g.branch.id,
      name: 'ICU',
      wardType: 'icu',
    });
    expect(made.status).toBe(201);
    const setOps = (status) =>
      sys(db, async (x) => {
        const product = await x('products').where({ code: 'SUNTEK_OPS' }).first('id');
        await x('organization_subscriptions')
          .where({ organization_id: g.organization.id, product_id: product.id })
          .update({ status });
      });

    await setOps('suspended');
    expect((await gOwner.get('/ipd/wards')).status).toBe(200);
    const blocked = await gOwner.post('/ipd/beds', { wardId: made.body.id, bedCodes: ['A1'] });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PRODUCT_READ_ONLY');

    await setOps('cancelled');
    expect((await gOwner.get('/ipd/wards')).status).toBe(404);
    expect((await gOwner.get('/encounters')).status).toBe(404);
    expect(
      (await gOwner.post('/ipd/beds', { wardId: made.body.id, bedCodes: ['A1'] })).status,
    ).toBe(404);
  });
});
