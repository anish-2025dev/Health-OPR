/**
 * Database access for the nursing station. SQL only; every query filters on organization_id and
 * runs inside the caller's withTenant transaction (RLS is the second layer). `branchIds` is the
 * caller's branch scope (null = every branch).
 *
 * A hospital stay is one encounter: a bed transfer ends the admission row and opens a new one for
 * the same encounter, so a patient's chart is every observation of the encounter's admissions.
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

// ------------------------------------------------------------------------------------ ranges
export const listRanges = (trx, org) =>
  trx('vital_alert_ranges as r')
    .leftJoin('users as u', on('u', 'updated_by_user_id', 'r'))
    .where('r.organization_id', org)
    .select('r.*', 'u.full_name as updated_by_name');

export const lockRanges = (trx, org) =>
  trx('vital_alert_ranges').where({ organization_id: org }).forUpdate();

export const upsertRange = (trx, row) =>
  trx('vital_alert_ranges')
    .insert(row)
    .onConflict(['organization_id', 'vital'])
    .merge(['low', 'high', 'unit', 'note', 'updated_by_user_id', 'updated_at']);

// -------------------------------------------------------------------------------- admissions
/** Admissions with the patient, bed, ward, branch and attending doctor. */
const admissionsQuery = (trx, org) =>
  trx('ipd_admissions as a')
    .join('patients as p', on('p', 'patient_id', 'a'))
    .join('beds as b', on('b', 'bed_id', 'a'))
    .join('wards as w', on('w', 'ward_id', 'b'))
    .join('branches as br', on('br', 'branch_id', 'a'))
    .leftJoin('doctors as d', on('d', 'attending_doctor_id', 'a'))
    .where('a.organization_id', org)
    .select(
      'a.id',
      'a.status',
      'a.branch_id',
      'a.patient_id',
      'a.encounter_id',
      'a.admitted_at',
      'a.discharged_at',
      'a.transferred_at',
      'p.full_name as patient_name',
      'p.patient_number',
      'b.bed_code',
      'w.id as ward_id',
      'w.name as ward_name',
      'w.ward_type',
      'br.name as branch_name',
      'd.display_name as doctor_name',
    );

/** Patients in a bed now (admissions `admitted`), ward by ward, in the caller's scope. */
export function listActiveAdmissions(trx, org, { branchId, wardId }, branchIds) {
  const q = admissionsQuery(trx, org)
    .where('a.status', 'admitted')
    .orderBy([{ column: 'w.name' }, { column: 'b.bed_code' }])
    .limit(500);
  if (branchId) q.where('a.branch_id', branchId);
  if (wardId) q.where('w.id', wardId);
  return scoped(q, 'a.branch_id', branchIds);
}

export const findAdmissionView = (trx, org, id) =>
  admissionsQuery(trx, org).where('a.id', id).first();

/** The admission row, share-locked so a discharge or transfer cannot commit in between. */
export const findAdmissionForRecording = (trx, org, id) =>
  trx('ipd_admissions').where({ organization_id: org, id }).forShare().first();

/** The admission of this stay (encounter) that is still active, share-locked, or undefined. */
export const findActiveAdmissionOfEncounter = (trx, org, encounterId) =>
  trx('ipd_admissions')
    .where({ organization_id: org, encounter_id: encounterId, status: 'admitted' })
    .forShare()
    .first();

// ------------------------------------------------------------------------------ observations
const notCorrected = (trx, org) =>
  function notReplaced() {
    this.select(trx.raw('1'))
      .from('nursing_observations as c')
      .where('c.organization_id', org)
      .whereRaw('c.corrects_id = o.id');
  };

/** Observations with the encounter of their admission and the person who recorded them. */
const observationsQuery = (trx, org) =>
  trx('nursing_observations as o')
    .join('ipd_admissions as a', on('a', 'admission_id', 'o'))
    .leftJoin('users as u', on('u', 'recorded_by_user_id', 'o'))
    .leftJoin('nursing_observations as c', function correction() {
      this.on('c.corrects_id', '=', 'o.id').andOn('c.organization_id', '=', 'o.organization_id');
    })
    .where('o.organization_id', org)
    .select('o.*', 'a.encounter_id', 'u.full_name as recorded_by_name', 'c.id as corrected_by_id');

/** The newest current (not replaced) observation of each stay. */
export const latestPerEncounter = (trx, org, encounterIds) =>
  trx('nursing_observations as o')
    .join('ipd_admissions as a', on('a', 'admission_id', 'o'))
    .leftJoin('users as u', on('u', 'recorded_by_user_id', 'o'))
    .where('o.organization_id', org)
    .whereIn('a.encounter_id', encounterIds)
    .whereNotExists(notCorrected(trx, org))
    .distinctOn('a.encounter_id')
    .select('o.*', 'a.encounter_id', 'u.full_name as recorded_by_name')
    .orderBy([
      { column: 'a.encounter_id' },
      { column: 'o.recorded_at', order: 'desc' },
      { column: 'o.created_at', order: 'desc' },
    ]);

/** Current observations per stay in the last 24 hours (how often the patient was checked). */
export const countsSince = (trx, org, encounterIds, since) =>
  trx('nursing_observations as o')
    .join('ipd_admissions as a', on('a', 'admission_id', 'o'))
    .where('o.organization_id', org)
    .whereIn('a.encounter_id', encounterIds)
    .where('o.recorded_at', '>=', since)
    .whereNotExists(notCorrected(trx, org))
    .groupBy('a.encounter_id')
    .select('a.encounter_id', trx.raw('count(*)::int AS n'));

/** Every observation of a stay (current and replaced), newest first. */
export const listForEncounter = (trx, org, encounterId, limit) =>
  observationsQuery(trx, org)
    .where('a.encounter_id', encounterId)
    .orderBy([
      { column: 'o.recorded_at', order: 'desc' },
      { column: 'o.created_at', order: 'desc' },
    ])
    .limit(limit);

export const findObservationView = (trx, org, id) =>
  observationsQuery(trx, org).where('o.id', id).first();

export function findObservation(trx, org, id, { lock = false } = {}) {
  const q = trx('nursing_observations as o')
    .join('ipd_admissions as a', on('a', 'admission_id', 'o'))
    .where({ 'o.organization_id': org, 'o.id': id })
    .first('o.*', 'a.encounter_id');
  if (lock) q.forUpdate('o');
  return q;
}

export const findCorrectionOf = (trx, org, id) =>
  trx('nursing_observations').where({ organization_id: org, corrects_id: id }).first('id');

/** Serializes requests with one Idempotency-Key (a parallel retry waits, then sees the first). */
export const lockKey = (trx, org, key) =>
  trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [
    `nursing_observations:key:${org}:${key}`,
  ]);

export const findByKey = (trx, org, key) =>
  trx('nursing_observations').where({ organization_id: org, idempotency_key: key }).first();

export async function insertObservation(trx, row) {
  const [obs] = await trx('nursing_observations').insert(row).returning('*');
  return obs;
}

// ------------------------------------------------------------------------------- MAR
export const listMarForEncounter = (trx, org, encounterId, limit) =>
  trx('medication_administrations as m')
    .join('ipd_admissions as a', on('a', 'admission_id', 'm'))
    .leftJoin('users as u', on('u', 'nurse_user_id', 'm'))
    .where({ 'm.organization_id': org, 'a.encounter_id': encounterId })
    .select('m.*', 'u.full_name as nurse_name')
    .orderBy([
      { column: 'm.administered_at', order: 'desc' },
      { column: 'm.created_at', order: 'desc' },
    ])
    .limit(limit);

export const findMarByKey = (trx, org, key) =>
  trx('medication_administrations').where({ organization_id: org, idempotency_key: key }).first();

export async function insertMar(trx, row) {
  const [entry] = await trx('medication_administrations').insert(row).returning('*');
  return entry;
}

export const findMarView = (trx, org, id) =>
  trx('medication_administrations as m')
    .leftJoin('users as u', on('u', 'nurse_user_id', 'm'))
    .where({ 'm.organization_id': org, 'm.id': id })
    .first('m.*', 'u.full_name as nurse_name');

export const findPrescriptionItem = (trx, org, id) =>
  trx('prescription_items as i')
    .join('prescriptions as rx', on('rx', 'prescription_id', 'i'))
    .where({ 'i.organization_id': org, 'i.id': id })
    .first('i.id', 'i.patient_id', 'i.medicine_name', 'i.dose', 'i.route', 'rx.status');
