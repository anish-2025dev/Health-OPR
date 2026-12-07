import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { addUser, bearer, createTenant, login, setupTestApp, sys } from './helpers.js';
import { addDays, localParts } from '../../src/core/time.js';

// HMS P7: consultation notes and prescriptions. Fictional people and generic text only; the
// medicine names are placeholders, not prescribing guidance.
const { app, db } = setupTestApp();

const api = (token) => ({
  get: (url) => request(app).get(`/api/v1${url}`).set(bearer(token)),
  post: (url, body = {}, headers = {}) =>
    request(app).post(`/api/v1${url}`).set(bearer(token)).set(headers).send(body),
  put: (url, body = {}) => request(app).put(`/api/v1${url}`).set(bearer(token)).send(body),
});
const as = async (orgId, roles, label) =>
  api((await login(app, (await addUser(db, orgId, roles, label)).email)).token);
const key = () => `clin-${randomUUID()}`;
const inDays = (n) => addDays(localParts(new Date(), 'Asia/Kolkata').date, n);

const SECRET_COMPLAINT = 'Fictional complaint text P7-ZETA';

let t;
let other;
let owner;
let manager;
let reception;
let nurse;
let pharmacist;
let labTech;
let hr;
let docA;

let doctorA;
let doctorB;
let otherOwner;
let item;
const patients = [];
const entries = [];

async function makePatients(orgId, n, prefix = 'CL') {
  return sys(db, (x) =>
    x('patients')
      .insert(
        Array.from({ length: n }, (_, i) => ({
          organization_id: orgId,
          patient_number: `${prefix}-${randomUUID().slice(0, 8).toUpperCase()}`,
          full_name: `Clinical Patient ${i + 1}`,
          registration_source: 'reception',
        })),
      )
      .returning('*'),
  );
}

async function doctorLogin(orgId, displayName, label) {
  const user = await addUser(db, orgId, ['doctor'], label);
  const res = await owner.post('/doctors', {
    displayName,
    branchId: t.branch.id,
    userId: user.id,
  });
  expect(res.status).toBe(201);
  return { profile: res.body, who: api((await login(app, user.email)).token) };
}

const start = (who, body) => who.post('/clinical/consultations', body);
const addendum = (who, note, text, k = key()) =>
  who.post(`/clinical/notes/${note.id}/addenda`, { text }, { 'Idempotency-Key': k });

/** A signed note of doctor A for patient i (through the API). */
async function signedNote(i, extra = {}) {
  const s = await start(doctorA, { queueEntryId: entries[i].id });
  expect([200, 201]).toContain(s.status);
  const saved = await doctorA.put(`/clinical/notes/${s.body.id}`, {
    chiefComplaint: 'Fictional cough for three days',
    assessment: 'Fictional assessment',
    ...extra,
  });
  expect(saved.status).toBe(200);
  const signed = await doctorA.post(`/clinical/notes/${s.body.id}/sign`);
  expect(signed.status).toBe(200);
  return signed.body;
}

beforeAll(async () => {
  t = await createTenant(db, 'clinp7', { modules: ['nursing', 'clinical'] });
  other = await createTenant(db, 'clinp7b', { modules: ['nursing', 'clinical'] });
  owner = api((await login(app, t.owner.email)).token);
  otherOwner = api((await login(app, other.owner.email)).token);
  manager = await as(t.organization.id, ['clinic_manager'], 'cm');
  reception = await as(t.organization.id, ['receptionist'], 'rec');
  nurse = await as(t.organization.id, ['nurse'], 'nurse');
  pharmacist = await as(t.organization.id, ['pharmacist'], 'ph');
  labTech = await as(t.organization.id, ['lab_technician'], 'lab');
  hr = await as(t.organization.id, ['hr_manager'], 'hr');
  ({ profile: docA, who: doctorA } = await doctorLogin(t.organization.id, 'Dr. Test Alpha', 'da'));
  ({ who: doctorB } = await doctorLogin(t.organization.id, 'Dr. Test Beta', 'db'));
  patients.push(...(await makePatients(t.organization.id, 8)));
  for (let i = 0; i < 6; i += 1) {
    const res = await reception.post('/queue/walk-ins', {
      patientId: patients[i].id,
      doctorId: docA.id,
    });
    expect(res.status).toBe(201);
    entries.push(res.body);
  }
  // Pharmacy: a test-only 12 % rule, one item with stock.
  const rule = await owner.post('/billing/tax-rules', {
    category: 'pharmacy',
    ratePercent: '12',
    effectiveFrom: '2020-01-01',
    sourceReference: 'Test rate for automated tests',
  });
  expect((await owner.post(`/billing/tax-rules/${rule.body.id}/approve`)).status).toBe(200);
  item = (
    await pharmacist.post('/pharmacy/items', {
      branchId: t.branch.id,
      name: 'Sample tablet',
      strength: '500 mg',
      unit: 'tablet',
      salePrice: '2.00',
    })
  ).body;
  expect(
    (
      await pharmacist.post(
        `/pharmacy/items/${item.id}/batches`,
        { batchNo: 'ST-1', expiryDate: inDays(365), quantity: 200 },
        { 'Idempotency-Key': key() },
      )
    ).status,
  ).toBe(201);
});
afterAll(() => db.destroy());

describe('starting a consultation', () => {
  it("the doctor's worklist shows today's queue; starting opens one encounter and one draft", async () => {
    const before = await doctorA.get('/clinical/worklist');
    expect(before.status).toBe(200);
    expect(before.body.doctor.id).toBe(docA.id);
    const row = before.body.queue.find((q) => q.queueEntryId === entries[0].id);
    expect(row).toMatchObject({ consultation: null, encounterId: null });

    const first = await start(doctorA, { queueEntryId: entries[0].id });
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ status: 'draft', isMine: true, prescription: null });
    expect(first.body.encounter.visitType).toBe('opd');
    const again = await start(doctorA, { queueEntryId: entries[0].id });
    expect(again.status).toBe(200);
    expect(again.body.id).toBe(first.body.id);

    const after = await doctorA.get('/clinical/worklist');
    const row2 = after.body.queue.find((q) => q.queueEntryId === entries[0].id);
    expect(row2.consultation).toMatchObject({ noteId: first.body.id, status: 'draft' });
    const encounters = await sys(db, (x) =>
      x('encounters').where({ organization_id: t.organization.id, queue_entry_id: entries[0].id }),
    );
    expect(encounters).toHaveLength(1);
  });

  it('parallel starts for one visit open one encounter and one draft', async () => {
    const res = await Promise.all(
      Array.from({ length: 4 }, () => start(doctorA, { queueEntryId: entries[1].id })),
    );
    expect(res.every((r) => [200, 201].includes(r.status))).toBe(true);
    expect(new Set(res.map((r) => r.body.id)).size).toBe(1);
    expect(res.filter((r) => r.status === 201)).toHaveLength(1);
    const count = await sys(db, (x) =>
      x('encounters')
        .where({ organization_id: t.organization.id, queue_entry_id: entries[1].id })
        .count('* as n')
        .first(),
    );
    expect(Number(count.n)).toBe(1);
  });

  it('starts from an admission and from an existing encounter', async () => {
    const ward = (
      await manager.post('/ipd/wards', {
        branchId: t.branch.id,
        name: 'Ward C',
        wardType: 'general',
      })
    ).body;
    const bed = (await manager.post('/ipd/beds', { wardId: ward.id, bedCodes: ['C1'] })).body
      .data[0];
    const adm = await manager.post(
      '/ipd/admissions',
      { patientId: patients[6].id, bedId: bed.id, attendingDoctorId: docA.id },
      { 'Idempotency-Key': key() },
    );
    expect(adm.status).toBe(201);
    const work = await doctorA.get('/clinical/worklist');
    expect(work.body.inpatients.map((a) => a.admissionId)).toContain(adm.body.id);
    const note = await start(doctorA, { admissionId: adm.body.id });
    expect(note.status).toBe(201);
    expect(note.body.encounter).toMatchObject({ id: adm.body.encounterId, visitType: 'ipd' });
    const viaEncounter = await start(doctorA, { encounterId: adm.body.encounterId });
    expect(viaEncounter.body.id).toBe(note.body.id);
  });

  it('a doctor login without a doctor profile cannot start; bad sources are refused', async () => {
    const noProfile = await as(t.organization.id, ['doctor'], 'doc-noprofile');
    expect((await noProfile.get('/clinical/worklist')).body).toMatchObject({ doctor: null });
    const res = await start(noProfile, { queueEntryId: entries[2].id });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('NOT_A_DOCTOR');
    expect((await start(doctorA, {})).status).toBe(400);
    expect((await start(doctorA, { queueEntryId: randomUUID() })).status).toBe(404);
  });
});

describe('draft, sign, immutability, addenda', () => {
  let note;

  it('the author saves sections and a prescription; audit keeps ids, never text', async () => {
    note = (await start(doctorA, { queueEntryId: entries[2].id })).body;
    const res = await doctorA.put(`/clinical/notes/${note.id}`, {
      chiefComplaint: SECRET_COMPLAINT,
      history: 'Fictional history',
      examination: 'Fictional examination',
      assessment: 'Fictional assessment',
      icd10Code: 'j06.9',
      plan: 'Fictional plan',
      followUpDate: inDays(7),
      prescription: {
        notes: 'Fictional general advice',
        items: [
          {
            medicineName: 'Sample tablet 500 mg',
            inventoryItemId: item.id,
            dose: '1 tablet',
            frequency: 'twice daily',
            duration: '5 days',
            route: 'oral',
            instructions: 'after food',
            quantity: 10,
          },
          { medicineName: 'Sample syrup', dose: '5 ml', frequency: 'at night' },
        ],
      },
    });
    expect(res.status).toBe(200);
    expect(res.body.sections.chiefComplaint).toBe(SECRET_COMPLAINT);
    expect(res.body.icd10Code).toBe('J06.9');
    expect(res.body.prescription.items).toHaveLength(2);
    expect(res.body.prescription.items[0]).toMatchObject({
      lineNo: 1,
      inventoryItem: { id: item.id },
      quantity: 10,
      pending: true,
    });
    // Replacing the lines while still a draft.
    const replaced = await doctorA.put(`/clinical/notes/${note.id}`, {
      prescription: {
        items: [res.body.prescription.items[0]].map((i) => ({
          medicineName: i.medicineName,
          inventoryItemId: i.inventoryItem.id,
          dose: i.dose,
          frequency: i.frequency,
          duration: i.duration,
          route: i.route,
          instructions: i.instructions,
          quantity: i.quantity,
        })),
      },
    });
    expect(replaced.body.prescription.items).toHaveLength(1);
    expect(replaced.body.prescription.notes).toBe('Fictional general advice');

    const logs = await sys(db, (x) =>
      x('audit_logs').where({ organization_id: t.organization.id, entity_id: note.id }),
    );
    expect(logs.map((l) => l.action)).toEqual(
      expect.arrayContaining(['clinical.note_started', 'clinical.note_saved']),
    );
    expect(JSON.stringify(logs)).not.toContain('Fictional');
  });

  it('an empty draft cannot be signed; a pharmacy item of another organization is refused', async () => {
    const empty = (await start(doctorA, { queueEntryId: entries[3].id })).body;
    const res = await doctorA.post(`/clinical/notes/${empty.id}/sign`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('NOTE_INCOMPLETE');
    const bad = await doctorA.put(`/clinical/notes/${empty.id}`, {
      prescription: { items: [{ medicineName: 'Sample', inventoryItemId: randomUUID() }] },
    });
    expect(bad.status).toBe(400);
  });

  it('signing freezes the note and prescription; signing again returns it', async () => {
    const res = await doctorA.post(`/clinical/notes/${note.id}/sign`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'signed', prescription: { status: 'signed' } });
    expect(res.body.signedAt).toBeTruthy();
    const again = await doctorA.post(`/clinical/notes/${note.id}/sign`);
    expect(again.status).toBe(200);
    expect(again.body.signedAt).toBe(res.body.signedAt);
    const edit = await doctorA.put(`/clinical/notes/${note.id}`, { plan: 'Changed' });
    expect(edit.status).toBe(409);
    expect(edit.body.error.code).toBe('NOTE_SIGNED');
    // A new draft can be started for the same visit after signing.
    const next = await start(doctorA, { queueEntryId: entries[2].id });
    expect(next.status).toBe(201);
    expect(next.body.id).not.toBe(note.id);
  });

  it('the database refuses changing or deleting a signed note or its prescription', async () => {
    const tryIt = (fn) =>
      sys(db, fn).then(
        () => 'ok',
        (e) => e.message,
      );
    expect(
      await tryIt((x) => x('clinical_notes').where({ id: note.id }).update({ plan: 'x' })),
    ).toMatch(/immutable/);
    expect(await tryIt((x) => x('clinical_notes').where({ id: note.id }).del())).toMatch(
      /never deleted/,
    );
    const rx = await sys(db, (x) => x('prescriptions').where({ note_id: note.id }).first());
    expect(
      await tryIt((x) => x('prescription_items').where({ prescription_id: rx.id }).del()),
    ).toMatch(/immutable/);
    expect(
      await tryIt((x) =>
        x('prescription_items').insert({
          organization_id: t.organization.id,
          prescription_id: rx.id,
          patient_id: rx.patient_id,
          line_no: 9,
          medicine_name: 'Added later',
        }),
      ),
    ).toMatch(/immutable/);
    expect(
      await tryIt((x) => x('prescriptions').where({ id: rx.id }).update({ notes: 'x' })),
    ).toMatch(/immutable/);
  });

  it('addenda: only on signed notes, once per key, append-only', async () => {
    expect(
      (await doctorA.post(`/clinical/notes/${note.id}/addenda`, { text: 'No key' })).status,
    ).toBe(400);
    const draft = (await start(doctorA, { queueEntryId: entries[4].id })).body;
    const onDraft = await addendum(doctorA, draft, 'Too early');
    expect(onDraft.status).toBe(409);
    expect(onDraft.body.error.code).toBe('NOTE_NOT_SIGNED');

    const k = key();
    const first = await addendum(doctorA, note, 'Fictional correction added later', k);
    expect(first.status).toBe(201);
    const retry = await addendum(doctorA, note, 'Fictional correction added later', k);
    expect(retry.status).toBe(200);
    expect(retry.body.id).toBe(first.body.id);
    const reused = await addendum(doctorA, note, 'Something else', k);
    expect(reused.status).toBe(409);
    expect(reused.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    const view = await doctorA.get(`/clinical/notes/${note.id}`);
    expect(view.body.addenda.map((a) => a.text)).toEqual(['Fictional correction added later']);
    const blocked = await sys(db, (x) =>
      x('clinical_note_addenda').where({ id: first.body.id }).update({ body: 'x' }),
    ).then(
      () => 'ok',
      (e) => e.message,
    );
    expect(blocked).toMatch(/append-only/);
  });
});

describe('who may do what', () => {
  let signed;
  let draft;

  beforeAll(async () => {
    signed = await signedNote(5, {
      chiefComplaint: SECRET_COMPLAINT,
      prescription: { items: [{ medicineName: 'Sample syrup', dose: '5 ml' }] },
    });
    draft = (await start(doctorA, { queueEntryId: entries[3].id })).body;
  });

  it("another doctor reads signed notes but never sees, edits or signs a colleague's note", async () => {
    expect((await doctorB.get(`/clinical/notes/${signed.id}`)).status).toBe(200);
    expect((await doctorB.get(`/clinical/notes/${draft.id}`)).status).toBe(404);
    expect((await doctorB.put(`/clinical/notes/${draft.id}`, { plan: 'x' })).status).toBe(404);
    expect((await doctorB.post(`/clinical/notes/${draft.id}/sign`)).status).toBe(404);
    const edit = await doctorB.put(`/clinical/notes/${signed.id}`, { plan: 'x' });
    expect(edit.status).toBe(403);
    expect(edit.body.error.code).toBe('NOT_AUTHOR');
    expect((await doctorB.post(`/clinical/notes/${signed.id}/sign`)).status).toBe(403);
    expect((await addendum(doctorB, signed, 'Not mine')).status).toBe(403);
    const list = await doctorB.get('/clinical/notes');
    expect(list.body.data.map((n) => n.id)).toContain(signed.id);
    expect(list.body.data.map((n) => n.id)).not.toContain(draft.id);
  });

  it('owner, admin-level manager and nurse read; none of them writes or signs', async () => {
    for (const who of [owner, manager, nurse]) {
      const res = await who.get(`/clinical/notes/${signed.id}`);
      expect(res.status).toBe(200);
      expect(res.body.isMine).toBe(false);
      expect((await who.put(`/clinical/notes/${signed.id}`, { plan: 'x' })).status).toBe(403);
      expect((await who.post(`/clinical/notes/${signed.id}/sign`)).status).toBe(403);
      expect((await start(who, { queueEntryId: entries[0].id })).status).toBe(403);
    }
  });

  it('reception, lab technicians and HR cannot read notes', async () => {
    for (const who of [reception, labTech, hr]) {
      expect((await who.get('/clinical/notes')).status).toBe(403);
      expect((await who.get(`/clinical/notes/${signed.id}`)).status).toBe(403);
    }
    expect((await reception.get('/clinical/prescriptions')).status).toBe(403);
    expect((await labTech.get('/clinical/prescriptions')).status).toBe(403);
  });

  it('a pharmacist sees signed prescriptions, never the note text', async () => {
    expect((await pharmacist.get(`/clinical/notes/${signed.id}`)).status).toBe(403);
    const res = await pharmacist.get('/clinical/prescriptions');
    expect(res.status).toBe(200);
    const mine = res.body.data.find((rx) => rx.patient.id === patients[5].id);
    expect(mine).toBeTruthy();
    expect(JSON.stringify(res.body)).not.toContain(SECRET_COMPLAINT);
    expect(JSON.stringify(res.body)).not.toContain('Fictional assessment');
    // Drafts never reach the pharmacy.
    expect(res.body.data.every((rx) => rx.status === 'signed')).toBe(true);
  });
});

describe('dispensing a prescription', () => {
  it('the pharmacist dispenses a line through the pharmacy API; it leaves the pending list', async () => {
    const note = await signedNote(4, {
      prescription: {
        items: [{ medicineName: 'Sample tablet', inventoryItemId: item.id, quantity: 6 }],
      },
    });
    const line = note.prescription.items[0];
    const pending = await pharmacist.get(`/clinical/prescriptions?patientId=${patients[4].id}`);
    expect(pending.body.data.flatMap((rx) => rx.items).map((i) => i.id)).toContain(line.id);

    const wrongPatient = await pharmacist.post(
      '/pharmacy/dispenses',
      { patientId: patients[0].id, itemId: item.id, quantity: 6, prescriptionItemId: line.id },
      { 'Idempotency-Key': key() },
    );
    expect(wrongPatient.status).toBe(400);

    const res = await pharmacist.post(
      '/pharmacy/dispenses',
      { patientId: patients[4].id, itemId: item.id, quantity: 6, prescriptionItemId: line.id },
      { 'Idempotency-Key': key() },
    );
    expect(res.status).toBe(201);
    expect(res.body.prescriptionItemId).toBe(line.id);

    const after = await pharmacist.get(`/clinical/prescriptions?patientId=${patients[4].id}`);
    expect(after.body.data.flatMap((rx) => rx.items).map((i) => i.id)).not.toContain(line.id);
    const all = await pharmacist.get(
      `/clinical/prescriptions?status=all&patientId=${patients[4].id}`,
    );
    const filled = all.body.data.flatMap((rx) => rx.items).find((i) => i.id === line.id);
    expect(filled).toMatchObject({ pending: false, dispensed: { count: 1, quantity: 6 } });
  });

  it('a draft prescription line cannot be dispensed against', async () => {
    const draft = (await start(doctorA, { queueEntryId: entries[0].id })).body;
    const saved = await doctorA.put(`/clinical/notes/${draft.id}`, {
      prescription: { items: [{ medicineName: 'Sample tablet', inventoryItemId: item.id }] },
    });
    const res = await pharmacist.post(
      '/pharmacy/dispenses',
      {
        patientId: patients[0].id,
        itemId: item.id,
        quantity: 1,
        prescriptionItemId: saved.body.prescription.items[0].id,
      },
      { 'Idempotency-Key': key() },
    );
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PRESCRIPTION_NOT_SIGNED');
  });
});

describe('patient timeline', () => {
  it('each section follows the viewer permissions', async () => {
    const url = `/clinical/patients/${patients[5].id}/timeline`;
    const doc = await doctorA.get(url);
    expect(doc.status).toBe(200);
    expect(Object.keys(doc.body.sections).sort()).toEqual(
      ['admissions', 'encounters', 'lab', 'notes', 'prescriptions'].sort(),
    );
    expect(doc.body.sections.notes.length).toBeGreaterThan(0);

    const rec = await reception.get(url);
    expect(rec.status).toBe(200);
    expect(rec.body.sections.notes).toBeUndefined();
    expect(rec.body.sections.prescriptions).toBeUndefined();
    expect(rec.body.sections.encounters.length).toBeGreaterThan(0);
    expect(JSON.stringify(rec.body)).not.toContain(SECRET_COMPLAINT);

    const ph = await pharmacist.get(url);
    expect(Object.keys(ph.body.sections)).toEqual(['prescriptions']);
    expect(JSON.stringify(ph.body)).not.toContain(SECRET_COMPLAINT);

    const lab = await labTech.get(url);
    expect(Object.keys(lab.body.sections)).toEqual(['lab']);

    // Another doctor's draft for this patient is not in the timeline.
    const otherDraft = (await start(doctorB, { queueEntryId: entries[5].id })).body;
    const seen = await doctorA.get(url);
    expect(seen.body.sections.notes.map((n) => n.id)).not.toContain(otherDraft.id);

    expect((await hr.get(url)).status).toBe(403);
    expect((await doctorA.get(`/clinical/patients/${randomUUID()}/timeline`)).status).toBe(404);
  });
});

describe('isolation and scope', () => {
  it('another organization sees and changes nothing', async () => {
    const note = (await doctorA.get('/clinical/notes?status=signed')).body.data[0];
    expect((await otherOwner.get(`/clinical/notes/${note.id}`)).status).toBe(404);
    expect((await otherOwner.get('/clinical/notes')).body.data).toEqual([]);
    expect((await otherOwner.get('/clinical/prescriptions?status=all')).body.data).toEqual([]);
    expect((await otherOwner.get(`/clinical/patients/${patients[5].id}/timeline`)).status).toBe(
      404,
    );
    // A doctor of the other organization cannot start from this queue token.
    const user = await addUser(db, other.organization.id, ['doctor'], 'odoc');
    const otherOwnerDoc = await otherOwner.post('/doctors', {
      displayName: 'Dr. Other',
      branchId: other.branch.id,
      userId: user.id,
    });
    expect(otherOwnerDoc.status).toBe(201);
    const otherDoctor = api((await login(app, user.email)).token);
    expect((await start(otherDoctor, { queueEntryId: entries[0].id })).status).toBe(404);
    expect((await otherDoctor.put(`/clinical/notes/${note.id}`, { plan: 'x' })).status).toBe(404);
  });

  it('staff limited to another branch see no notes of this branch', async () => {
    const [branch] = await sys(db, (x) =>
      x('branches')
        .insert({ organization_id: t.organization.id, name: 'Second Branch', code: 'SECONDCL' })
        .returning('*'),
    );
    const scoped = await as(t.organization.id, [{ role: 'nurse', branchId: branch.id }], 'nurse2');
    const note = (await doctorA.get('/clinical/notes?status=signed')).body.data[0];
    expect((await scoped.get(`/clinical/notes/${note.id}`)).status).toBe(404);
    expect((await scoped.get('/clinical/notes')).body.data).toEqual([]);
    expect((await scoped.get('/clinical/prescriptions?status=all')).body.data).toEqual([]);
  });
});

describe('product gate', () => {
  it('cancelled Suntek-OPR hides clinical (404); suspended makes it read-only (403)', async () => {
    const setOps = (status) =>
      sys(db, async (x) => {
        const product = await x('products').where({ code: 'SUNTEK_OPS' }).first('id');
        await x('organization_subscriptions')
          .where({ organization_id: t.organization.id, product_id: product.id })
          .update({ status });
      });
    await setOps('suspended');
    try {
      expect((await doctorA.get('/clinical/notes')).status).toBe(200);
      const blocked = await start(doctorA, { queueEntryId: entries[0].id });
      expect(blocked.status).toBe(403);
      expect(blocked.body.error.code).toBe('PRODUCT_READ_ONLY');
      await setOps('cancelled');
      expect((await doctorA.get('/clinical/notes')).status).toBe(404);
    } finally {
      await setOps('active');
    }
  });

  it('the clinical module is active in the product catalog', async () => {
    const row = await sys(db, (x) =>
      x('product_modules as m')
        .join('products as p', 'p.id', 'm.product_id')
        .where({ 'p.code': 'SUNTEK_OPS', 'm.code': 'clinical' })
        .first('m.status'),
    );
    expect(row.status).toBe('active');
  });
});
