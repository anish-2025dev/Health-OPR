import { withTenant } from '../../../../core/db.js';
import { AppError, conflict, forbidden, notFound } from '../../../../core/errors.js';
import { recordAudit } from '../../../../shared/audit/index.js';
import {
  admitIntoEncounter,
  assertDoctorAtBranch,
  dischargeEncounter,
  openInpatientEncounter,
} from '../encounters/index.js';
import { PERMISSIONS as P } from '../../../../shared/staff-access/permissions.js';
import * as repo from './ipd.repository.js';
import {
  bedRefusal,
  bedStatusChangeRefusal,
  bedSummary,
  isActiveAdmission,
  normalizeBedCodes,
  sameIdempotentRequest,
} from './ipd.rules.js';

const inBranchScope = (auth, branchId) =>
  auth.branchIds === null || auth.branchIds.includes(branchId);
const invalid = (message) => new AppError(400, 'VALIDATION_ERROR', message);
const canSeeNotes = (auth) => auth.permissions.has(P.IPD_NOTES);

const BED_MESSAGES = {
  WARD_INACTIVE: 'This ward is closed',
  BED_OCCUPIED: 'This bed is occupied. Choose another bed.',
  BED_IN_MAINTENANCE: 'This bed is under maintenance. Choose another bed.',
};
const bedConflict = (code) => conflict(code, BED_MESSAGES[code]);
const keyReused = () =>
  conflict('IDEMPOTENCY_KEY_REUSED', 'This request key was already used for another request');

/** Unique violations that can only come from two requests racing each other. */
function translateUnique(err) {
  if (err.code !== '23505') return err;
  const c = err.constraint ?? '';
  if (c === 'ipd_one_active_per_bed') return bedConflict('BED_OCCUPIED');
  if (c === 'ipd_one_active_per_patient') {
    return conflict('PATIENT_ALREADY_ADMITTED', 'This patient is already admitted');
  }
  if (/idempotency_key/.test(c)) return keyReused();
  if (/wards_organization_id_branch_id_name/.test(c)) {
    return conflict('WARD_EXISTS', 'A ward with this name already exists in this branch');
  }
  if (/beds_organization_id_branch_id_bed_code/.test(c)) {
    return conflict('BED_CODE_EXISTS', 'One of these bed codes is already used in this branch');
  }
  return err;
}

// ------------------------------------------------------------------------------ presenters
const presentWard = (w, beds = []) => ({
  id: w.id,
  name: w.name,
  wardType: w.ward_type,
  status: w.status,
  branch: { id: w.branch_id, name: w.branch_name ?? null },
  beds: bedSummary(beds),
});

const presentBed = (b) => ({
  id: b.id,
  bedCode: b.bed_code,
  status: b.status,
  branchId: b.branch_id,
  ward: { id: b.ward_id, name: b.ward_name, wardType: b.ward_type },
  admission: b.admission_id
    ? {
        id: b.admission_id,
        admittedAt: b.admitted_at,
        patient: { id: b.patient_id, fullName: b.patient_name, patientNumber: b.patient_number },
      }
    : null,
});

const presentAdmission = (auth) => (a) => ({
  id: a.id,
  status: a.status,
  patient: { id: a.patient_id, fullName: a.patient_name, patientNumber: a.patient_number },
  branch: { id: a.branch_id, name: a.branch_name },
  ward: { id: a.ward_id, name: a.ward_name, wardType: a.ward_type },
  bed: { id: a.bed_id, bedCode: a.bed_code },
  attendingDoctor: a.attending_doctor_id
    ? { id: a.attending_doctor_id, displayName: a.doctor_name }
    : null,
  encounterId: a.encounter_id,
  transferredFromId: a.transferred_from_id,
  transferReason: a.transfer_reason,
  // Clinical text only for clinical staff (ipd.notes); the front desk sees whether it exists.
  admissionNotes: canSeeNotes(auth) ? a.admission_notes : undefined,
  dischargeSummary: canSeeNotes(auth) ? a.discharge_summary : undefined,
  hasDischargeSummary: Boolean(a.discharge_summary),
  admittedAt: a.admitted_at,
  bedAssignedAt: a.bed_assigned_at,
  dischargedAt: a.discharged_at,
  transferredAt: a.transferred_at,
});

// ---------------------------------------------------------------------------- wards & beds
export async function listWards(db, auth, query) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const wards = await repo.listWards(trx, org, query, auth.branchIds);
    const beds = await repo.listBeds(trx, org, { branchId: query.branchId }, auth.branchIds);
    return wards.map((w) =>
      presentWard(
        w,
        beds.filter((b) => b.ward_id === w.id),
      ),
    );
  });
}

export async function createWard(db, auth, audit, body) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const branch = await repo.findBranch(trx, org, body.branchId);
    if (!branch || !inBranchScope(auth, body.branchId)) throw invalid('Unknown branch');
    try {
      const ward = await repo.insertWard(trx, {
        organization_id: org,
        branch_id: body.branchId,
        name: body.name,
        ward_type: body.wardType,
      });
      await recordAudit(trx, {
        ...audit,
        action: 'ipd.ward_created',
        entityType: 'ward',
        entityId: ward.id,
        metadata: { wardType: ward.ward_type },
      });
      return presentWard({ ...ward, branch_name: branch.name });
    } catch (err) {
      throw translateUnique(err);
    }
  });
}

export async function listBeds(db, auth, query) {
  const org = auth.organizationId;
  const rows = await withTenant(db, org, (trx) => repo.listBeds(trx, org, query, auth.branchIds));
  return rows.map(presentBed);
}

export async function createBeds(db, auth, audit, body) {
  const org = auth.organizationId;
  const codes = normalizeBedCodes(body.bedCodes);
  if (codes.length === 0) throw invalid('Enter at least one bed code');
  return withTenant(db, org, async (trx) => {
    const ward = await repo.findWard(trx, org, body.wardId);
    if (!ward || !inBranchScope(auth, ward.branch_id)) throw invalid('Unknown ward');
    if (ward.status !== 'active') throw bedConflict('WARD_INACTIVE');
    try {
      const ids = await repo.insertBeds(
        trx,
        codes.map((code) => ({
          organization_id: org,
          branch_id: ward.branch_id,
          ward_id: ward.id,
          bed_code: code,
        })),
      );
      await recordAudit(trx, {
        ...audit,
        action: 'ipd.beds_created',
        entityType: 'ward',
        entityId: ward.id,
        metadata: { count: ids.length },
      });
      const beds = await repo.listBeds(trx, org, { wardId: ward.id }, null);
      const created = new Set(ids.map((r) => r.id));
      return beds.filter((b) => created.has(b.id)).map(presentBed);
    } catch (err) {
      throw translateUnique(err);
    }
  });
}

/** Maintenance on/off for a free bed. An occupied bed changes only through discharge/transfer. */
export async function updateBedStatus(db, auth, audit, bedId, { status }) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const bed = await repo.findBed(trx, org, bedId, { lock: true });
    if (!bed || !inBranchScope(auth, bed.branch_id)) throw notFound('Bed not found');
    const refusal = bedStatusChangeRefusal(bed.status, status);
    if (refusal === 'BED_OCCUPIED') {
      throw conflict('BED_OCCUPIED', 'An occupied bed changes only by discharge or transfer');
    }
    if (refusal) throw invalid('This bed status cannot be set by hand');
    if (bed.status !== status) {
      await repo.setBedStatus(trx, org, bedId, status);
      await recordAudit(trx, {
        ...audit,
        action: 'ipd.bed_status_changed',
        entityType: 'bed',
        entityId: bedId,
        metadata: { from: bed.status, to: status },
      });
    }
    return presentBed(await repo.findBedView(trx, org, bedId));
  });
}

// ------------------------------------------------------------------------------ admissions
export async function listAdmissions(db, auth, query) {
  const org = auth.organizationId;
  const rows = await withTenant(db, org, (trx) =>
    repo.listAdmissions(trx, org, query, auth.branchIds),
  );
  return rows.map(presentAdmission(auth));
}

function assertNotesAllowed(auth, text) {
  if (text && !canSeeNotes(auth)) {
    throw forbidden('Only clinical staff can write admission notes or discharge summaries');
  }
}

/**
 * The earlier request with this Idempotency-Key, or null. A different request (other patient, bed,
 * person or source admission) reusing the key is refused.
 */
async function replayOf(trx, org, key, expected) {
  if (!key) return null;
  const existing = await repo.findAdmissionByKey(trx, org, key);
  if (!existing) return null;
  if (!sameIdempotentRequest(existing, expected)) throw keyReused();
  return existing;
}

/**
 * Admits a patient to a free bed in one transaction: lock the bed, check it is free, check the
 * Idempotency-Key again under the lock (a parallel retry then sees the first admission), open or
 * reuse the encounter, insert the admission, mark the bed occupied and write the audit entry.
 */
export async function admit(db, auth, audit, body, key) {
  const org = auth.organizationId;
  assertNotesAllowed(auth, body.admissionNotes);
  const expected = { patientId: body.patientId, bedId: body.bedId, userId: auth.userId };
  return withTenant(db, org, async (trx) => {
    const view = async (id, replayed) => ({
      admission: presentAdmission(auth)(await repo.findAdmissionView(trx, org, id)),
      replayed,
    });
    const earlier = await replayOf(trx, org, key, expected);
    if (earlier) return view(earlier.id, true);

    const bed = await repo.findBed(trx, org, body.bedId, { lock: true });
    if (!bed || !inBranchScope(auth, bed.branch_id)) throw notFound('Bed not found');
    const committed = await replayOf(trx, org, key, expected);
    if (committed) return view(committed.id, true);

    const ward = await repo.findWard(trx, org, bed.ward_id);
    const refusal = bedRefusal(bed, ward);
    if (refusal) throw bedConflict(refusal);
    const patient = await repo.findPatient(trx, org, body.patientId);
    if (!patient) throw notFound('Patient not found');
    if (patient.status !== 'active') {
      throw conflict('PATIENT_INACTIVE', 'This patient record is not active');
    }
    if (await repo.findActiveAdmissionOfPatient(trx, org, body.patientId)) {
      throw conflict('PATIENT_ALREADY_ADMITTED', 'This patient is already admitted');
    }
    if (body.attendingDoctorId) {
      await assertDoctorAtBranch(trx, org, body.attendingDoctorId, bed.branch_id);
    }
    try {
      const encounter = body.encounterId
        ? await admitIntoEncounter(trx, org, body.encounterId, {
            patientId: body.patientId,
            branchId: bed.branch_id,
          })
        : await openInpatientEncounter(trx, org, {
            branchId: bed.branch_id,
            patientId: body.patientId,
            doctorId: body.attendingDoctorId,
            userId: auth.userId,
          });
      const admission = await repo.insertAdmission(trx, {
        organization_id: org,
        branch_id: bed.branch_id,
        patient_id: body.patientId,
        encounter_id: encounter.id,
        bed_id: bed.id,
        attending_doctor_id: body.attendingDoctorId ?? null,
        admission_notes: body.admissionNotes ?? null,
        idempotency_key: key ?? null,
        admitted_by_user_id: auth.userId,
      });
      await repo.setBedStatus(trx, org, bed.id, 'occupied');
      await recordAudit(trx, {
        ...audit,
        action: 'ipd.admitted',
        entityType: 'ipd_admission',
        entityId: admission.id,
        metadata: { bedId: bed.id, wardId: bed.ward_id, encounterId: encounter.id },
      });
      return view(admission.id, false);
    } catch (err) {
      throw translateUnique(err);
    }
  });
}

async function loadActiveAdmission(trx, auth, id) {
  const admission = await repo.findAdmission(trx, auth.organizationId, id, { lock: true });
  if (!admission || !inBranchScope(auth, admission.branch_id)) {
    throw notFound('Admission not found');
  }
  if (!isActiveAdmission(admission)) {
    throw conflict('ADMISSION_ENDED', 'This patient has already been discharged or moved');
  }
  return admission;
}

/** Discharges: lock the admission and its bed, end both, free the bed, end the encounter. */
export async function discharge(db, auth, audit, id, body) {
  const org = auth.organizationId;
  assertNotesAllowed(auth, body.dischargeSummary);
  return withTenant(db, org, async (trx) => {
    const admission = await loadActiveAdmission(trx, auth, id);
    await repo.findBed(trx, org, admission.bed_id, { lock: true });
    await repo.updateAdmission(trx, org, id, {
      status: 'discharged',
      discharged_at: trx.fn.now(),
      discharged_by_user_id: auth.userId,
      discharge_summary: body.dischargeSummary ?? null,
    });
    await repo.setBedStatus(trx, org, admission.bed_id, 'available');
    await dischargeEncounter(trx, org, admission.encounter_id);
    await recordAudit(trx, {
      ...audit,
      action: 'ipd.discharged',
      entityType: 'ipd_admission',
      entityId: id,
      metadata: { bedId: admission.bed_id, withSummary: Boolean(body.dischargeSummary) },
    });
    return presentAdmission(auth)(await repo.findAdmissionView(trx, org, id));
  });
}

/**
 * Moves an admitted patient to another free bed of the same branch: the current admission ends as
 * `transferred`, a new one starts in the new bed (same encounter and admission time), the old bed
 * is freed and the new one occupied. Both beds are locked in id order.
 */
export async function transfer(db, auth, audit, id, body, key) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const view = async (admissionId, replayed) => ({
      admission: presentAdmission(auth)(await repo.findAdmissionView(trx, org, admissionId)),
      replayed,
    });
    const expectedFor = (patientId) => ({
      patientId,
      bedId: body.bedId,
      userId: auth.userId,
      fromAdmissionId: id,
    });
    if (key) {
      const existing = await repo.findAdmissionByKey(trx, org, key);
      if (existing) {
        if (!sameIdempotentRequest(existing, expectedFor(existing.patient_id))) throw keyReused();
        return view(existing.id, true);
      }
    }
    const current = await repo.findAdmission(trx, org, id, { lock: true });
    if (!current || !inBranchScope(auth, current.branch_id)) throw notFound('Admission not found');
    const committed = await replayOf(trx, org, key, expectedFor(current.patient_id));
    if (committed) return view(committed.id, true);
    if (!isActiveAdmission(current)) {
      throw conflict('ADMISSION_ENDED', 'This patient has already been discharged or moved');
    }
    if (body.bedId === current.bed_id) throw invalid('The patient is already in this bed');

    const beds = await repo.lockBeds(trx, org, [current.bed_id, body.bedId]);
    const target = beds.find((b) => b.id === body.bedId);
    if (!target || !inBranchScope(auth, target.branch_id)) throw notFound('Bed not found');
    if (target.branch_id !== current.branch_id) {
      throw invalid('Choose a bed in the same branch');
    }
    const refusal = bedRefusal(target, await repo.findWard(trx, org, target.ward_id));
    if (refusal) throw bedConflict(refusal);
    try {
      // End the current row first: the database allows one active admission per patient.
      await repo.updateAdmission(trx, org, id, {
        status: 'transferred',
        transferred_at: trx.fn.now(),
      });
      const moved = await repo.insertAdmission(trx, {
        organization_id: org,
        branch_id: current.branch_id,
        patient_id: current.patient_id,
        encounter_id: current.encounter_id,
        bed_id: target.id,
        attending_doctor_id: current.attending_doctor_id,
        admission_notes: current.admission_notes,
        transfer_reason: body.reason ?? null,
        admitted_at: current.admitted_at,
        transferred_from_id: current.id,
        idempotency_key: key ?? null,
        admitted_by_user_id: auth.userId,
      });
      await repo.setBedStatus(trx, org, current.bed_id, 'available');
      await repo.setBedStatus(trx, org, target.id, 'occupied');
      await recordAudit(trx, {
        ...audit,
        action: 'ipd.transferred',
        entityType: 'ipd_admission',
        entityId: moved.id,
        metadata: { fromAdmissionId: current.id, fromBedId: current.bed_id, toBedId: target.id },
      });
      return view(moved.id, false);
    } catch (err) {
      throw translateUnique(err);
    }
  });
}
