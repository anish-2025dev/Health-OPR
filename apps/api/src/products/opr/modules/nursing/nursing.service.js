import { withTenant } from '../../../../core/db.js';
import { AppError, conflict, notFound } from '../../../../core/errors.js';
import { recordAudit } from '../../../../shared/audit/index.js';
import * as repo from './nursing.repository.js';
import { administeredAtRefusal, marEntryRefusal, medicineNameMatches } from './mar.rules.js';
import { FLUIDS, VITALS, flagsFor, sameObservationRequest, vitalByKey } from './nursing.rules.js';

const inBranchScope = (auth, branchId) =>
  auth.branchIds === null || auth.branchIds.includes(branchId);
const invalid = (message) => new AppError(400, 'VALIDATION_ERROR', message);
const keyReused = () =>
  conflict('IDEMPOTENCY_KEY_REUSED', 'This request key was already used for another request');
const admissionEnded = () =>
  conflict(
    'ADMISSION_ENDED',
    'This patient is no longer admitted; observations are recorded only during the stay',
  );
// Clocks on phones and ward computers drift a little: a reading "now" may arrive slightly ahead.
const FUTURE_SLACK_MS = 5 * 60_000;
const DAY_MS = 86_400_000;

function translateUnique(err) {
  if (err.code !== '23505') return err;
  const c = err.constraint ?? '';
  if (c === 'nursing_observations_one_correction') {
    return conflict(
      'ALREADY_CORRECTED',
      'This reading was already corrected; correct the newer one',
    );
  }
  if (/idempotency_key/.test(c)) return keyReused();
  return err;
}

// ------------------------------------------------------------------------------ presenters
const rangeMap = (rows) => new Map(rows.map((r) => [r.vital, r]));

function presentRanges(rows) {
  const byKey = rangeMap(rows);
  return VITALS.map((v) => {
    const r = byKey.get(v.key);
    return {
      vital: v.key,
      label: v.label,
      unit: v.unit,
      // Input limits of the form (typing-error guard), not clinical values.
      inputMin: v.min,
      inputMax: v.max,
      low: r?.low ?? null,
      high: r?.high ?? null,
      note: r?.note ?? null,
      updatedBy: r?.updated_by_name ?? null,
      updatedAt: r?.updated_at ?? null,
    };
  });
}

function presentObservation(o, ranges) {
  const { flags, alerts } = flagsFor(o, ranges);
  const vitals = {};
  for (const v of VITALS) vitals[v.key] = o[v.column] ?? null;
  return {
    id: o.id,
    admissionId: o.admission_id,
    patientId: o.patient_id,
    recordedAt: o.recorded_at,
    enteredAt: o.created_at,
    recordedBy: o.recorded_by_name ?? null,
    vitals,
    intakeMl: o.intake_ml ?? null,
    outputMl: o.output_ml ?? null,
    note: o.note,
    flags,
    alerts,
    correctsId: o.corrects_id,
    correctionReason: o.correction_reason,
    // Set when a later correction replaced this reading (it then no longer counts).
    correctedById: o.corrected_by_id ?? null,
  };
}

const presentAdmission = (a) => ({
  id: a.id,
  status: a.status,
  patient: { id: a.patient_id, fullName: a.patient_name, patientNumber: a.patient_number },
  branch: { id: a.branch_id, name: a.branch_name },
  ward: { id: a.ward_id, name: a.ward_name, wardType: a.ward_type },
  bed: { bedCode: a.bed_code },
  attendingDoctor: a.doctor_name ?? null,
  admittedAt: a.admitted_at,
  dischargedAt: a.discharged_at,
  transferredAt: a.transferred_at,
});

// ---------------------------------------------------------------------------------- ranges
export async function getRanges(db, auth) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => presentRanges(await repo.listRanges(trx, org)));
}

/**
 * Sets the organization's alert ranges (owner, admin or clinic manager). The ranges belong to the
 * whole organization, so staff limited to some branches cannot change them. Old and new values go
 * to the audit log.
 */
export async function updateRanges(db, auth, audit, body) {
  const org = auth.organizationId;
  if (auth.branchIds !== null) {
    throw conflict(
      'RANGES_ORG_WIDE',
      'Alert ranges apply to every branch; only organization-wide staff change them',
    );
  }
  return withTenant(db, org, async (trx) => {
    const before = rangeMap(await repo.lockRanges(trx, org));
    const changes = {};
    for (const r of body.ranges) {
      const old = before.get(r.vital);
      const note = body.note === undefined ? (old?.note ?? null) : body.note;
      await repo.upsertRange(trx, {
        organization_id: org,
        vital: r.vital,
        low: r.low,
        high: r.high,
        unit: vitalByKey(r.vital).unit,
        note,
        updated_by_user_id: auth.userId,
        updated_at: new Date(),
      });
      const same = (a, b) => (a === null ? b === null : b !== null && Number(a) === Number(b));
      if (!same(old?.low ?? null, r.low) || !same(old?.high ?? null, r.high)) {
        changes[r.vital] = {
          from: [old?.low ?? null, old?.high ?? null],
          to: [r.low, r.high],
        };
      }
    }
    await recordAudit(trx, {
      ...audit,
      action: 'nursing.ranges_updated',
      entityType: 'vital_alert_ranges',
      entityId: org,
      metadata: { changes, note: body.note ?? undefined },
    });
    return presentRanges(await repo.listRanges(trx, org));
  });
}

// ---------------------------------------------------------------------------- ward patients
/**
 * Patients in a bed now, with their latest current readings and flags, and how many readings were
 * taken in the last 24 hours.
 */
export async function listWardPatients(db, auth, query) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const admissions = await repo.listActiveAdmissions(trx, org, query, auth.branchIds);
    const ranges = rangeMap(await repo.listRanges(trx, org));
    const encounters = [...new Set(admissions.map((a) => a.encounter_id))];
    const latest = encounters.length ? await repo.latestPerEncounter(trx, org, encounters) : [];
    const counts = encounters.length
      ? await repo.countsSince(trx, org, encounters, new Date(Date.now() - DAY_MS))
      : [];
    const latestBy = new Map(latest.map((o) => [o.encounter_id, o]));
    const countBy = new Map(counts.map((c) => [c.encounter_id, c.n]));
    return {
      data: admissions.map((a) => {
        const last = latestBy.get(a.encounter_id);
        return {
          admission: presentAdmission(a),
          latest: last ? presentObservation(last, ranges) : null,
          readingsLast24h: countBy.get(a.encounter_id) ?? 0,
        };
      }),
      rangesSet: ranges.size > 0,
    };
  });
}

async function loadAdmission(trx, auth, id) {
  const a = await repo.findAdmissionView(trx, auth.organizationId, id);
  if (!a || !inBranchScope(auth, a.branch_id)) throw notFound('Admission not found');
  return a;
}

/** The chart of a stay: every observation (including replaced ones), newest first. */
export async function listObservations(db, auth, id, { limit }) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const a = await loadAdmission(trx, auth, id);
    const rangeRows = await repo.listRanges(trx, org);
    const ranges = rangeMap(rangeRows);
    const rows = await repo.listForEncounter(trx, org, a.encounter_id, limit);
    return {
      admission: presentAdmission(a),
      data: rows.map((o) => presentObservation(o, ranges)),
      ranges: presentRanges(rangeRows),
    };
  });
}

// ------------------------------------------------------------------------------- recording
const columnsOf = (body) => {
  const row = {};
  for (const v of [...VITALS, ...FLUIDS]) row[v.column] = body[v.field] ?? null;
  row.note = body.note ?? null;
  return row;
};

/** When the reading was taken: now, or earlier during this stay (late charting). */
function recordedAtOf(body, admission, fallback = new Date()) {
  if (!body.recordedAt) return fallback;
  const at = new Date(body.recordedAt);
  if (at.getTime() > Date.now() + FUTURE_SLACK_MS) {
    throw invalid('The reading time is in the future');
  }
  if (at < new Date(admission.admitted_at)) {
    throw invalid('The reading time is before the patient was admitted');
  }
  return at;
}

async function replayOf(trx, auth, key, expected) {
  const org = auth.organizationId;
  await repo.lockKey(trx, org, key);
  const earlier = await repo.findByKey(trx, org, key);
  if (!earlier) return null;
  if (!sameObservationRequest(earlier, { ...expected, userId: auth.userId })) throw keyReused();
  return earlier;
}

async function observationView(trx, org, id) {
  const ranges = rangeMap(await repo.listRanges(trx, org));
  return presentObservation(await repo.findObservationView(trx, org, id), ranges);
}

const recordedVitals = (row) =>
  [...VITALS, ...FLUIDS].filter((v) => row[v.column] !== null).map((v) => v.field);

/**
 * Records a set of readings for an admitted patient (nurse or manager), once per Idempotency-Key.
 * The admission is share-locked, so a discharge or transfer committing at the same moment is seen;
 * only `admitted` admissions take readings (the database checks this again).
 */
export async function recordObservation(db, auth, audit, admissionId, body, key) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const earlier = await replayOf(trx, auth, key, { admissionId });
    if (earlier)
      return { observation: await observationView(trx, org, earlier.id), replayed: true };
    const admission = await repo.findAdmissionForRecording(trx, org, admissionId);
    if (!admission || !inBranchScope(auth, admission.branch_id)) {
      throw notFound('Admission not found');
    }
    if (admission.status !== 'admitted') throw admissionEnded();
    const columns = columnsOf(body);
    let obs;
    try {
      obs = await repo.insertObservation(trx, {
        organization_id: org,
        branch_id: admission.branch_id,
        admission_id: admission.id,
        patient_id: admission.patient_id,
        recorded_at: recordedAtOf(body, admission),
        recorded_by_user_id: auth.userId,
        idempotency_key: key,
        ...columns,
      });
    } catch (err) {
      throw translateUnique(err);
    }
    await recordAudit(trx, {
      ...audit,
      action: 'nursing.observation_recorded',
      entityType: 'nursing_observation',
      entityId: obs.id,
      // Which readings were taken, never their values or the note (clinical data).
      metadata: {
        admissionId,
        patientId: admission.patient_id,
        readings: recordedVitals(columns),
        withNote: Boolean(columns.note),
      },
    });
    return { observation: await observationView(trx, org, obs.id), replayed: false };
  });
}

/**
 * Corrects a reading: a new row with the full corrected readings and a reason replaces it (the
 * original stays, marked as replaced). Only while the stay is active; after a bed transfer the
 * correction belongs to the current admission. A reading is replaced at most once.
 */
export async function correctObservation(db, auth, audit, id, body, key) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const earlier = await replayOf(trx, auth, key, { correctsId: id });
    if (earlier) {
      return { observation: await observationView(trx, org, earlier.id), replayed: true };
    }
    const original = await repo.findObservation(trx, org, id, { lock: true });
    if (!original || !inBranchScope(auth, original.branch_id)) {
      throw notFound('Observation not found');
    }
    if (await repo.findCorrectionOf(trx, org, id)) {
      throw conflict(
        'ALREADY_CORRECTED',
        'This reading was already corrected; correct the newer one',
      );
    }
    const admission = await repo.findActiveAdmissionOfEncounter(trx, org, original.encounter_id);
    if (!admission || !inBranchScope(auth, admission.branch_id)) throw admissionEnded();
    const columns = columnsOf(body);
    let obs;
    try {
      obs = await repo.insertObservation(trx, {
        organization_id: org,
        branch_id: admission.branch_id,
        admission_id: admission.id,
        patient_id: original.patient_id,
        recorded_at: recordedAtOf(body, admission, original.recorded_at),
        recorded_by_user_id: auth.userId,
        idempotency_key: key,
        corrects_id: id,
        correction_reason: body.reason,
        ...columns,
      });
    } catch (err) {
      throw translateUnique(err);
    }
    await recordAudit(trx, {
      ...audit,
      action: 'nursing.observation_corrected',
      entityType: 'nursing_observation',
      entityId: obs.id,
      metadata: {
        correctsId: id,
        admissionId: admission.id,
        patientId: original.patient_id,
        readings: recordedVitals(columns),
      },
    });
    return { observation: await observationView(trx, org, obs.id), replayed: false };
  });
}

// ----------------------------------------------------------------------------------- MAR
const presentMar = (m) => ({
  id: m.id,
  admissionId: m.admission_id,
  prescriptionItemId: m.prescription_item_id,
  medicineName: m.medicine_name,
  doseGiven: m.dose_given,
  route: m.route,
  status: m.status,
  note: m.note,
  administeredAt: m.administered_at,
  nurseName: m.nurse_name ?? null,
  createdAt: m.created_at,
});

export async function listMar(db, auth, admissionId, { limit }) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const admission = await repo.findAdmissionView(trx, org, admissionId);
    if (!admission || !inBranchScope(auth, admission.branch_id)) {
      throw notFound('Admission not found');
    }
    const rows = await repo.listMarForEncounter(trx, org, admission.encounter_id, limit);
    return { data: rows.map(presentMar) };
  });
}

export async function recordMar(db, auth, audit, admissionId, body, key) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const existing = await repo.findMarByKey(trx, org, key);
    if (existing) {
      if (
        !inBranchScope(auth, existing.branch_id) ||
        existing.admission_id !== admissionId ||
        existing.nurse_user_id !== auth.userId ||
        !medicineNameMatches(existing.medicine_name, body.medicineName) ||
        (existing.dose_given ?? null) !== (body.doseGiven ?? null) ||
        existing.status !== body.status ||
        (existing.note ?? null) !== (body.note ?? null) ||
        (existing.prescription_item_id ?? null) !== (body.prescriptionItemId ?? null)
      ) {
        throw keyReused();
      }
      return { entry: presentMar(await repo.findMarView(trx, org, existing.id)), replayed: true };
    }
    const admission = await repo.findAdmissionForRecording(trx, org, admissionId);
    if (!admission || !inBranchScope(auth, admission.branch_id)) {
      throw notFound('Admission not found');
    }
    const refusal = marEntryRefusal({
      status: body.status,
      doseGiven: body.doseGiven,
      note: body.note,
      admissionStatus: admission.status,
    });
    if (refusal === 'ADMISSION_NOT_ACTIVE') throw admissionEnded();
    if (refusal === 'MAR_DOSE_REQUIRED') {
      throw invalid('Enter the dose given when marking a dose as given');
    }
    if (refusal) throw conflict(refusal, 'Invalid medication administration entry');

    const timeRefusal = administeredAtRefusal({
      administeredAt: body.administeredAt,
      admittedAt: admission.admitted_at,
      futureSlackMs: FUTURE_SLACK_MS,
    });
    if (timeRefusal === 'ADMINISTERED_IN_FUTURE') {
      throw invalid('The administration time is in the future');
    }
    if (timeRefusal === 'ADMINISTERED_BEFORE_ADMISSION') {
      throw invalid('The administration time is before the patient was admitted');
    }
    if (timeRefusal) throw invalid('The administration time is invalid');

    let medicineName = body.medicineName;
    let route = body.route ?? null;
    if (body.prescriptionItemId) {
      if (!auth.modules?.clinical) {
        throw conflict(
          'MODULE_DISABLED',
          'Linking MAR entries to prescriptions requires the clinical module to be switched on',
        );
      }
      const rxItem = await repo.findPrescriptionItem(trx, org, body.prescriptionItemId);
      if (!rxItem || rxItem.patient_id !== admission.patient_id) {
        throw notFound('Prescription item not found for this patient');
      }
      if (rxItem.status !== 'signed') {
        throw conflict(
          'PRESCRIPTION_NOT_SIGNED',
          'Only signed prescription items can be recorded on MAR',
        );
      }
      if (!medicineNameMatches(body.medicineName, rxItem.medicine_name)) {
        throw conflict(
          'PRESCRIPTION_ITEM_MISMATCH',
          `Medicine name does not match the signed prescription item (${rxItem.medicine_name})`,
        );
      }
      medicineName = rxItem.medicine_name;
      route = route ?? rxItem.route ?? null;
    }

    let entry;
    try {
      entry = await repo.insertMar(trx, {
        organization_id: org,
        branch_id: admission.branch_id,
        admission_id: admission.id,
        patient_id: admission.patient_id,
        prescription_item_id: body.prescriptionItemId ?? null,
        medicine_name: medicineName,
        dose_given: body.doseGiven ?? null,
        route,
        status: body.status,
        note: body.note ?? null,
        administered_at: body.administeredAt ? new Date(body.administeredAt) : trx.fn.now(),
        nurse_user_id: auth.userId,
        idempotency_key: key,
      });
    } catch (err) {
      if (err.code === '23505' && /idempotency_key/.test(err.constraint ?? '')) throw keyReused();
      throw err;
    }
    await recordAudit(trx, {
      ...audit,
      action: 'nursing.mar_recorded',
      entityType: 'medication_administration',
      entityId: entry.id,
      metadata: { admissionId, patientId: admission.patient_id, status: entry.status },
    });
    return { entry: presentMar(await repo.findMarView(trx, org, entry.id)), replayed: false };
  });
}
