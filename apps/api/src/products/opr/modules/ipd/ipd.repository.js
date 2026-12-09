/**
 * Database access for wards, beds and admissions. SQL only; every query filters on
 * organization_id and runs inside the caller's withTenant transaction (RLS is the second layer).
 * `branchIds` is the caller's branch scope (null = every branch).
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

// ------------------------------------------------------------------------------------ wards
export function listWards(trx, org, { branchId }, branchIds) {
  const q = trx('wards as w')
    .join('branches as br', on('br', 'branch_id', 'w'))
    .where('w.organization_id', org)
    .select('w.*', 'br.name as branch_name')
    .orderBy([{ column: 'br.name' }, { column: 'w.name' }]);
  if (branchId) q.where('w.branch_id', branchId);
  return scoped(q, 'w.branch_id', branchIds);
}

export const findWard = (trx, org, id) => trx('wards').where({ organization_id: org, id }).first();

export async function insertWard(trx, row) {
  const [ward] = await trx('wards').insert(row).returning('*');
  return ward;
}

export const findBranch = (trx, org, id) =>
  trx('branches').where({ organization_id: org, id }).first('id', 'name');

// ------------------------------------------------------------------------------------- beds
/** Beds with their ward and, when occupied, the active admission and patient. */
export function listBeds(trx, org, { branchId, wardId, status }, branchIds) {
  const q = trx('beds as b')
    .join('wards as w', on('w', 'ward_id', 'b'))
    .leftJoin('ipd_admissions as a', function activeAdmission() {
      this.on('a.bed_id', '=', 'b.id')
        .andOn('a.organization_id', '=', 'b.organization_id')
        .andOnVal('a.status', '=', 'admitted');
    })
    .leftJoin('patients as p', on('p', 'patient_id', 'a'))
    .where('b.organization_id', org)
    .select(
      'b.*',
      'w.name as ward_name',
      'w.ward_type',
      'a.id as admission_id',
      'a.admitted_at',
      'p.id as patient_id',
      'p.full_name as patient_name',
      'p.patient_number',
    )
    .orderBy([{ column: 'w.name' }, { column: 'b.bed_code' }])
    .limit(2000);
  if (branchId) q.where('b.branch_id', branchId);
  if (wardId) q.where('b.ward_id', wardId);
  if (status && status !== 'all') q.where('b.status', status);
  return scoped(q, 'b.branch_id', branchIds);
}

export const findBedView = (trx, org, id) => listBeds(trx, org, {}, null).where('b.id', id).first();

export function findBed(trx, org, id, { lock = false } = {}) {
  const q = trx('beds').where({ organization_id: org, id });
  if (lock) q.forUpdate();
  return q.first();
}

/** Locks several beds in a fixed order (by id), so two transfers never wait on each other. */
export const lockBeds = (trx, org, ids) =>
  trx('beds').where({ organization_id: org }).whereIn('id', ids).orderBy('id').forUpdate();

export const insertBeds = (trx, rows) => trx('beds').insert(rows).returning('id');

export const setBedStatus = (trx, org, id, status) =>
  trx('beds').where({ organization_id: org, id }).update({ status, updated_at: trx.fn.now() });

// ------------------------------------------------------------------------------- admissions
const admissionsQuery = (trx, org) =>
  trx('ipd_admissions as a')
    .join('patients as p', on('p', 'patient_id', 'a'))
    .join('beds as b', on('b', 'bed_id', 'a'))
    .join('wards as w', on('w', 'ward_id', 'b'))
    .join('branches as br', on('br', 'branch_id', 'a'))
    .leftJoin('doctors as d', on('d', 'attending_doctor_id', 'a'))
    .where('a.organization_id', org)
    .select(
      'a.*',
      'p.full_name as patient_name',
      'p.patient_number',
      'b.bed_code',
      'w.id as ward_id',
      'w.name as ward_name',
      'w.ward_type',
      'br.name as branch_name',
      'd.display_name as doctor_name',
    );

export function listAdmissions(
  trx,
  org,
  { status, branchId, wardId, patientId, limit },
  branchIds,
) {
  const q = admissionsQuery(trx, org)
    .orderBy(status === 'admitted' ? 'a.admitted_at' : 'a.updated_at', 'desc')
    .limit(limit);
  if (status !== 'all') q.where('a.status', status);
  if (branchId) q.where('a.branch_id', branchId);
  if (wardId) q.where('w.id', wardId);
  if (patientId) q.where('a.patient_id', patientId);
  return scoped(q, 'a.branch_id', branchIds);
}

export const findAdmissionView = (trx, org, id) =>
  admissionsQuery(trx, org).where('a.id', id).first();

export function findAdmission(trx, org, id, { lock = false } = {}) {
  const q = trx('ipd_admissions').where({ organization_id: org, id });
  if (lock) q.forUpdate();
  return q.first();
}

export const findAdmissionByKey = (trx, org, key) =>
  trx('ipd_admissions').where({ organization_id: org, idempotency_key: key }).first();

export const findActiveAdmissionOfPatient = (trx, org, patientId) =>
  trx('ipd_admissions')
    .where({ organization_id: org, patient_id: patientId, status: 'admitted' })
    .first('id');

export async function insertAdmission(trx, row) {
  const [admission] = await trx('ipd_admissions').insert(row).returning('*');
  return admission;
}

export const updateAdmission = (trx, org, id, patch) =>
  trx('ipd_admissions')
    .where({ organization_id: org, id })
    .update({ ...patch, updated_at: trx.fn.now() });

export const findPatient = (trx, org, id) =>
  trx('patients').where({ organization_id: org, id }).first('id', 'status');
