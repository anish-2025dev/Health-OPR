import { withTenant } from '../../../../core/db.js';
import { AppError, conflict, notFound } from '../../../../core/errors.js';
import { recordAudit } from '../../../../shared/audit/index.js';
import * as repo from './encounters.repository.js';
import { canAdmitInto, canChangeStatusByHand, isEditable } from './encounters.rules.js';

const inBranchScope = (auth, branchId) =>
  auth.branchIds === null || auth.branchIds.includes(branchId);

export const presentEncounter = (e) => ({
  id: e.id,
  branch: { id: e.branch_id, name: e.branch_name ?? null },
  patient: {
    id: e.patient_id,
    fullName: e.patient_name ?? null,
    patientNumber: e.patient_number ?? null,
  },
  doctor: e.doctor_id ? { id: e.doctor_id, displayName: e.doctor_name ?? null } : null,
  appointmentId: e.appointment_id,
  queueEntryId: e.queue_entry_id,
  visitType: e.visit_type,
  departmentName: e.department_name,
  status: e.status,
  startedAt: e.started_at,
  endedAt: e.ended_at,
  createdAt: e.created_at,
});

const invalid = (message) => new AppError(400, 'VALIDATION_ERROR', message);

async function assertActivePatient(trx, org, patientId) {
  const patient = await repo.findPatient(trx, org, patientId);
  if (!patient) throw notFound('Patient not found');
  if (patient.status !== 'active')
    throw new AppError(409, 'PATIENT_INACTIVE', 'This patient record is not active');
}

/** A doctor must exist and work at the encounter's branch. */
export async function assertDoctorAtBranch(trx, org, doctorId, branchId) {
  const doctor = await repo.findDoctor(trx, org, doctorId);
  if (!doctor || doctor.branch_id !== branchId) throw invalid('Unknown doctor for this branch');
  if (doctor.status !== 'active')
    throw new AppError(409, 'DOCTOR_INACTIVE', 'This doctor is not active');
}

export async function listEncounters(db, auth, query) {
  const org = auth.organizationId;
  if (query.branchId && !inBranchScope(auth, query.branchId)) return [];
  const rows = await withTenant(db, org, (trx) =>
    repo.listEncounters(trx, org, query, auth.branchIds),
  );
  return rows.map(presentEncounter);
}

export async function createEncounter(db, auth, audit, body) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const branch = await repo.findBranch(trx, org, body.branchId);
    if (!branch || !inBranchScope(auth, body.branchId)) throw invalid('Unknown branch');
    await assertActivePatient(trx, org, body.patientId);
    if (body.doctorId) await assertDoctorAtBranch(trx, org, body.doctorId, body.branchId);
    for (const [id, find, label] of [
      [body.appointmentId, repo.findAppointment, 'appointment'],
      [body.queueEntryId, repo.findQueueEntry, 'queue entry'],
    ]) {
      if (!id) continue;
      const row = await find(trx, org, id);
      if (!row || row.patient_id !== body.patientId || row.branch_id !== body.branchId) {
        throw invalid(`Unknown ${label} for this patient and branch`);
      }
    }
    const created = await repo.insertEncounter(trx, {
      organization_id: org,
      branch_id: body.branchId,
      patient_id: body.patientId,
      doctor_id: body.doctorId ?? null,
      appointment_id: body.appointmentId ?? null,
      queue_entry_id: body.queueEntryId ?? null,
      visit_type: body.visitType,
      department_name: body.departmentName ?? null,
      created_by_user_id: auth.userId,
    });
    await recordAudit(trx, {
      ...audit,
      action: 'encounter.created',
      entityType: 'encounter',
      entityId: created.id,
      metadata: { visitType: created.visit_type },
    });
    return presentEncounter(await repo.findEncounterView(trx, org, created.id));
  });
}

export async function updateEncounter(db, auth, audit, id, body) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const current = await repo.findEncounter(trx, org, id, { lock: true });
    if (!current || !inBranchScope(auth, current.branch_id)) throw notFound('Encounter not found');
    const patch = {};
    if (body.status !== undefined && body.status !== current.status) {
      if (!canChangeStatusByHand(current.status, body.status)) {
        throw conflict(
          'INVALID_TRANSITION',
          `An encounter that is ${current.status} cannot be ${body.status}`,
        );
      }
      patch.status = body.status;
      if (body.status === 'closed') patch.ended_at = trx.fn.now();
    }
    if (body.doctorId !== undefined || body.departmentName !== undefined) {
      if (!isEditable(current.status))
        throw conflict('ENCOUNTER_ENDED', 'This visit has ended and can no longer be changed');
      if (body.doctorId) await assertDoctorAtBranch(trx, org, body.doctorId, current.branch_id);
      if (body.doctorId !== undefined) patch.doctor_id = body.doctorId;
      if (body.departmentName !== undefined) patch.department_name = body.departmentName;
    }
    if (Object.keys(patch).length) {
      await repo.updateEncounter(trx, org, id, patch);
      await recordAudit(trx, {
        ...audit,
        action: 'encounter.updated',
        entityType: 'encounter',
        entityId: id,
        metadata: { fields: Object.keys(patch).filter((k) => k !== 'ended_at') },
      });
    }
    return presentEncounter(await repo.findEncounterView(trx, org, id));
  });
}

// ---------------------------------------------------------------- used by the IPD module
// These run inside the caller's transaction (admission/discharge must be atomic with the bed).

/** Opens an inpatient encounter for a new admission. */
export function openInpatientEncounter(trx, org, { branchId, patientId, doctorId, userId }) {
  return repo.insertEncounter(trx, {
    organization_id: org,
    branch_id: branchId,
    patient_id: patientId,
    doctor_id: doctorId ?? null,
    visit_type: 'ipd',
    status: 'admitted',
    created_by_user_id: userId,
  });
}

/**
 * Opens an outpatient visit for a consultation started from a queue token or an appointment
 * (HMS P7). The caller has checked the patient, branch and the token/appointment.
 */
export function openOutpatientEncounter(
  trx,
  org,
  { branchId, patientId, doctorId, appointmentId, queueEntryId, userId },
) {
  return repo.insertEncounter(trx, {
    organization_id: org,
    branch_id: branchId,
    patient_id: patientId,
    doctor_id: doctorId ?? null,
    appointment_id: appointmentId ?? null,
    queue_entry_id: queueEntryId ?? null,
    visit_type: 'opd',
    created_by_user_id: userId,
  });
}

/** Marks an existing open visit (OPD/emergency) as admitted. */
export async function admitIntoEncounter(trx, org, encounterId, { patientId, branchId }) {
  const enc = await repo.findEncounter(trx, org, encounterId, { lock: true });
  if (!enc || enc.patient_id !== patientId || enc.branch_id !== branchId) {
    throw invalid('Unknown encounter for this patient and branch');
  }
  if (!canAdmitInto(enc.status)) {
    throw conflict('ENCOUNTER_NOT_OPEN', 'This visit is not open; start a new one to admit');
  }
  return repo.updateEncounter(trx, org, encounterId, { status: 'admitted' });
}

/** Ends the encounter of a discharged admission. */
export function dischargeEncounter(trx, org, encounterId) {
  return repo.updateEncounter(trx, org, encounterId, {
    status: 'discharged',
    ended_at: trx.fn.now(),
  });
}
