import { withTenant } from '../../../../core/db.js';
import { AppError, conflict, notFound } from '../../../../core/errors.js';
import { recordAudit } from '../../../../shared/audit/index.js';
import { localDate } from '../clinic/calc.js';
import { openOutpatientEncounter } from '../encounters/index.js';
import { PERMISSIONS as P } from '../../../../shared/staff-access/permissions.js';
import { renderPrescriptionPdf } from './prescription-pdf.js';
import * as repo from './clinical.repository.js';
import {
  ITEM_FIELDS,
  SECTIONS,
  canSee,
  filledSections,
  isAuthor,
  isEditable,
  isPending,
  sameAddendumRequest,
  signProblem,
} from './clinical.rules.js';

const inBranchScope = (auth, branchId) =>
  auth.branchIds === null || auth.branchIds.includes(branchId);
const invalid = (message) => new AppError(400, 'VALIDATION_ERROR', message);
const noteNotFound = () => notFound('Note not found');
const notAuthor = () =>
  new AppError(403, 'NOT_AUTHOR', 'Only the doctor who wrote this note can change or sign it');
const keyReused = () =>
  conflict('IDEMPOTENCY_KEY_REUSED', 'This request key was already used for another request');
const CLOSED_VISIT = ['cancelled'];

// ------------------------------------------------------------------------------ presenters
const presentItem = (i) => ({
  id: i.id,
  lineNo: i.line_no,
  medicineName: i.medicine_name,
  inventoryItem: i.inventory_item_id
    ? {
        id: i.inventory_item_id,
        name: i.inventory_name ?? null,
        strength: i.inventory_strength ?? null,
        unit: i.inventory_unit ?? null,
        branchId: i.inventory_branch_id ?? null,
      }
    : null,
  ...Object.fromEntries(ITEM_FIELDS.map((f) => [f.field, i[f.column] ?? null])),
  quantity: i.quantity,
  dispensed: {
    count: i.dispensed_count ?? 0,
    quantity: i.dispensed_qty ?? 0,
    lastAt: i.last_dispensed_at ?? null,
  },
  pending: isPending(i),
});

const presentPrescriptionHeader = (rx) => ({
  id: rx.id,
  status: rx.status,
  notes: rx.notes,
  signedAt: rx.signed_at,
});

const presentAddendum = (a) => ({
  id: a.id,
  noteId: a.note_id,
  text: a.body,
  author: a.author_name ?? null,
  createdAt: a.created_at,
});

const sectionsOf = (n) => Object.fromEntries(SECTIONS.map((s) => [s.field, n[s.column] ?? null]));

const noteHeader = (n, userId) => ({
  id: n.id,
  status: n.status,
  patient: { id: n.patient_id, fullName: n.patient_name, patientNumber: n.patient_number },
  doctor: { id: n.doctor_id, displayName: n.doctor_name },
  branch: { id: n.branch_id, name: n.branch_name },
  encounter: { id: n.encounter_id, visitType: n.visit_type, startedAt: n.encounter_started_at },
  isMine: isAuthor(n, userId),
  icd10Code: n.icd10_code,
  followUpDate: n.follow_up_date,
  signedAt: n.signed_at,
  createdAt: n.created_at,
  updatedAt: n.updated_at,
});

/** List rows: the header with the complaint and assessment only. */
const presentNoteSummary = (n, userId) => ({
  ...noteHeader(n, userId),
  chiefComplaint: n.chief_complaint,
  assessment: n.assessment,
});

async function noteView(trx, org, auth, id) {
  const n = await repo.findNoteView(trx, org, id);
  const rx = await repo.findPrescriptionOfNote(trx, org, id);
  const items = rx ? await repo.listItems(trx, org, [rx.id]) : [];
  const addenda = await repo.listAddenda(trx, org, [id]);
  return {
    ...noteHeader(n, auth.userId),
    sections: sectionsOf(n),
    prescription: rx ? { ...presentPrescriptionHeader(rx), items: items.map(presentItem) } : null,
    addenda: addenda.map(presentAddendum),
  };
}

// ---------------------------------------------------------------------------- the doctor
async function myDoctor(trx, auth) {
  return repo.findDoctorOfUser(trx, auth.organizationId, auth.userId);
}

async function requireDoctor(trx, auth) {
  const doctor = await myDoctor(trx, auth);
  if (!doctor) {
    throw new AppError(
      403,
      'NOT_A_DOCTOR',
      'Your login is not linked to a doctor profile; ask a clinic manager to link it',
    );
  }
  if (doctor.status !== 'active') {
    throw conflict('DOCTOR_INACTIVE', 'Your doctor profile is not active');
  }
  return doctor;
}

// -------------------------------------------------------------------------------- worklist
const latestNoteBy = (notes) => {
  const map = new Map();
  for (const n of notes) {
    const cur = map.get(n.encounter_id);
    // A draft (work in progress) wins over earlier signed notes.
    if (!cur || (n.status === 'draft' && cur.status !== 'draft')) map.set(n.encounter_id, n);
  }
  return map;
};
const consultationOf = (note) =>
  note ? { noteId: note.id, status: note.status, updatedAt: note.updated_at } : null;

/**
 * A doctor's worklist for a day: their queue tokens (appointments and walk-ins) and their
 * admitted patients, each with the consultation note they have for that visit.
 */
export async function worklist(db, auth, { date }) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const doctor = await myDoctor(trx, auth);
    if (!doctor) return { doctor: null, date: date ?? null, queue: [], inpatients: [] };
    const today = localDate(doctor.timezone);
    const day = date ?? today;
    const entries = inBranchScope(auth, doctor.branch_id)
      ? await repo.listQueueEntriesOfDoctor(trx, org, doctor.id, day)
      : [];
    const encounters = entries.length
      ? await repo.listEncountersOfVisits(
          trx,
          org,
          entries.map((e) => e.id),
          entries.map((e) => e.appointment_id).filter(Boolean),
        )
      : [];
    const encounterOf = (e) =>
      encounters.find(
        (x) =>
          x.queue_entry_id === e.id || (e.appointment_id && x.appointment_id === e.appointment_id),
      ) ?? null;
    const inpatients = await repo.listAdmittedOfDoctor(trx, org, doctor.id, auth.branchIds);
    const encounterIds = [...encounters.map((x) => x.id), ...inpatients.map((a) => a.encounter_id)];
    const notes = latestNoteBy(await repo.listNotesOfEncounters(trx, org, doctor.id, encounterIds));
    return {
      doctor: { id: doctor.id, displayName: doctor.display_name, branchName: doctor.branch_name },
      date: day,
      isToday: day === today,
      queue: entries.map((e) => {
        const enc = encounterOf(e);
        return {
          queueEntryId: e.id,
          token: e.token_number,
          kind: e.kind,
          status: e.status,
          priority: e.priority,
          slotStart: e.slot_start ?? null,
          appointmentId: e.appointment_id,
          patient: { id: e.patient_id, fullName: e.patient_name, patientNumber: e.patient_number },
          encounterId: enc?.id ?? null,
          consultation: consultationOf(enc ? notes.get(enc.id) : null),
        };
      }),
      inpatients: inpatients.map((a) => ({
        admissionId: a.id,
        encounterId: a.encounter_id,
        patient: { id: a.patient_id, fullName: a.patient_name, patientNumber: a.patient_number },
        ward: a.ward_name,
        bedCode: a.bed_code,
        admittedAt: a.admitted_at,
        consultation: consultationOf(notes.get(a.encounter_id)),
      })),
    };
  });
}

// --------------------------------------------------------------------- start a consultation
async function assertActivePatient(trx, org, patientId) {
  const patient = await repo.findPatient(trx, org, patientId);
  if (!patient) throw notFound('Patient not found');
  if (patient.status !== 'active')
    throw conflict('PATIENT_INACTIVE', 'This patient record is not active');
}

/**
 * The encounter a consultation belongs to. From a queue token or appointment: the OPD visit opened
 * for it, or a new one (serialized per visit so two clicks open one encounter). From an admission:
 * the stay's encounter. Or an encounter given directly.
 */
async function resolveEncounter(trx, auth, audit, body) {
  const org = auth.organizationId;
  if (body.queueEntryId || body.appointmentId) {
    let entry;
    let appointment = null;
    if (body.queueEntryId) {
      entry = await repo.findQueueEntry(trx, org, body.queueEntryId);
      if (!entry || !inBranchScope(auth, entry.branch_id)) throw notFound('Queue token not found');
    } else {
      appointment = await repo.findAppointment(trx, org, body.appointmentId);
      if (!appointment || !inBranchScope(auth, appointment.branch_id)) {
        throw notFound('Appointment not found');
      }
      if (CLOSED_VISIT.includes(appointment.status)) {
        throw conflict('VISIT_CANCELLED', 'This appointment was cancelled');
      }
      entry = await repo.findQueueEntryOfAppointment(trx, org, appointment.id);
    }
    if (entry && CLOSED_VISIT.includes(entry.status)) {
      throw conflict('VISIT_CANCELLED', 'This visit was cancelled');
    }
    const visit = entry ?? appointment;
    const appointmentId = entry?.appointment_id ?? appointment?.id ?? null;
    await repo.lockVisit(trx, org, appointmentId ? `a:${appointmentId}` : `q:${entry.id}`);
    const existing = await repo.findEncounterOfVisit(trx, org, {
      queueEntryId: entry?.id,
      appointmentId,
    });
    if (existing) return existing;
    await assertActivePatient(trx, org, visit.patient_id);
    const created = await openOutpatientEncounter(trx, org, {
      branchId: visit.branch_id,
      patientId: visit.patient_id,
      doctorId: visit.doctor_id,
      appointmentId,
      queueEntryId: entry?.id ?? null,
      userId: auth.userId,
    });
    await recordAudit(trx, {
      ...audit,
      action: 'encounter.created',
      entityType: 'encounter',
      entityId: created.id,
      metadata: { visitType: 'opd', from: 'consultation' },
    });
    return created;
  }
  if (body.admissionId) {
    const admission = await repo.findAdmission(trx, org, body.admissionId);
    if (!admission || !inBranchScope(auth, admission.branch_id)) {
      throw notFound('Admission not found');
    }
    return repo.findEncounter(trx, org, admission.encounter_id);
  }
  const encounter = await repo.findEncounter(trx, org, body.encounterId);
  if (!encounter || !inBranchScope(auth, encounter.branch_id)) {
    throw notFound('Encounter not found');
  }
  return encounter;
}

/**
 * Starts a consultation (doctor): opens the visit's encounter if needed and the doctor's draft
 * note for it, or returns the draft they already have (so the call is naturally idempotent: one
 * draft per doctor and encounter, enforced by a unique index).
 */
export async function startConsultation(db, auth, audit, body) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const doctor = await requireDoctor(trx, auth);
    const encounter = await resolveEncounter(trx, auth, audit, body);
    await repo.lockVisit(trx, org, `e:${encounter.id}:${doctor.id}`);
    const draft = await repo.findDraft(trx, org, encounter.id, doctor.id);
    if (draft) return { note: await noteView(trx, org, auth, draft.id), created: false };
    await assertActivePatient(trx, org, encounter.patient_id);
    const note = await repo.insertNote(trx, {
      organization_id: org,
      branch_id: encounter.branch_id,
      patient_id: encounter.patient_id,
      encounter_id: encounter.id,
      doctor_id: doctor.id,
      author_user_id: auth.userId,
    });
    await recordAudit(trx, {
      ...audit,
      action: 'clinical.note_started',
      entityType: 'clinical_note',
      entityId: note.id,
      metadata: { encounterId: encounter.id, patientId: encounter.patient_id },
    });
    return { note: await noteView(trx, org, auth, note.id), created: true };
  });
}

// ------------------------------------------------------------------------------ read notes
/** A note the caller may see: in branch scope, and a draft only for its author. */
async function visibleNote(trx, auth, id, { lock = false } = {}) {
  const note = await repo.findNote(trx, auth.organizationId, id, { lock });
  if (!note || !inBranchScope(auth, note.branch_id) || !canSee(note, auth.userId)) {
    throw noteNotFound();
  }
  return note;
}

export async function listNotes(db, auth, query) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const rows = await repo.listNotes(trx, org, query, auth.userId, auth.branchIds);
    return rows.map((n) => presentNoteSummary(n, auth.userId));
  });
}

export async function getNote(db, auth, id) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    await visibleNote(trx, auth, id);
    return noteView(trx, org, auth, id);
  });
}

// ----------------------------------------------------------------------------- write notes
/** The caller's own draft, locked; others' notes are refused (object ownership). */
async function ownDraft(trx, auth, id) {
  const note = await visibleNote(trx, auth, id, { lock: true });
  if (!isAuthor(note, auth.userId)) throw notAuthor();
  if (!isEditable(note)) {
    throw conflict('NOTE_SIGNED', 'This note is signed and cannot change; add an addendum');
  }
  return note;
}

async function savePrescription(trx, org, note, prescription) {
  const ids = [...new Set(prescription.items.map((i) => i.inventoryItemId).filter(Boolean))];
  if (ids.length) {
    const found = await repo.findInventoryItems(trx, org, ids);
    if (found.length !== ids.length || found.some((i) => i.branch_id !== note.branch_id)) {
      throw invalid('Unknown pharmacy item for this branch');
    }
  }
  let rx = await repo.findPrescriptionOfNote(trx, org, note.id);
  if (!rx) {
    rx = await repo.insertPrescription(trx, {
      organization_id: org,
      branch_id: note.branch_id,
      patient_id: note.patient_id,
      note_id: note.id,
      doctor_id: note.doctor_id,
      notes: prescription.notes ?? null,
    });
  } else if (prescription.notes !== undefined) {
    await repo.updatePrescription(trx, org, rx.id, { notes: prescription.notes });
  }
  await repo.deleteItems(trx, org, rx.id);
  await repo.insertItems(
    trx,
    prescription.items.map((item, i) => ({
      organization_id: org,
      prescription_id: rx.id,
      patient_id: note.patient_id,
      line_no: i + 1,
      medicine_name: item.medicineName,
      inventory_item_id: item.inventoryItemId ?? null,
      ...Object.fromEntries(ITEM_FIELDS.map((f) => [f.column, item[f.field] ?? null])),
      quantity: item.quantity ?? null,
    })),
  );
}

/**
 * Saves the author's draft: the given sections, ICD-10 text, follow-up date and, when sent, the
 * prescription (its lines are replaced as a whole). Audit names the sections, never their text.
 */
export async function saveDraft(db, auth, audit, id, body) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const note = await ownDraft(trx, auth, id);
    const patch = {};
    for (const s of SECTIONS) if (body[s.field] !== undefined) patch[s.column] = body[s.field];
    if (body.icd10Code !== undefined) patch.icd10_code = body.icd10Code;
    if (body.followUpDate !== undefined) patch.follow_up_date = body.followUpDate;
    if (body.prescription) await savePrescription(trx, org, note, body.prescription);
    await repo.updateNote(trx, org, id, patch);
    await recordAudit(trx, {
      ...audit,
      action: 'clinical.note_saved',
      entityType: 'clinical_note',
      entityId: id,
      metadata: {
        patientId: note.patient_id,
        fields: [
          ...SECTIONS.filter((s) => body[s.field] !== undefined).map((s) => s.field),
          ...(body.icd10Code !== undefined ? ['icd10Code'] : []),
          ...(body.followUpDate !== undefined ? ['followUpDate'] : []),
        ],
        prescriptionLines: body.prescription ? body.prescription.items.length : undefined,
      },
    });
    return noteView(trx, org, auth, id);
  });
}

/**
 * Signs the author's draft (clinical.sign). The note and its prescription become immutable
 * (database triggers). Signing a note that the author already signed returns it unchanged.
 */
export async function signNote(db, auth, audit, id) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const note = await visibleNote(trx, auth, id, { lock: true });
    if (!isAuthor(note, auth.userId)) throw notAuthor();
    if (note.status === 'signed') {
      return { note: await noteView(trx, org, auth, id), replayed: true };
    }
    const problem = signProblem(note);
    if (problem) throw conflict('NOTE_INCOMPLETE', problem);
    await repo.updateNote(trx, org, id, {
      status: 'signed',
      signed_at: trx.fn.now(),
      signed_by_user_id: auth.userId,
    });
    await repo.signPrescriptionOfNote(trx, org, id);
    const rx = await repo.findPrescriptionOfNote(trx, org, id);
    const lines = rx ? (await repo.listItems(trx, org, [rx.id])).length : 0;
    await recordAudit(trx, {
      ...audit,
      action: 'clinical.note_signed',
      entityType: 'clinical_note',
      entityId: id,
      metadata: {
        patientId: note.patient_id,
        encounterId: note.encounter_id,
        sections: filledSections(note),
        prescriptionId: rx?.id ?? undefined,
        prescriptionLines: lines,
      },
    });
    return { note: await noteView(trx, org, auth, id), replayed: false };
  });
}

/**
 * Adds an addendum (correction or later information) to the author's signed note, once per
 * Idempotency-Key. Addenda are append-only.
 */
export async function addAddendum(db, auth, audit, id, body, key) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    await repo.lockAddendumKey(trx, org, key);
    const earlier = await repo.findAddendumByKey(trx, org, key);
    if (earlier) {
      if (!sameAddendumRequest(earlier, { noteId: id, userId: auth.userId, body: body.text })) {
        throw keyReused();
      }
      return {
        addendum: presentAddendum(await repo.findAddendumView(trx, org, earlier.id)),
        replayed: true,
      };
    }
    const note = await visibleNote(trx, auth, id, { lock: true });
    if (!isAuthor(note, auth.userId)) throw notAuthor();
    if (note.status !== 'signed') {
      throw conflict('NOTE_NOT_SIGNED', 'This note is still a draft; edit it instead');
    }
    const added = await repo.insertAddendum(trx, {
      organization_id: org,
      note_id: id,
      patient_id: note.patient_id,
      body: body.text,
      author_user_id: auth.userId,
      idempotency_key: key,
    });
    await recordAudit(trx, {
      ...audit,
      action: 'clinical.addendum_added',
      entityType: 'clinical_note_addendum',
      entityId: added.id,
      metadata: { noteId: id, patientId: note.patient_id },
    });
    return {
      addendum: presentAddendum(await repo.findAddendumView(trx, org, added.id)),
      replayed: false,
    };
  });
}

// --------------------------------------------------------------------------- prescriptions
async function presentPrescriptions(trx, org, rows) {
  const items = await repo.listItems(
    trx,
    org,
    rows.map((r) => r.id),
  );
  return rows.map((rx) => ({
    ...presentPrescriptionHeader(rx),
    patient: { id: rx.patient_id, fullName: rx.patient_name, patientNumber: rx.patient_number },
    doctor: rx.doctor_name,
    branch: { id: rx.branch_id, name: rx.branch_name },
    items: items.filter((i) => i.prescription_id === rx.id).map(presentItem),
  }));
}

/**
 * Signed prescriptions (pharmacy view, prescriptions.read): medicines and the doctor's
 * instructions, with what was dispensed against each line. Never the consultation note.
 */
export async function listPrescriptions(db, auth, query) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    if (query.branchId && !inBranchScope(auth, query.branchId)) return [];
    const rows = await repo.listSignedPrescriptions(trx, org, query, auth.branchIds);
    return presentPrescriptions(trx, org, rows);
  });
}

/**
 * Used by the pharmacy module inside its dispense transaction: the prescription line must belong
 * to a signed prescription of the same patient.
 */
export async function assertDispensablePrescriptionItem(
  trx,
  org,
  { prescriptionItemId, patientId },
) {
  const item = await repo.findItemForDispense(trx, org, prescriptionItemId);
  if (!item || item.patient_id !== patientId) {
    throw invalid('Unknown prescription line for this patient');
  }
  if (item.status !== 'signed') {
    throw conflict('PRESCRIPTION_NOT_SIGNED', 'This prescription is not signed yet');
  }
  return item;
}

// ------------------------------------------------------------------------------- timeline
/**
 * A patient's history for staff: each section only when the viewer holds its permission
 * (checked here, on the server). Sections the viewer may not see are left out entirely.
 */
export async function timeline(db, auth, patientId, { limit }) {
  const org = auth.organizationId;
  const can = (p) => auth.permissions.has(p);
  return withTenant(db, org, async (trx) => {
    const patient = await repo.findPatient(trx, org, patientId);
    if (!patient) throw notFound('Patient not found');
    const sections = {};
    if (can(P.APPOINTMENTS_READ) || can(P.IPD_READ)) {
      const rows = await repo.timelineEncounters(trx, org, patientId, limit, auth.branchIds);
      sections.encounters = rows.map((e) => ({
        id: e.id,
        visitType: e.visit_type,
        status: e.status,
        startedAt: e.started_at,
        endedAt: e.ended_at,
        departmentName: e.department_name,
        branch: e.branch_name,
        doctor: e.doctor_name ?? null,
      }));
    }
    if (can(P.IPD_READ)) {
      const rows = await repo.timelineAdmissions(trx, org, patientId, limit, auth.branchIds);
      sections.admissions = rows.map((a) => ({
        id: a.id,
        encounterId: a.encounter_id,
        status: a.status,
        admittedAt: a.admitted_at,
        dischargedAt: a.discharged_at,
        transferredAt: a.transferred_at,
        ward: a.ward_name,
        bedCode: a.bed_code,
        doctor: a.doctor_name ?? null,
      }));
    }
    if (can(P.CLINICAL_READ)) {
      const rows = await repo.listNotes(
        trx,
        org,
        { patientId, status: 'all', limit },
        auth.userId,
        auth.branchIds,
      );
      sections.notes = rows.map((n) => presentNoteSummary(n, auth.userId));
    }
    if (can(P.CLINICAL_READ) || can(P.PRESCRIPTIONS_READ)) {
      const rows = await repo.listSignedPrescriptions(
        trx,
        org,
        { status: 'all', patientId, limit },
        auth.branchIds,
      );
      sections.prescriptions = await presentPrescriptions(trx, org, rows);
    }
    if (can(P.LAB_READ)) {
      const rows = await repo.timelineLabOrders(trx, org, patientId, limit, auth.branchIds);
      const withResults = can(P.LAB_RESULTS);
      const released = rows.filter((o) => o.status === 'released').map((o) => o.id);
      const values = withResults ? await repo.resultValuesOf(trx, org, released) : [];
      sections.lab = rows.map((o) => ({
        id: o.id,
        kind: o.kind,
        status: o.status,
        priority: o.priority,
        test: { code: o.test_code, name: o.test_name },
        orderedAt: o.ordered_at,
        releasedAt: o.released_at,
        encounterId: o.encounter_id,
        // Values, flags and impressions are clinical (lab.results), and only once released.
        result:
          withResults && o.status === 'released'
            ? {
                impression: o.impression,
                comment: o.comment,
                values: values
                  .filter((v) => v.order_id === o.id)
                  .map((v) => ({
                    name: v.name,
                    value: v.value_text,
                    unit: v.unit,
                    reference: v.ref_text,
                    flag: v.flag,
                  })),
              }
            : undefined,
      }));
    }
    return {
      patient: {
        id: patient.id,
        fullName: patient.full_name,
        patientNumber: patient.patient_number,
      },
      sections,
    };
  });
}

/** Generates a printable PDF for a signed prescription (excludes clinical note text). */
export async function getPrescriptionPdf(db, auth, id) {
  const org = auth.organizationId;
  return withTenant(db, org, async (trx) => {
    const rx = await repo.findPrescriptionById(trx, org, id);
    if (!rx || !inBranchScope(auth, rx.branch_id)) throw notFound('Prescription not found');
    if (rx.status !== 'signed') {
      throw conflict('PRESCRIPTION_NOT_SIGNED', 'Only signed prescriptions can be printed');
    }
    const items = await repo.listItems(trx, org, [rx.id]);
    const organization = (await repo.findOrganization(trx, org)) ?? { name: 'HealthOS Hospital' };
    const buffer = await renderPrescriptionPdf({
      organization: { name: organization.name, legalName: organization.legal_name },
      branch: { name: rx.branch_name },
      doctor: { displayName: rx.doctor_name },
      patient: { fullName: rx.patient_name, patientNumber: rx.patient_number },
      prescription: {
        id: rx.id,
        signedAt: rx.signed_at,
        notes: rx.notes,
        items: items.map(presentItem),
      },
    });
    const safeNumber = String(rx.patient_number ?? 'patient').replace(/[^A-Za-z0-9_-]/g, '');
    return { buffer, fileName: `prescription-${safeNumber}.pdf` };
  });
}
