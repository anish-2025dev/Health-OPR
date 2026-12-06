/**
 * Database access for encounters. SQL only; every query filters on organization_id and runs inside
 * the caller's withTenant transaction (row-level security is the second layer).
 */
const sameOrg = (alias, column) =>
  function joinOn() {
    this.on(`${alias}.id`, '=', `e.${column}`).andOn(
      `${alias}.organization_id`,
      '=',
      'e.organization_id',
    );
  };

const baseQuery = (trx, org) =>
  trx('encounters as e')
    .join('branches as b', sameOrg('b', 'branch_id'))
    .join('patients as p', sameOrg('p', 'patient_id'))
    .leftJoin('doctors as d', sameOrg('d', 'doctor_id'))
    .where('e.organization_id', org)
    .select(
      'e.*',
      'b.name as branch_name',
      'p.full_name as patient_name',
      'p.patient_number',
      'd.display_name as doctor_name',
    );

export function listEncounters(
  trx,
  org,
  { patientId, branchId, visitType, status, limit },
  branchIds,
) {
  const q = baseQuery(trx, org).orderBy('e.started_at', 'desc').limit(limit);
  if (patientId) q.where('e.patient_id', patientId);
  if (branchId) q.where('e.branch_id', branchId);
  if (visitType) q.where('e.visit_type', visitType);
  if (status && status !== 'all') q.where('e.status', status);
  if (branchIds !== null) q.whereIn('e.branch_id', branchIds);
  return q;
}

export const findEncounterView = (trx, org, id) => baseQuery(trx, org).where('e.id', id).first();

export function findEncounter(trx, org, id, { lock = false } = {}) {
  const q = trx('encounters').where({ organization_id: org, id });
  if (lock) q.forUpdate();
  return q.first();
}

export async function insertEncounter(trx, row) {
  const [created] = await trx('encounters').insert(row).returning('*');
  return created;
}

export async function updateEncounter(trx, org, id, patch) {
  const [row] = await trx('encounters')
    .where({ organization_id: org, id })
    .update({ ...patch, updated_at: trx.fn.now() })
    .returning('*');
  return row;
}

export const findBranch = (trx, org, id) =>
  trx('branches').where({ organization_id: org, id }).first('id', 'name');

export const findPatient = (trx, org, id) =>
  trx('patients').where({ organization_id: org, id }).first('id', 'status');

export const findDoctor = (trx, org, id) =>
  trx('doctors').where({ organization_id: org, id }).first('id', 'branch_id', 'status');

export const findAppointment = (trx, org, id) =>
  trx('appointments').where({ organization_id: org, id }).first('id', 'patient_id', 'branch_id');

export const findQueueEntry = (trx, org, id) =>
  trx('queue_entries').where({ organization_id: org, id }).first('id', 'patient_id', 'branch_id');
