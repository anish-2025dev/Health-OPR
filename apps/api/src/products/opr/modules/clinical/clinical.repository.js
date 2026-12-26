/**
 * Database access for clinical consultations, notes and prescriptions. SQL only; every query
 * filters on organization_id and runs inside the caller's withTenant transaction (RLS is the
 * second layer). `branchIds` is the caller's branch scope (null = every branch).
 */
const on = (alias, column, from) =>
  function joinOn() {
    this.on(`${alias}.id`, '=', `${from}.${column}`).andOn(
      `${alias}.organization_id`,
      '=',
      `${from}.organization_id`,
    );
  };

const scoped = (q, column, branchIds) => (branchIds === null ? q : q.whereIn(column, branchIds));

// ------------------------------------------------------------------------------- references
/** The doctor profile linked to a staff login (one per user and organization). */
export const findDoctorOfUser = (trx, org, userId) =>
  trx('doctors as d')
    .join('branches as b', on('b', 'branch_id', 'd'))
    .where({ 'd.organization_id': org, 'd.user_id': userId })
    .first(
      'd.id',
      'd.branch_id',
      'd.status',
      'd.display_name',
      'b.name as branch_name',
      'b.timezone',
    );

export const findPatient = (trx, org, id) =>
  trx('patients')
    .where({ organization_id: org, id })
    .first('id', 'status', 'full_name', 'patient_number');

export const findQueueEntry = (trx, org, id) =>
  trx('queue_entries')
    .where({ organization_id: org, id })
    .first('id', 'patient_id', 'branch_id', 'doctor_id', 'appointment_id', 'status');

export const findAppointment = (trx, org, id) =>
  trx('appointments')
    .where({ organization_id: org, id })
    .first('id', 'patient_id', 'branch_id', 'doctor_id', 'status');

export const findQueueEntryOfAppointment = (trx, org, appointmentId) =>
  trx('queue_entries')
    .where({ organization_id: org, appointment_id: appointmentId })
    .first('id', 'patient_id', 'branch_id', 'doctor_id', 'appointment_id', 'status');

export const findAdmission = (trx, org, id) =>
  trx('ipd_admissions')
    .where({ organization_id: org, id })
    .first('id', 'encounter_id', 'patient_id', 'branch_id', 'status');

export const findEncounter = (trx, org, id) =>
  trx('encounters')
    .where({ organization_id: org, id })
    .first('id', 'branch_id', 'patient_id', 'status', 'visit_type');

/** The newest visit opened from this queue token or appointment. */
export const findEncounterOfVisit = (trx, org, { queueEntryId, appointmentId }) =>
  trx('encounters')
    .where({ organization_id: org })
    .where((w) => {
      if (queueEntryId) w.orWhere('queue_entry_id', queueEntryId);
      if (appointmentId) w.orWhere('appointment_id', appointmentId);
    })
    .orderBy('started_at', 'desc')
    .first('id', 'branch_id', 'patient_id', 'status', 'visit_type');

export const findInventoryItems = (trx, org, ids) =>
  trx('inventory_items')
    .where({ organization_id: org })
    .whereIn('id', ids)
    .select('id', 'branch_id');

/** Serializes the start of a consultation for one visit (two clicks open one draft). */
export const lockVisit = (trx, org, ref) =>
  trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [
    `clinical_notes:visit:${org}:${ref}`,
  ]);

/** Serializes requests with one addendum Idempotency-Key. */
export const lockAddendumKey = (trx, org, key) =>
  trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [
    `clinical_note_addenda:key:${org}:${key}`,
  ]);

// -------------------------------------------------------------------------------- worklist
export const listQueueEntriesOfDoctor = (trx, org, doctorId, date) =>
  trx('queue_entries as q')
    .join('patients as p', on('p', 'patient_id', 'q'))
    .leftJoin('appointments as a', on('a', 'appointment_id', 'q'))
    .where({ 'q.organization_id': org, 'q.doctor_id': doctorId, 'q.queue_date': date })
    .select(
      'q.id',
      'q.token_number',
      'q.kind',
      'q.status',
      'q.priority',
      'q.patient_id',
      'q.branch_id',
      'q.appointment_id',
      'a.slot_start',
      'p.full_name as patient_name',
      'p.patient_number',
    )
    .orderBy([{ column: 'q.token_number' }]);

export const listEncountersOfVisits = (trx, org, queueEntryIds, appointmentIds) =>
  trx('encounters')
    .where({ organization_id: org })
    .where((w) => {
      w.whereIn('queue_entry_id', queueEntryIds.length ? queueEntryIds : [null]);
      if (appointmentIds.length) w.orWhereIn('appointment_id', appointmentIds);
    })
    .select('id', 'queue_entry_id', 'appointment_id', 'status', 'started_at')
    .orderBy('started_at', 'desc');

export const listAdmittedOfDoctor = (trx, org, doctorId, branchIds) =>
  scoped(
    trx('ipd_admissions as a')
      .join('patients as p', on('p', 'patient_id', 'a'))
      .join('beds as b', on('b', 'bed_id', 'a'))
      .join('wards as w', on('w', 'ward_id', 'b'))
      .where({
        'a.organization_id': org,
        'a.attending_doctor_id': doctorId,
        'a.status': 'admitted',
      })
      .select(
        'a.id',
        'a.encounter_id',
        'a.patient_id',
        'a.branch_id',
        'a.admitted_at',
        'p.full_name as patient_name',
        'p.patient_number',
        'b.bed_code',
        'w.name as ward_name',
      )
      .orderBy([{ column: 'w.name' }, { column: 'b.bed_code' }]),
    'a.branch_id',
    branchIds,
  );

/** Notes of one doctor for these encounters (status and dates only). */
export const listNotesOfEncounters = (trx, org, doctorId, encounterIds) =>
  encounterIds.length
    ? trx('clinical_notes')
        .where({ organization_id: org, doctor_id: doctorId })
        .whereIn('encounter_id', encounterIds)
        .select('id', 'encounter_id', 'status', 'updated_at', 'signed_at')
        .orderBy('created_at', 'desc')
    : [];

// ------------------------------------------------------------------------------------ notes
const notesQuery = (trx, org) =>
  trx('clinical_notes as n')
    .join('patients as p', on('p', 'patient_id', 'n'))
    .join('doctors as d', on('d', 'doctor_id', 'n'))
    .join('branches as br', on('br', 'branch_id', 'n'))
    .join('encounters as e', on('e', 'encounter_id', 'n'))
    .where('n.organization_id', org)
    .select(
      'n.*',
      'p.full_name as patient_name',
      'p.patient_number',
      'd.display_name as doctor_name',
      'br.name as branch_name',
      'e.visit_type',
      'e.started_at as encounter_started_at',
    );

export function listNotes(trx, org, { patientId, status, mine, limit }, userId, branchIds) {
  const q = notesQuery(trx, org)
    // Drafts belong to their author only.
    .where((w) => w.where('n.status', 'signed').orWhere('n.author_user_id', userId))
    .orderBy([
      { column: 'n.updated_at', order: 'desc' },
      { column: 'n.id', order: 'desc' },
    ])
    .limit(limit);
  if (patientId) q.where('n.patient_id', patientId);
  if (status !== 'all') q.where('n.status', status);
  if (mine) q.where('n.author_user_id', userId);
  return scoped(q, 'n.branch_id', branchIds);
}

export const findNoteView = (trx, org, id) => notesQuery(trx, org).where('n.id', id).first();

export function findNote(trx, org, id, { lock = false } = {}) {
  const q = trx('clinical_notes').where({ organization_id: org, id });
  if (lock) q.forUpdate();
  return q.first();
}

export const findDraft = (trx, org, encounterId, doctorId) =>
  trx('clinical_notes')
    .where({
      organization_id: org,
      encounter_id: encounterId,
      doctor_id: doctorId,
      status: 'draft',
    })
    .first();

export async function insertNote(trx, row) {
  const [note] = await trx('clinical_notes').insert(row).returning('*');
  return note;
}

export async function updateNote(trx, org, id, patch) {
  const [note] = await trx('clinical_notes')
    .where({ organization_id: org, id })
    .update({ ...patch, updated_at: trx.fn.now() })
    .returning('*');
  return note;
}

// ---------------------------------------------------------------------------------- addenda
export const listAddenda = (trx, org, noteIds) =>
  noteIds.length
    ? trx('clinical_note_addenda as a')
        .leftJoin('users as u', on('u', 'author_user_id', 'a'))
        .where('a.organization_id', org)
        .whereIn('a.note_id', noteIds)
        .select('a.*', 'u.full_name as author_name')
        .orderBy([{ column: 'a.created_at' }, { column: 'a.id' }])
    : [];

export const findAddendumByKey = (trx, org, key) =>
  trx('clinical_note_addenda').where({ organization_id: org, idempotency_key: key }).first();

export const findAddendumView = (trx, org, id) =>
  trx('clinical_note_addenda as a')
    .leftJoin('users as u', on('u', 'author_user_id', 'a'))
    .where({ 'a.organization_id': org, 'a.id': id })
    .first('a.*', 'u.full_name as author_name');

export async function insertAddendum(trx, row) {
  const [a] = await trx('clinical_note_addenda').insert(row).returning('*');
  return a;
}

// ---------------------------------------------------------------------------- prescriptions
export const findPrescriptionOfNote = (trx, org, noteId) =>
  trx('prescriptions').where({ organization_id: org, note_id: noteId }).first();

export async function insertPrescription(trx, row) {
  const [rx] = await trx('prescriptions').insert(row).returning('*');
  return rx;
}

export const updatePrescription = (trx, org, id, patch) =>
  trx('prescriptions')
    .where({ organization_id: org, id })
    .update({ ...patch, updated_at: trx.fn.now() });

export const signPrescriptionOfNote = (trx, org, noteId) =>
  trx('prescriptions')
    .where({ organization_id: org, note_id: noteId, status: 'draft' })
    .update({ status: 'signed', signed_at: trx.fn.now(), updated_at: trx.fn.now() });

export const deleteItems = (trx, org, prescriptionId) =>
  trx('prescription_items').where({ organization_id: org, prescription_id: prescriptionId }).del();

export const insertItems = (trx, rows) =>
  rows.length ? trx('prescription_items').insert(rows) : Promise.resolve();

/** Lines of these prescriptions, with the pharmacy item and what was dispensed against each. */
export const listItems = (trx, org, prescriptionIds) =>
  prescriptionIds.length
    ? trx('prescription_items as i')
        .leftJoin('inventory_items as inv', on('inv', 'inventory_item_id', 'i'))
        .leftJoin(
          trx('pharmacy_dispenses')
            .where({ organization_id: org })
            .whereNotNull('prescription_item_id')
            .groupBy('prescription_item_id')
            .select(
              'prescription_item_id',
              trx.raw('count(*)::int AS dispensed_count'),
              trx.raw('sum(quantity)::int AS dispensed_qty'),
              trx.raw('max(dispensed_at) AS last_dispensed_at'),
            )
            .as('dsp'),
          'dsp.prescription_item_id',
          'i.id',
        )
        .where('i.organization_id', org)
        .whereIn('i.prescription_id', prescriptionIds)
        .select(
          'i.*',
          'inv.name as inventory_name',
          'inv.strength as inventory_strength',
          'inv.unit as inventory_unit',
          'inv.branch_id as inventory_branch_id',
          'dsp.dispensed_count',
          'dsp.dispensed_qty',
          'dsp.last_dispensed_at',
        )
        .orderBy([{ column: 'i.prescription_id' }, { column: 'i.line_no' }])
    : [];

const prescriptionsQuery = (trx, org) =>
  trx('prescriptions as rx')
    .join('patients as p', on('p', 'patient_id', 'rx'))
    .join('doctors as d', on('d', 'doctor_id', 'rx'))
    .join('branches as br', on('br', 'branch_id', 'rx'))
    .where('rx.organization_id', org)
    .select(
      'rx.id',
      'rx.branch_id',
      'rx.patient_id',
      'rx.note_id',
      'rx.status',
      'rx.notes',
      'rx.signed_at',
      'p.full_name as patient_name',
      'p.patient_number',
      'd.display_name as doctor_name',
      'br.name as branch_name',
    );

/** Signed prescriptions; `pending` keeps those with a line nothing was dispensed against. */
export function listSignedPrescriptions(
  trx,
  org,
  { status, patientId, branchId, limit },
  branchIds,
) {
  const q = prescriptionsQuery(trx, org)
    .where('rx.status', 'signed')
    .orderBy([
      { column: 'rx.signed_at', order: 'desc' },
      { column: 'rx.id', order: 'desc' },
    ])
    .limit(limit);
  if (patientId) q.where('rx.patient_id', patientId);
  if (branchId) q.where('rx.branch_id', branchId);
  if (status === 'pending') {
    q.whereExists(function pendingLine() {
      this.select(trx.raw('1'))
        .from('prescription_items as i')
        .where('i.organization_id', org)
        .whereRaw('i.prescription_id = rx.id')
        .whereNotExists(function dispensed() {
          this.select(trx.raw('1'))
            .from('pharmacy_dispenses as pd')
            .where('pd.organization_id', org)
            .whereRaw('pd.prescription_item_id = i.id');
        });
    });
  }
  return scoped(q, 'rx.branch_id', branchIds);
}

/** A prescription line with its prescription's status, patient and branch (for dispensing). */
export const findItemForDispense = (trx, org, id) =>
  trx('prescription_items as i')
    .join('prescriptions as rx', on('rx', 'prescription_id', 'i'))
    .where({ 'i.organization_id': org, 'i.id': id })
    .first('i.id', 'i.patient_id', 'rx.branch_id', 'rx.status');

export const findPrescriptionById = (trx, org, id) =>
  prescriptionsQuery(trx, org).where('rx.id', id).first();

export const findOrganization = (trx, org) =>
  trx('organizations').where({ id: org }).first('id', 'name', 'legal_name');

// --------------------------------------------------------------------------------- timeline
export const timelineEncounters = (trx, org, patientId, limit, branchIds) =>
  scoped(
    trx('encounters as e')
      .join('branches as b', on('b', 'branch_id', 'e'))
      .leftJoin('doctors as d', on('d', 'doctor_id', 'e'))
      .where({ 'e.organization_id': org, 'e.patient_id': patientId })
      .select(
        'e.id',
        'e.visit_type',
        'e.status',
        'e.started_at',
        'e.ended_at',
        'e.department_name',
        'b.name as branch_name',
        'd.display_name as doctor_name',
      )
      .orderBy('e.started_at', 'desc')
      .limit(limit),
    'e.branch_id',
    branchIds,
  );

export const timelineAdmissions = (trx, org, patientId, limit, branchIds) =>
  scoped(
    trx('ipd_admissions as a')
      .join('beds as b', on('b', 'bed_id', 'a'))
      .join('wards as w', on('w', 'ward_id', 'b'))
      .leftJoin('doctors as d', on('d', 'attending_doctor_id', 'a'))
      .where({ 'a.organization_id': org, 'a.patient_id': patientId })
      .select(
        'a.id',
        'a.encounter_id',
        'a.status',
        'a.admitted_at',
        'a.discharged_at',
        'a.transferred_at',
        'b.bed_code',
        'w.name as ward_name',
        'd.display_name as doctor_name',
      )
      .orderBy('a.admitted_at', 'desc')
      .limit(limit),
    'a.branch_id',
    branchIds,
  );

export const timelineLabOrders = (trx, org, patientId, limit, branchIds) =>
  scoped(
    trx('diagnostic_orders as o')
      .join('diagnostic_tests as t', on('t', 'test_id', 'o'))
      .leftJoin('diagnostic_results as r', function result() {
        this.on('r.order_id', '=', 'o.id').andOn('r.organization_id', '=', 'o.organization_id');
      })
      .where({ 'o.organization_id': org, 'o.patient_id': patientId })
      .select(
        'o.id',
        'o.kind',
        'o.status',
        'o.priority',
        'o.ordered_at',
        'o.released_at',
        'o.encounter_id',
        't.name as test_name',
        't.code as test_code',
        'r.impression',
        'r.comment',
      )
      .orderBy('o.ordered_at', 'desc')
      .limit(limit),
    'o.branch_id',
    branchIds,
  );

export const resultValuesOf = (trx, org, orderIds) =>
  orderIds.length
    ? trx('diagnostic_result_values')
        .where({ organization_id: org })
        .whereIn('order_id', orderIds)
        .select('order_id', 'name', 'unit', 'value_text', 'ref_text', 'flag', 'position')
        .orderBy([{ column: 'order_id' }, { column: 'position' }])
    : [];
