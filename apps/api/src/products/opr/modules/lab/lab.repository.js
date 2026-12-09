/**
 * Database access for the lab and radiology catalogue, orders and results. SQL only; every query
 * filters on organization_id and runs inside the caller's withTenant transaction (RLS is the second
 * layer). `branchIds` is the caller's branch scope (null = every branch).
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
const like = (q) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

// ---------------------------------------------------------------------------------- tests
/** Tests offered at every branch (no branch) or at a branch in the caller's scope. */
export function listTests(trx, org, { kind, q, status, branchId }, branchIds) {
  const query = trx('diagnostic_tests as t')
    .leftJoin('branches as br', on('br', 'branch_id', 't'))
    .where('t.organization_id', org)
    .select('t.*', 'br.name as branch_name')
    .orderBy([{ column: 't.kind' }, { column: 't.name' }]);
  if (kind) query.where('t.kind', kind);
  if (status !== 'all') query.where('t.active', status === 'active');
  if (q) query.where((w) => w.whereILike('t.name', like(q)).orWhereILike('t.code', like(q)));
  if (branchId) query.where((w) => w.whereNull('t.branch_id').orWhere('t.branch_id', branchId));
  if (branchIds !== null) {
    query.where((w) => w.whereNull('t.branch_id').orWhereIn('t.branch_id', branchIds));
  }
  return query;
}

export function findTest(trx, org, id, { lock = false } = {}) {
  const q = trx('diagnostic_tests').where({ organization_id: org, id });
  if (lock) q.forUpdate();
  return q.first();
}

export const findTestView = (trx, org, id) =>
  trx('diagnostic_tests as t')
    .leftJoin('branches as br', on('br', 'branch_id', 't'))
    .where({ 't.organization_id': org, 't.id': id })
    .first('t.*', 'br.name as branch_name');

export const findTests = (trx, org, ids) =>
  trx('diagnostic_tests').where({ organization_id: org }).whereIn('id', ids);

export async function insertTest(trx, row) {
  const [test] = await trx('diagnostic_tests').insert(row).returning('*');
  return test;
}

export const updateTest = (trx, org, id, patch) =>
  trx('diagnostic_tests')
    .where({ organization_id: org, id })
    .update({ ...patch, updated_at: trx.fn.now() });

export const listParameters = (trx, org, testIds) =>
  trx('diagnostic_test_parameters')
    .where({ organization_id: org })
    .whereIn('test_id', testIds)
    .orderBy([{ column: 'test_id' }, { column: 'position' }]);

export const deleteParameters = (trx, org, testId) =>
  trx('diagnostic_test_parameters').where({ organization_id: org, test_id: testId }).delete();

export async function insertParameters(trx, rows) {
  if (!rows.length) return [];
  return trx('diagnostic_test_parameters').insert(rows).returning('*');
}

// --------------------------------------------------------------------------------- orders
/** Serializes requests with one Idempotency-Key (a parallel retry waits, then sees the first). */
export const lockOrderKey = (trx, org, key) =>
  trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [
    `diagnostic_orders:key:${org}:${key}`,
  ]);

export const findOrdersByKey = (trx, org, key) =>
  trx('diagnostic_orders').where({ organization_id: org, idempotency_key: key }).orderBy('id');

export async function insertOrder(trx, row) {
  const [order] = await trx('diagnostic_orders').insert(row).returning('*');
  return order;
}

export function findOrder(trx, org, id, { lock = false } = {}) {
  const q = trx('diagnostic_orders').where({ organization_id: org, id });
  if (lock) q.forUpdate();
  return q.first();
}

export const updateOrder = (trx, org, id, patch) =>
  trx('diagnostic_orders')
    .where({ organization_id: org, id })
    .update({ ...patch, updated_at: trx.fn.now() });

/** Abnormal values per order (low, high or marked abnormal). */
const abnormalCounts = (trx, org) =>
  trx('diagnostic_result_values')
    .where({ organization_id: org })
    .whereIn('flag', ['low', 'high', 'abnormal'])
    .groupBy('order_id')
    .select('order_id', trx.raw('count(*)::int AS abnormal_count'))
    .as('ab');

const ordersQuery = (trx, org) =>
  trx('diagnostic_orders as o')
    .join('diagnostic_tests as t', on('t', 'test_id', 'o'))
    .join('patients as p', on('p', 'patient_id', 'o'))
    .join('branches as br', on('br', 'branch_id', 'o'))
    .join('patient_bills as pb', on('pb', 'bill_id', 'o'))
    .leftJoin('bill_line_items as l', on('l', 'bill_line_item_id', 'o'))
    .leftJoin('users as ob', on('ob', 'ordered_by_user_id', 'o'))
    .leftJoin('users as sc', on('sc', 'sample_collected_by_user_id', 'o'))
    .leftJoin('users as rb', on('rb', 'released_by_user_id', 'o'))
    .leftJoin('users as cb', on('cb', 'cancelled_by_user_id', 'o'))
    .leftJoin('diagnostic_results as r', function joinResult() {
      this.on('r.order_id', '=', 'o.id').andOn('r.organization_id', '=', 'o.organization_id');
    })
    .leftJoin(abnormalCounts(trx, org), 'ab.order_id', 'o.id')
    .where('o.organization_id', org)
    .select(
      'o.*',
      't.code as test_code',
      't.name as test_name',
      't.sample_type',
      't.modality',
      'p.full_name as patient_name',
      'p.patient_number',
      'br.name as branch_name',
      'pb.bill_number',
      'pb.status as bill_status',
      'l.id as line_id',
      'l.line_total',
      'ob.full_name as ordered_by_name',
      'sc.full_name as sample_collected_by_name',
      'rb.full_name as released_by_name',
      'cb.full_name as cancelled_by_name',
      'r.id as result_id',
      trx.raw('coalesce(ab.abnormal_count, 0) AS abnormal_count'),
    );

export const findOrderView = (trx, org, id) => ordersQuery(trx, org).where('o.id', id).first();

export const findOrderViews = (trx, org, ids) =>
  ordersQuery(trx, org).whereIn('o.id', ids).orderBy('t.name');

const OPEN = ['ordered', 'sample_collected', 'in_progress', 'resulted'];

export function listOrders(
  trx,
  org,
  { status, kind, priority, patientId, branchId, limit },
  branchIds,
) {
  const query = ordersQuery(trx, org).limit(limit);
  if (status === 'open') {
    // The worklist: urgent first, then oldest first.
    query
      .whereIn('o.status', OPEN)
      .orderByRaw("CASE o.priority WHEN 'urgent' THEN 0 ELSE 1 END, o.ordered_at, o.id");
  } else {
    if (status !== 'all') query.where('o.status', status);
    query.orderBy([
      { column: 'o.ordered_at', order: 'desc' },
      { column: 'o.id', order: 'desc' },
    ]);
  }
  if (kind) query.where('o.kind', kind);
  if (priority) query.where('o.priority', priority);
  if (patientId) query.where('o.patient_id', patientId);
  if (branchId) query.where('o.branch_id', branchId);
  return scoped(query, 'o.branch_id', branchIds);
}

/** Orders per status (the worklist counters), in the caller's scope. */
export function countByStatus(trx, org, { kind, branchId }, branchIds) {
  const query = trx('diagnostic_orders')
    .where({ organization_id: org })
    .groupBy('status')
    .select('status', trx.raw('count(*)::int AS n'));
  if (kind) query.where('kind', kind);
  if (branchId) query.where('branch_id', branchId);
  return scoped(query, 'branch_id', branchIds);
}

// -------------------------------------------------------------------------------- results
export const findResult = (trx, org, orderId) =>
  trx('diagnostic_results as r')
    .leftJoin('users as u', on('u', 'entered_by_user_id', 'r'))
    .where({ 'r.organization_id': org, 'r.order_id': orderId })
    .first('r.*', 'u.full_name as entered_by_name');

export async function upsertResult(trx, row) {
  const [result] = await trx('diagnostic_results')
    .insert(row)
    .onConflict(['organization_id', 'order_id'])
    .merge(['findings', 'impression', 'comment', 'entered_by_user_id', 'updated_at'])
    .returning('*');
  return result;
}

export const listValues = (trx, org, orderId) =>
  trx('diagnostic_result_values')
    .where({ organization_id: org, order_id: orderId })
    .orderBy([{ column: 'position' }, { column: 'name' }]);

export const deleteValues = (trx, org, orderId) =>
  trx('diagnostic_result_values').where({ organization_id: org, order_id: orderId }).delete();

export async function insertValues(trx, rows) {
  if (!rows.length) return [];
  return trx('diagnostic_result_values').insert(rows).returning('*');
}

// ----------------------------------------------------------------------------- references
export const findBranch = (trx, org, id) =>
  trx('branches').where({ organization_id: org, id }).first('id', 'name');

export const findPatient = (trx, org, id) =>
  trx('patients').where({ organization_id: org, id }).first('id', 'status');

export const findAdmission = (trx, org, id) =>
  trx('ipd_admissions')
    .where({ organization_id: org, id })
    .first('id', 'patient_id', 'branch_id', 'encounter_id', 'status');

export const findEncounter = (trx, org, id) =>
  trx('encounters').where({ organization_id: org, id }).first('id', 'patient_id', 'branch_id');
